/**
 * ROBO-ATTENDANCE — Google Apps Script CAS Endpoint (Single Write Path)
 * ============================================================================
 * Attach to the ONE permanent Mother Spreadsheet ("ROBO-ATTENDANCE — Mother Spreadsheet")
 * containing tabs:
 *   - Attendance
 *   - Correction Log
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   - ROBO_SPREADSHEET_ID : Spreadsheet ID from the Mother Sheet URL
 *                           (https://docs.google.com/spreadsheets/d/<ID>/edit)
 *   - ROBO_SHARED_SECRET  : Long random shared secret matching Supabase secret
 *                           APPS_SCRIPT_SHARED_SECRET
 *
 * Deployment:
 *   Deploy -> New deployment -> Web app -> Execute as: Me -> Access: Anyone.
 *   Store the Web App URL in Supabase secret APPS_SCRIPT_WEBAPP_URL.
 *
 * Security & Concurrency Contract:
 *   1. ALL Mother Sheet attendance writes MUST go solely through this Web App.
 *      Do NOT grant direct Sheets REST API write access to any other worker.
 *   2. Acquires LockService.getScriptLock() around the ENTIRE read/compare/write.
 *   3. Attendance tab columns A–J:
 *        A: name | B: roll | C: branch | D: year | E: date | F: time
 *        G: method | H: status | I: member_id (hidden) | J: record_revision (hidden)
 *      Skips/rejects any upsert where incoming_revision < existing_revision.
 *   4. Correction Log tab deduplicates strictly by column A (correction_id).
 */

var ATTENDANCE_TAB = 'Attendance';
var CORRECTION_LOG_TAB = 'Correction Log';

var ATTENDANCE_HEADERS = [
  'name',
  'roll',
  'branch',
  'year',
  'date',
  'time',
  'method',
  'status',
  'member_id',
  'record_revision',
];

var CORRECTION_HEADERS = [
  'correction_id',
  'record_id',
  'revision',
  'member_id',
  'name',
  'roll',
  'date',
  'original_method',
  'original_status',
  'previous_final_status',
  'override_status',
  'modified_by',
  'modified_by_name',
  'modified_at',
  'note',
];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function safeText(value) {
  var s = value === null || value === undefined ? '' : String(value);
  // Mitigate spreadsheet formula injection in free-text cells
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function getTargetSpreadsheet(props) {
  var sheetId = String(props.getProperty('ROBO_SPREADSHEET_ID') || '').trim();
  if (sheetId) {
    return SpreadsheetApp.openById(sheetId);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    return active;
  }
  throw new Error('ROBO_SPREADSHEET_ID Script Property is not configured.');
}

function ensureSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    if (name === ATTENDANCE_TAB) {
      sheet.getRange('E:E').setNumberFormat('@');
      sheet.getRange('F:F').setNumberFormat('@');
      sheet.hideColumns(9, 2); // Hide internal member_id (I) and record_revision (J)
    } else if (name === CORRECTION_LOG_TAB) {
      sheet.getRange('G:G').setNumberFormat('@');
      sheet.getRange('N:N').setNumberFormat('@');
    }
  }
  return sheet;
}

function isValidPositiveInt(value) {
  return (
    typeof value === 'number' &&
    isFinite(value) &&
    Math.floor(value) === value &&
    value >= 1
  );
}

function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var expected = props.getProperty('ROBO_SHARED_SECRET');
  if (!expected) {
    return jsonOut({ ok: false, error: 'ROBO_SHARED_SECRET is not configured.' });
  }

  var payload;
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (_err) {
    return jsonOut({ ok: false, error: 'Invalid JSON payload.' });
  }

  if (!constantTimeEquals(String(payload.sharedSecret || ''), expected)) {
    return jsonOut({ ok: false, error: 'Unauthorized.' });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
  } catch (_err) {
    return jsonOut({ ok: false, error: 'Spreadsheet lock busy; retry later.' });
  }

  try {
    var ss = getTargetSpreadsheet(props);
    var op = payload.operation;

    if (op === 'upsert_attendance') {
      var row = payload.row;
      if (!row || !row.member_id || !row.date || !isValidPositiveInt(row.revision)) {
        return jsonOut({
          ok: false,
          error: 'Missing or invalid attendance fields (member_id, date, integer revision >= 1).',
        });
      }

      var sheet = ensureSheet(ss, ATTENDANCE_TAB, ATTENDANCE_HEADERS);
      var lastRow = sheet.getLastRow();
      var targetRow = -1;
      var existingRev = 0;

      if (lastRow >= 2) {
        var displayValues = sheet.getRange(2, 1, lastRow - 1, 10).getDisplayValues();
        var memberKey = String(row.member_id);
        var dateKey = String(row.date);
        for (var i = 0; i < displayValues.length; i++) {
          var rowDate = String(displayValues[i][4] || '');
          var rowMemberId = String(displayValues[i][8] || '');
          if (rowMemberId === memberKey && rowDate === dateKey) {
            targetRow = i + 2;
            var parsedRev = parseInt(String(displayValues[i][9] || '0'), 10);
            existingRev = isNaN(parsedRev) ? 0 : parsedRev;
            break;
          }
        }
      }

      // Destination-side CAS check: NEVER allow stale revision regression
      if (targetRow !== -1 && row.revision < existingRev) {
        return jsonOut({
          ok: true,
          skipped_stale: true,
          existing_revision: existingRev,
        });
      }

      if (targetRow !== -1 && row.revision === existingRev) {
        return jsonOut({
          ok: true,
          duplicate_skipped: true,
          existing_revision: existingRev,
        });
      }

      var rowValues = [
        safeText(row.name),
        safeText(row.roll),
        safeText(row.branch),
        safeText(row.year),
        String(row.date),
        String(row.time || ''),
        String(row.method || ''),
        String(row.status || ''),
        String(row.member_id),
        Number(row.revision),
      ];

      var writeRow = targetRow !== -1 ? targetRow : Math.max(2, lastRow + 1);
      // Force plain text format on date (E) and time (F) before writing values
      sheet.getRange(writeRow, 5, 1, 2).setNumberFormat('@');
      sheet.getRange(writeRow, 1, 1, 10).setValues([rowValues]);

      return jsonOut({ ok: true, accepted_revision: Number(row.revision) });
    }

    if (op === 'append_correction') {
      var c = payload.correction;
      var cid = c && c.correction_id ? String(c.correction_id).trim() : '';
      if (!cid) {
        return jsonOut({ ok: false, error: 'Missing correction_id.' });
      }

      var logSheet = ensureSheet(ss, CORRECTION_LOG_TAB, CORRECTION_HEADERS);
      var logLastRow = logSheet.getLastRow();

      if (logLastRow >= 2) {
        var existingIds = logSheet.getRange(2, 1, logLastRow - 1, 1).getDisplayValues();
        for (var j = 0; j < existingIds.length; j++) {
          if (String(existingIds[j][0]).trim() === cid) {
            return jsonOut({ ok: true, duplicate_skipped: true, correction_id: cid });
          }
        }
      }

      var writeLogRow = Math.max(2, logLastRow + 1);
      logSheet.getRange(writeLogRow, 7, 1, 1).setNumberFormat('@');
      logSheet.getRange(writeLogRow, 14, 1, 1).setNumberFormat('@');
      logSheet.getRange(writeLogRow, 1, 1, 15).setValues([
        [
          cid,
          String(c.record_id || ''),
          Number(c.revision || 0),
          String(c.member_id || ''),
          safeText(c.name),
          safeText(c.roll),
          String(c.date || ''),
          String(c.original_method || ''),
          String(c.original_status || ''),
          String(c.previous_final_status || ''),
          String(c.override_status || ''),
          String(c.modified_by || ''),
          safeText(c.modified_by_name),
          String(c.modified_at || ''),
          safeText(c.note),
        ],
      ]);

      return jsonOut({ ok: true, correction_id: cid });
    }

    return jsonOut({ ok: false, error: 'Unsupported operation.' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}
