import { DEFAULT_ATTENDANCE_CONFIG } from '../config/clubConfig.ts';
import type {
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatus,
  CorrectionLogEntry,
  LocalStoreState,
  MemberAccount,
} from '../types/models.ts';
import { addDays, formatTimeIST, getTodayIsoDate } from '../utils/dateUtils.ts';

/** Deterministic pseudo-random generator for reproducible local preview records */
function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Local preview dataset — NOT live Google Sheets data.
 * Contains NO passwords or secrets; credentials reside strictly in-memory in localAuthStore.ts.
 */
export function createSeedStore(): LocalStoreState {
  const today = getTodayIsoDate();
  const trackingStartDate = addDays(today, -29); // Last 30 calendar days inclusive
  const rng = seededRandom(20261225);

  const members: MemberAccount[] = [
    {
      id: 'usr_admin_cred',
      name: 'Credential Admin',
      email: 'admin@robotics.edu',
      rollNumber: '23EUC0001',
      branch: 'CSE',
      academicYear: 4,
      role: 'admin',
      status: 'active_admin',
      requestedAdmin: false,
      isCredentialAdmin: true,
      joinedDate: addDays(today, -400),
    },
    {
      id: 'usr_admin_2',
      name: 'Divyanshi',
      email: 'divyanshi@robotics.edu',
      rollNumber: '24/678',
      branch: 'ECE',
      academicYear: 3,
      role: 'admin',
      status: 'active_admin',
      requestedAdmin: true,
      joinedDate: addDays(today, -310),
    },
    {
      id: 'usr_mem_1',
      name: 'Shiyual',
      email: 'shiyual@robotics.edu',
      rollNumber: '25/896',
      branch: 'CHEM',
      academicYear: 2,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -240),
    },
    {
      id: 'usr_mem_2',
      name: 'Ananya',
      email: 'ananya@robotics.edu',
      rollNumber: '24EUC0018',
      branch: 'CSE',
      academicYear: 3,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -220),
    },
    {
      id: 'usr_mem_3',
      name: 'Vikram',
      email: 'vikram@robotics.edu',
      rollNumber: '25MEB0042',
      branch: 'MECH',
      academicYear: 2,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -180),
    },
    {
      id: 'usr_mem_4',
      name: 'Diya',
      email: 'diya@robotics.edu',
      rollNumber: '23EIT0011',
      branch: 'IT',
      academicYear: 4,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -360),
    },
    {
      id: 'usr_mem_5',
      name: 'Kabir',
      email: 'kabir@robotics.edu',
      rollNumber: '25EEB0031',
      branch: 'EE',
      academicYear: 2,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -140),
    },
    {
      id: 'usr_mem_6',
      name: 'Sneha',
      email: 'sneha@robotics.edu',
      rollNumber: '26EIC0045',
      branch: 'EIC',
      academicYear: 1,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -75),
    },
    {
      id: 'usr_mem_7',
      name: 'Arjun',
      email: 'arjun@robotics.edu',
      rollNumber: '25CEB0012',
      branch: 'CIVIL',
      academicYear: 2,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -155),
    },
    {
      id: 'usr_mem_8',
      name: 'Ishita',
      email: 'ishita@robotics.edu',
      rollNumber: '26AER0017',
      branch: 'AERO/P&I',
      academicYear: 1,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -65),
    },
    {
      id: 'usr_mem_9',
      name: 'Siddharth',
      email: 'siddharth@robotics.edu',
      rollNumber: '24PET0005',
      branch: 'PETRO',
      academicYear: 3,
      role: 'member',
      status: 'active_member',
      requestedAdmin: false,
      joinedDate: addDays(today, -210),
    },
    {
      id: 'usr_pending_1',
      name: 'Pranav',
      email: 'pranav@robotics.edu',
      rollNumber: '24PCH0033',
      branch: 'PCHEM',
      academicYear: 3,
      role: 'member',
      status: 'pending',
      requestedAdmin: true,
      joinedDate: addDays(today, -2),
    },
    {
      id: 'usr_archived_1',
      name: 'Devansh',
      email: 'devansh@robotics.edu',
      rollNumber: '22MEB0004',
      branch: 'MECH',
      academicYear: 4,
      role: 'member',
      status: 'archived',
      requestedAdmin: false,
      joinedDate: addDays(today, -720),
      statusChangedAt: new Date(Date.now() - 10 * 86400000).toISOString(),
      statusChangedBy: 'Credential Admin',
    },
    {
      id: 'usr_deact_1',
      name: 'Karan',
      email: 'karan@robotics.edu',
      rollNumber: '24EEB0052',
      branch: 'EE',
      academicYear: 3,
      role: 'member',
      status: 'deactivated',
      requestedAdmin: false,
      joinedDate: addDays(today, -260),
      statusChangedAt: new Date(Date.now() - 16 * 86400000).toISOString(),
      statusChangedBy: 'Credential Admin',
    },
  ];

  const weights: Record<string, number> = {
    usr_admin_cred: 0.9,
    usr_admin_2: 0.87,
    usr_mem_1: 0.82,
    usr_mem_2: 0.92,
    usr_mem_3: 0.72,
    usr_mem_4: 0.88,
    usr_mem_5: 0.65,
    usr_mem_6: 0.78,
    usr_mem_7: 0.6,
    usr_mem_8: 0.8,
    usr_mem_9: 0.74,
    usr_archived_1: 0.7,
    usr_deact_1: 0.5,
  };

  const records: AttendanceRecord[] = [];
  const correctionLogs: CorrectionLogEntry[] = [];

  // Seed 45 days of history (covers current tracking period + prior month context)
  for (let offset = 45; offset >= 0; offset--) {
    const date = addDays(today, -offset);

    for (const member of members) {
      if (member.status === 'pending') continue;
      if (member.joinedDate > date) continue;
      if (member.status === 'archived' && offset < 12) continue;
      if (member.status === 'deactivated' && offset < 16) continue;

      // Leave today open for Shiyual so Mark Attendance flow can be tested live
      if (offset === 0 && member.id === 'usr_mem_1') continue;
      // Leave today unrecorded for 2 members so Manual Attendance can be exercised
      if (offset === 0 && (member.id === 'usr_mem_6' || member.id === 'usr_mem_8')) continue;

      const reliability = weights[member.id] ?? 0.75;
      const roll = rng();

      let originalMethod: AttendanceMethod = 'geofence';
      let originalStatus: AttendanceStatus = 'P';

      if (roll < reliability) {
        originalStatus = 'P';
        originalMethod = rng() < 0.7 ? 'geofence' : 'manual';
      } else if (roll < reliability + (1 - reliability) * 0.25) {
        originalStatus = 'L';
        originalMethod = 'manual';
      } else {
        originalStatus = 'A';
        originalMethod = 'manual';
      }

      const createdAt = `${date}T${originalMethod === 'geofence' ? '07:26:00' : '07:54:00'}.000Z`;
      const record: AttendanceRecord = {
        id: `att_${member.id}_${date}`,
        memberId: member.id,
        date,
        time: formatTimeIST(createdAt),
        originalMethod,
        originalStatus,
        createdAt,
        adminOverride: null,
        finalStatus: originalStatus,
        auditTrail: [
          {
            id: `aud_seed_${member.id}_${date}`,
            timestamp: createdAt,
            action: 'created',
            actorId: originalMethod === 'geofence' ? member.id : 'usr_admin_cred',
            actorName: originalMethod === 'geofence' ? member.name : 'Credential Admin',
            method: originalMethod,
            previousStatus: null,
            newStatus: originalStatus,
          },
        ],
      };

      // Realistic Admin correction entries (preserving original geofence method!)
      if (
        (member.id === 'usr_mem_3' && offset === 2) ||
        (member.id === 'usr_mem_5' && offset === 6)
      ) {
        const overrideTime = `${date}T12:15:00.000Z`;
        record.originalMethod = 'geofence';
        record.originalStatus = 'P';
        record.finalStatus = 'A';
        record.adminOverride = {
          status: 'A',
          modifiedById: 'usr_admin_cred',
          modifiedByName: 'Credential Admin',
          modifiedAt: overrideTime,
          note: 'Marked Absent after session headcount check.',
        };
        record.auditTrail.push({
          id: `aud_seed_ovr_${member.id}_${date}`,
          timestamp: overrideTime,
          action: 'override',
          actorId: 'usr_admin_cred',
          actorName: 'Credential Admin',
          method: 'geofence',
          previousStatus: 'P',
          newStatus: 'A',
          note: 'Marked Absent after session headcount check.',
        });
        correctionLogs.push({
          id: `cor_seed_${member.id}_${date}`,
          recordId: record.id,
          memberId: member.id,
          memberName: member.name,
          roll: member.rollNumber,
          date,
          originalMethod: 'geofence',
          originalStatus: 'P',
          adminOverride: 'A',
          finalStatus: 'A',
          modifiedById: 'usr_admin_cred',
          modifiedByName: 'Credential Admin',
          modifiedAt: overrideTime,
          note: 'Marked Absent after session headcount check.',
        });
      }

      records.push(record);
    }
  }

  return {
    version: 2,
    members,
    records,
    correctionLogs,
    config: {
      ...DEFAULT_ATTENDANCE_CONFIG,
      trackingStartDate,
    },
    notifications: {
      attendanceReminders: true,
      adminApprovalAlerts: true,
      accountUpdates: true,
    },
  };
}
