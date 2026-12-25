import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidRollNumber } from '../config/clubConfig.ts';
import type { MemberAccount } from '../types/models.ts';
import {
  buildExportMatrix,
  buildGoogleSheetRows,
  calculateClubOverviewStats,
  calculateMemberStats,
  canPromoteToAdmin,
  canRequestAdmin,
  getExportStatusCode,
  getFinalStatus,
  isWithinAttendanceHours,
  isWithinGeofence,
  upsertAttendanceRecord,
  validateAttendanceConfig,
} from './attendanceLogic.ts';
import { getElapsedCalendarDays } from './dateUtils.ts';

const baseMembers: MemberAccount[] = [
  {
    id: 'm1',
    name: 'Admin User',
    email: 'a@robotics.edu',
    rollNumber: '23EUC0001',
    branch: 'CSE',
    academicYear: 4,
    role: 'admin',
    status: 'active_admin',
    requestedAdmin: false,
    joinedDate: '2026-01-01',
  },
  {
    id: 'm2',
    name: 'Shiyual',
    email: 's@robotics.edu',
    rollNumber: '25/896',
    branch: 'CHEM',
    academicYear: 2,
    role: 'member',
    status: 'active_member',
    requestedAdmin: false,
    joinedDate: '2026-01-01',
  },
  {
    id: 'm3',
    name: 'Divyanshi',
    email: 'd@robotics.edu',
    rollNumber: '24/678',
    branch: 'ECE',
    academicYear: 3,
    role: 'member',
    status: 'active_member',
    requestedAdmin: false,
    joinedDate: '2026-01-01',
  },
  {
    id: 'm4',
    name: 'Archived Member',
    email: 'old@robotics.edu',
    rollNumber: '22MEB0004',
    branch: 'MECH',
    academicYear: 4,
    role: 'member',
    status: 'archived',
    requestedAdmin: false,
    joinedDate: '2025-01-01',
  },
];

test('roll number validation accepts flexible college formats', () => {
  assert.equal(isValidRollNumber('25EUC00123'), true);
  assert.equal(isValidRollNumber('24MEB042'), true);
  assert.equal(isValidRollNumber('25/896'), true);
  assert.equal(isValidRollNumber('abc'), false);
  assert.equal(isValidRollNumber('12'), false);
});

test('admin eligibility rules enforce 3rd and 4th year only', () => {
  assert.equal(canRequestAdmin(1), false);
  assert.equal(canRequestAdmin(2), false);
  assert.equal(canRequestAdmin(3), true);
  assert.equal(canRequestAdmin(4), true);
  assert.equal(canPromoteToAdmin(baseMembers[1]), false); // 2nd year
  assert.equal(canPromoteToAdmin(baseMembers[2]), true); // 3rd year
  assert.equal(canPromoteToAdmin(baseMembers[0]), false); // already admin
  assert.equal(canPromoteToAdmin(baseMembers[3]), false); // archived
});

test('geofence, attendance hours (IST), and config validation', () => {
  const cfg = {
    locationName: 'Robotics Lab',
    latitude: 26.8467,
    longitude: 75.809,
    radiusMeters: 120,
    openTime: '09:00',
    closeTime: '19:00',
    enabled: true,
    trackingStartDate: '2026-12-01',
  };
  assert.equal(validateAttendanceConfig(cfg), null);
  assert.notEqual(validateAttendanceConfig({ ...cfg, latitude: 120 }), null);
  assert.notEqual(validateAttendanceConfig({ ...cfg, radiusMeters: 2 }), null);
  assert.notEqual(
    validateAttendanceConfig({ ...cfg, openTime: '18:00', closeTime: '09:00' }),
    null
  );

  assert.equal(isWithinGeofence(26.8467, 75.809, cfg), true);
  assert.equal(isWithinGeofence(26.86, 75.809, cfg), false);

  // 2026-12-24T07:26:00Z = 12:56 PM IST (inside 09:00–19:00)
  assert.equal(isWithinAttendanceHours(new Date('2026-12-24T07:26:00Z'), cfg), true);
  // 2026-12-24T15:00:00Z = 20:30 IST (outside 09:00–19:00)
  assert.equal(isWithinAttendanceHours(new Date('2026-12-24T15:00:00Z'), cfg), false);
  // Disabled attendance window blocks check-in
  assert.equal(
    isWithinAttendanceHours(new Date('2026-12-24T07:26:00Z'), { ...cfg, enabled: false }),
    false
  );
});

test('attendance percentage uses elapsed calendar days denominator including leave', () => {
  assert.equal(getElapsedCalendarDays('2026-12-20', '2026-12-24'), 5);
  let records = upsertAttendanceRecord([], {
    memberId: 'm2',
    date: '2026-12-20',
    status: 'P',
    method: 'geofence',
    actorId: 'm2',
    actorName: 'Shiyual',
    isAdminAction: false,
  }).records;
  records = upsertAttendanceRecord(records, {
    memberId: 'm2',
    date: '2026-12-21',
    status: 'P',
    method: 'manual',
    actorId: 'm1',
    actorName: 'Admin User',
    isAdminAction: true,
  }).records;
  records = upsertAttendanceRecord(records, {
    memberId: 'm2',
    date: '2026-12-22',
    status: 'L',
    method: 'manual',
    actorId: 'm1',
    actorName: 'Admin User',
    isAdminAction: true,
  }).records;
  // Future record must be excluded
  records = upsertAttendanceRecord(records, {
    memberId: 'm2',
    date: '2026-12-28',
    status: 'P',
    method: 'manual',
    actorId: 'm1',
    actorName: 'Admin User',
    isAdminAction: true,
  }).records;

  const stats = calculateMemberStats(records, '2026-12-20', '2026-12-24');
  assert.equal(stats.elapsedDays, 5);
  assert.equal(stats.presentDays, 2);
  assert.equal(stats.leaveDays, 1);
  assert.equal(stats.attendancePercentage, 40); // 2 / 5 * 100
});

test('admin override preserves original method, emits correction log, and projects A–H sheet row', () => {
  const created = upsertAttendanceRecord([], {
    memberId: 'm2',
    memberName: 'Shiyual',
    memberRoll: '25/896',
    date: '2026-12-24',
    time: '12:56 PM',
    status: 'P',
    method: 'geofence',
    actorId: 'm2',
    actorName: 'Shiyual',
    isAdminAction: false,
    timestamp: '2026-12-24T07:26:00.000Z',
  });
  assert.equal(created.records.length, 1);
  assert.equal(getExportStatusCode(created.record), 'P');

  // Duplicate member attempt blocked
  const dup = upsertAttendanceRecord(created.records, {
    memberId: 'm2',
    date: '2026-12-24',
    status: 'P',
    method: 'geofence',
    actorId: 'm2',
    actorName: 'Shiyual',
    isAdminAction: false,
  });
  assert.equal(dup.wasDuplicate, true);
  assert.equal(dup.records.length, 1);

  // Admin overrides Present -> Absent
  const overridden = upsertAttendanceRecord(dup.records, {
    memberId: 'm2',
    memberName: 'Shiyual',
    memberRoll: '25/896',
    date: '2026-12-24',
    status: 'A',
    method: 'manual',
    actorId: 'm1',
    actorName: 'Admin User',
    isAdminAction: true,
    note: 'Correction after verification',
  });
  assert.equal(overridden.records.length, 1);
  assert.equal(overridden.record.originalMethod, 'geofence');
  assert.equal(overridden.record.originalStatus, 'P');
  assert.equal(getFinalStatus(overridden.record), 'A');
  assert.equal(getExportStatusCode(overridden.record), 'A');
  assert.ok(overridden.correctionLog);
  assert.equal(overridden.correctionLog?.originalMethod, 'geofence');
  assert.equal(overridden.correctionLog?.originalStatus, 'P');
  assert.equal(overridden.correctionLog?.adminOverride, 'A');

  const sheetRows = buildGoogleSheetRows(baseMembers, overridden.records);
  assert.equal(sheetRows.length, 1);
  assert.deepEqual(
    {
      name: sheetRows[0].name,
      roll: sheetRows[0].roll,
      branch: sheetRows[0].branch,
      year: sheetRows[0].year,
      date: sheetRows[0].date,
      time: sheetRows[0].time,
      method: sheetRows[0].method,
      status: sheetRows[0].status,
    },
    {
      name: 'Shiyual',
      roll: '25/896',
      branch: 'CHEM',
      year: '2nd',
      date: '24/12/26',
      time: '12:56 PM',
      method: 'geofence',
      status: 'A',
    }
  );
});

test('export matrix uses P/A/L + DD/MM/YY, preserves archived members, and daily % accounts for leave', () => {
  let records = upsertAttendanceRecord([], {
    memberId: 'm2',
    date: '2026-12-24',
    status: 'P',
    method: 'geofence',
    actorId: 'm2',
    actorName: 'Shiyual',
    isAdminAction: false,
  }).records;
  records = upsertAttendanceRecord(records, {
    memberId: 'm3',
    date: '2026-12-24',
    status: 'L',
    method: 'manual',
    actorId: 'm1',
    actorName: 'Admin User',
    isAdminAction: true,
  }).records;
  records = upsertAttendanceRecord(records, {
    memberId: 'm4',
    date: '2026-12-24',
    status: 'P',
    method: 'manual',
    actorId: 'm1',
    actorName: 'Admin User',
    isAdminAction: true,
  }).records;

  const matrix = buildExportMatrix(baseMembers, records, '2026-12');
  assert.equal(matrix.memberColumns.length, 4); // archived m4 preserved
  assert.equal(matrix.rows[0].displayDate, '24/12/26');
  assert.deepEqual(matrix.rows[0].cells.filter(Boolean).sort(), ['L', 'P', 'P']);

  const club = calculateClubOverviewStats(baseMembers, records, '2026-12-24', '2026-12-24');
  assert.equal(club.totalActiveMembers, 3);
  assert.equal(club.presentToday, 1);
  assert.equal(club.leaveToday, 1);
  assert.equal(club.absentToday, 0);
  // Daily % = 1 present / (3 active - 1 leave = 2 eligible) = 50%
  assert.equal(club.eligibleToday, 2);
  assert.equal(club.dailyPercentage, 50);
});
