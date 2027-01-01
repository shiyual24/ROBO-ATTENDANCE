import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const CODE_GS = fs.readFileSync(
  path.resolve(import.meta.dirname, '..', '..', 'google-apps-script', 'Code.gs'),
  'utf8'
);

interface MockSheetState {
  rows: string[][];
  formats: Map<string, string>;
  hiddenCols: Array<{ start: number; count: number }>;
}

function createGasHarness(props: Record<string, string>) {
  const sheets = new Map<string, MockSheetState>();
  const lockEvents: string[] = [];

  const makeSheet = (name: string) => {
    if (!sheets.has(name)) {
      sheets.set(name, { rows: [], formats: new Map(), hiddenCols: [] });
    }
    const state = sheets.get(name)!;
    return {
      getLastRow: () => state.rows.length,
      hideColumns: (start: number, count: number) => {
        state.hiddenCols.push({ start, count });
      },
      getRange: (r: number | string, c?: number, numRows?: number, numCols?: number) => {
        if (typeof r === 'string') {
          return {
            setNumberFormat: (fmt: string) => {
              state.formats.set(r, fmt);
            },
          };
        }
        const row0 = r - 1;
        const col0 = (c ?? 1) - 1;
        const h = numRows ?? 1;
        const w = numCols ?? 1;
        return {
          setNumberFormat: (fmt: string) => {
            state.formats.set(`${r}:${c}:${h}:${w}`, fmt);
          },
          getDisplayValues: () => {
            const out: string[][] = [];
            for (let dr = 0; dr < h; dr++) {
              const src = state.rows[row0 + dr] ?? [];
              const slice: string[] = [];
              for (let dc = 0; dc < w; dc++) {
                slice.push(src[col0 + dc] !== undefined ? String(src[col0 + dc]) : '');
              }
              out.push(slice);
            }
            return out;
          },
          setValues: (vals: unknown[][]) => {
            for (let dr = 0; dr < vals.length; dr++) {
              const rr = row0 + dr;
              if (!state.rows[rr]) state.rows[rr] = [];
              for (let dc = 0; dc < vals[dr].length; dc++) {
                state.rows[rr][col0 + dc] = String(vals[dr][dc]);
              }
            }
          },
        };
      },
    };
  };

  const spreadsheet = {
    getSheetByName: (name: string) => (sheets.has(name) ? makeSheet(name) : null),
    insertSheet: (name: string) => makeSheet(name),
  };

  const sandbox: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props[k] ?? null,
      }),
    },
    SpreadsheetApp: {
      openById: (id: string) => {
        assert.equal(id, props.ROBO_SPREADSHEET_ID);
        return spreadsheet;
      },
      getActiveSpreadsheet: () => null,
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => lockEvents.push('acquire'),
        releaseLock: () => lockEvents.push('release'),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text: string) => ({
        setMimeType: () => ({ text }),
      }),
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(CODE_GS, sandbox);

  const callPost = (body: Record<string, unknown>) => {
    const out = (sandbox.doPost as (e: unknown) => { text: string })({
      postData: { contents: JSON.stringify(body) },
    });
    return JSON.parse(out.text) as Record<string, unknown>;
  };

  return { callPost, sheets, lockEvents };
}

test('Apps Script CAS: auth, Script Property ID, A–J hidden cols, rev CAS, dedup, lock release, formula guard', () => {
  const secret = 'test-shared-secret-value';
  const h = createGasHarness({
    ROBO_SPREADSHEET_ID: 'sheet-test-id-123',
    ROBO_SHARED_SECRET: secret,
  });

  // 1. Unauthorized rejected
  assert.equal(
    h.callPost({ sharedSecret: 'wrong', operation: 'upsert_attendance' }).ok,
    false
  );

  // 2. Invalid revision rejected (non-integer / 0)
  assert.equal(
    h.callPost({
      sharedSecret: secret,
      operation: 'upsert_attendance',
      row: { member_id: 'm-1', date: '28/12/26', revision: 0 },
    }).ok,
    false
  );

  // 3. Initial rev 1 writes A–J, formats E:E/F:F as '@', hides I & J, sanitizes formula injection
  const r1 = h.callPost({
    sharedSecret: secret,
    operation: 'upsert_attendance',
    row: {
      member_id: 'm-1',
      name: '=HYPERLINK("bad")',
      roll: '25/101',
      branch: 'CSE',
      year: '2nd',
      date: '28/12/26',
      time: '12:56 PM',
      method: 'geofence',
      status: 'P',
      revision: 1,
    },
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.accepted_revision, 1);
  const att = h.sheets.get('Attendance')!;
  assert.equal(att.rows[0].length, 10);
  assert.equal(att.rows[0][8], 'member_id');
  assert.equal(att.rows[0][9], 'record_revision');
  assert.deepEqual(att.hiddenCols, [{ start: 9, count: 2 }]);
  assert.equal(att.formats.get('E:E'), '@');
  assert.equal(att.formats.get('F:F'), '@');
  assert.equal(att.rows[1][0], "'=HYPERLINK(\"bad\")");

  // 4. Upgrade to rev 3 overwrites same row (no duplicate row)
  const r3 = h.callPost({
    sharedSecret: secret,
    operation: 'upsert_attendance',
    row: {
      member_id: 'm-1',
      name: 'Alice',
      roll: '25/101',
      branch: 'CSE',
      year: '2nd',
      date: '28/12/26',
      time: '12:56 PM',
      method: 'geofence',
      status: 'L',
      revision: 3,
    },
  });
  assert.equal(r3.ok, true);
  assert.equal(r3.accepted_revision, 3);
  assert.equal(att.rows.length, 2);
  assert.equal(att.rows[1][7], 'L');
  assert.equal(att.rows[1][9], '3');

  // 5. Delayed stale rev 2 MUST be skipped; row stays at rev 3 / L
  const r2Stale = h.callPost({
    sharedSecret: secret,
    operation: 'upsert_attendance',
    row: {
      member_id: 'm-1',
      name: 'Alice',
      roll: '25/101',
      branch: 'CSE',
      year: '2nd',
      date: '28/12/26',
      time: '12:56 PM',
      method: 'geofence',
      status: 'A',
      revision: 2,
    },
  });
  assert.equal(r2Stale.ok, true);
  assert.equal(r2Stale.skipped_stale, true);
  assert.equal(r2Stale.existing_revision, 3);
  assert.equal(att.rows[1][7], 'L');
  assert.equal(att.rows[1][9], '3');

  // 6. Retry of exact same rev 3 skips cleanly
  const r3Dup = h.callPost({
    sharedSecret: secret,
    operation: 'upsert_attendance',
    row: {
      member_id: 'm-1',
      date: '28/12/26',
      revision: 3,
    },
  });
  assert.equal(r3Dup.duplicate_skipped, true);

  // 7. Correction Log deduplicates strictly by correction_id
  const corPayload = {
    sharedSecret: secret,
    operation: 'append_correction',
    correction: {
      correction_id: 'cor-uuid-1',
      record_id: 'rec-1',
      revision: 3,
      member_id: 'm-1',
      name: 'Alice',
      roll: '25/101',
      date: '28/12/26',
      original_method: 'geofence',
      original_status: 'P',
      previous_final_status: 'A',
      override_status: 'L',
      modified_by: 'admin-1',
      modified_by_name: 'Admin',
      modified_at: '2026-12-28T10:00:00Z',
      note: '+formula-note',
    },
  };
  const c1 = h.callPost(corPayload);
  const c2 = h.callPost(corPayload);
  assert.equal(c1.ok, true);
  assert.equal(c2.duplicate_skipped, true);
  const log = h.sheets.get('Correction Log')!;
  assert.equal(log.rows.length, 2); // header + 1 row only
  assert.equal(log.rows[1][14], "'+formula-note");

  // 8. Every lock acquisition had a matching release
  const acquires = h.lockEvents.filter((e) => e === 'acquire').length;
  const releases = h.lockEvents.filter((e) => e === 'release').length;
  assert.equal(acquires, releases);
  assert.ok(acquires >= 6);
});
