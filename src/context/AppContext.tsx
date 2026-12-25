import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  setDevPassword,
  verifyDevPassword,
} from '../services/localAuthStore.ts';
import { loadLocalStore, saveLocalStore } from '../services/storageService.ts';
import type {
  AcademicYear,
  AttendanceConfig,
  AttendanceRecord,
  AttendanceStatus,
  Branch,
  CorrectionLogEntry,
  LocalStoreState,
  MemberAccount,
  NotificationPreferences,
} from '../types/models.ts';
import {
  canPromoteToAdmin,
  canRequestAdmin,
  upsertAttendanceRecord,
  validateAttendanceConfig,
} from '../utils/attendanceLogic.ts';
import { formatTimeIST, getTodayIsoDate } from '../utils/dateUtils.ts';

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  rollNumber: string;
  branch: Branch;
  academicYear: AcademicYear;
  requestAdmin: boolean;
}

interface AppContextValue {
  members: MemberAccount[];
  records: AttendanceRecord[];
  correctionLogs: CorrectionLogEntry[];
  attendanceConfig: AttendanceConfig;
  currentUser: MemberAccount | null;
  pendingApprovalUser: MemberAccount | null;
  notifications: NotificationPreferences;
  pendingCount: number;
  login: (
    email: string,
    password: string
  ) => ActionResult & { isPending?: boolean };
  register: (payload: RegisterPayload) => ActionResult & { isPending?: boolean };
  resetPassword: (email: string) => ActionResult;
  clearPendingView: () => void;
  logout: () => void;
  changePassword: (currentPassword: string, newPassword: string) => ActionResult;
  updateNotifications: (prefs: NotificationPreferences) => void;
  updateAttendanceConfig: (nextConfig: AttendanceConfig) => ActionResult;
  markGeofenceAttendance: (dateIso: string) => ActionResult;
  setManualAttendance: (
    memberId: string,
    dateIso: string,
    status: AttendanceStatus,
    note?: string
  ) => ActionResult;
  approvePendingAccount: (memberId: string, asAdmin: boolean) => ActionResult;
  declinePendingAccount: (memberId: string) => ActionResult;
  promoteMemberToAdmin: (memberId: string) => ActionResult;
  deactivateAccount: (memberId: string) => ActionResult;
  archiveAccount: (memberId: string) => ActionResult;
  reactivateAccount: (memberId: string) => ActionResult;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [store, setStore] = useState<LocalStoreState>(() => loadLocalStore());
  // Session user ID is kept strictly in React memory (not localStorage) per security rules
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  const commit = useCallback((updater: (prev: LocalStoreState) => LocalStoreState) => {
    setStore((prev) => {
      const next = updater(prev);
      saveLocalStore(next);
      return next;
    });
  }, []);

  const currentUser = useMemo(() => {
    if (!sessionUserId) return null;
    const found = store.members.find((m) => m.id === sessionUserId) ?? null;
    if (!found) return null;
    if (
      found.status === 'deactivated' ||
      found.status === 'archived' ||
      found.status === 'pending'
    ) {
      return null;
    }
    return found;
  }, [store.members, sessionUserId]);

  const pendingApprovalUser = useMemo(() => {
    if (!pendingUserId) return null;
    const found = store.members.find((m) => m.id === pendingUserId);
    return found && found.status === 'pending' ? found : null;
  }, [store.members, pendingUserId]);

  const pendingCount = useMemo(
    () => store.members.filter((m) => m.status === 'pending').length,
    [store.members]
  );

  const login = useCallback(
    (email: string, password: string) => {
      const normalized = email.trim().toLowerCase();
      const account = store.members.find((m) => m.email.toLowerCase() === normalized);
      if (!account || !verifyDevPassword(normalized, password)) {
        return { ok: false, message: 'Invalid email or password. Please try again.' };
      }
      if (account.status === 'deactivated') {
        return {
          ok: false,
          message:
            'This account has been deactivated. Contact a Club Admin for assistance.',
        };
      }
      if (account.status === 'archived') {
        return {
          ok: false,
          message:
            'This account is archived as a graduated member. Historical attendance remains preserved.',
        };
      }
      if (account.status === 'pending') {
        setPendingUserId(account.id);
        return {
          ok: true,
          isPending: true,
          message: 'Your account is awaiting Admin approval.',
        };
      }

      setPendingUserId(null);
      setSessionUserId(account.id);
      return { ok: true, message: `Signed in as ${account.name}.` };
    },
    [store.members]
  );

  const register = useCallback(
    (payload: RegisterPayload) => {
      const normalizedEmail = payload.email.trim().toLowerCase();
      const normalizedRoll = payload.rollNumber.trim().toUpperCase();

      if (store.members.some((m) => m.email.toLowerCase() === normalizedEmail)) {
        return { ok: false, message: 'An account with this email already exists.' };
      }
      if (store.members.some((m) => m.rollNumber.toUpperCase() === normalizedRoll)) {
        return { ok: false, message: 'An account with this roll number already exists.' };
      }

      const eligibleForAdminRequest = canRequestAdmin(payload.academicYear);
      const wantsAdmin = eligibleForAdminRequest && payload.requestAdmin;
      const newMember: MemberAccount = {
        id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: payload.name.trim(),
        email: normalizedEmail,
        rollNumber: normalizedRoll,
        branch: payload.branch,
        academicYear: payload.academicYear,
        role: 'member', // Users can never assign themselves Admin
        status: wantsAdmin ? 'pending' : 'active_member',
        requestedAdmin: wantsAdmin,
        joinedDate: getTodayIsoDate(),
      };

      // Password kept strictly in-memory, never persisted in localStorage
      setDevPassword(normalizedEmail, payload.password);

      commit((prev) => ({
        ...prev,
        members: [...prev.members, newMember],
      }));

      if (wantsAdmin) {
        setSessionUserId(null);
        setPendingUserId(newMember.id);
        return {
          ok: true,
          isPending: true,
          message: 'Registration submitted. Your Admin request awaits approval.',
        };
      }

      setPendingUserId(null);
      setSessionUserId(newMember.id);
      return { ok: true, message: 'Account created.' };
    },
    [commit, store.members]
  );

  const resetPassword = useCallback((email: string) => {
    if (!email.trim() || !email.includes('@')) {
      return { ok: false, message: 'Please enter a valid email address.' };
    }
    return {
      ok: true,
      message:
        'Reset request accepted. Live email delivery requires the configured backend API.',
    };
  }, []);

  const clearPendingView = useCallback(() => {
    setPendingUserId(null);
  }, []);

  const logout = useCallback(() => {
    setPendingUserId(null);
    setSessionUserId(null);
  }, []);

  const changePassword = useCallback(
    (currentPassword: string, newPassword: string) => {
      if (!currentUser) return { ok: false, message: 'You are not signed in.' };
      if (!verifyDevPassword(currentUser.email, currentPassword)) {
        return { ok: false, message: 'Current password is incorrect.' };
      }
      if (newPassword.length < 8) {
        return { ok: false, message: 'New password must be at least 8 characters.' };
      }
      setDevPassword(currentUser.email, newPassword);
      return {
        ok: true,
        message: 'Password updated for the current session (not stored in localStorage).',
      };
    },
    [currentUser]
  );

  const updateNotifications = useCallback(
    (prefs: NotificationPreferences) => {
      commit((prev) => ({ ...prev, notifications: prefs }));
    },
    [commit]
  );

  const updateAttendanceConfig = useCallback(
    (nextConfig: AttendanceConfig) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const validationError = validateAttendanceConfig(nextConfig);
      if (validationError) {
        return { ok: false, message: validationError };
      }
      const updated: AttendanceConfig = {
        ...nextConfig,
        locationName: nextConfig.locationName.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser.name,
        coordinatesVerified: true,
      };
      commit((prev) => ({ ...prev, config: updated }));
      return {
        ok: true,
        message: 'Attendance configuration saved and applied to subsequent check-ins.',
      };
    },
    [commit, currentUser]
  );

  const markGeofenceAttendance = useCallback(
    (dateIso: string) => {
      if (!currentUser) return { ok: false, message: 'Please sign in first.' };
      let wasDuplicate = false;
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const result = upsertAttendanceRecord(prev.records, {
          memberId: currentUser.id,
          memberName: currentUser.name,
          memberRoll: currentUser.rollNumber,
          date: dateIso,
          time: formatTimeIST(nowIso),
          status: 'P',
          method: 'geofence',
          actorId: currentUser.id,
          actorName: currentUser.name,
          isAdminAction: false,
          timestamp: nowIso,
        });
        wasDuplicate = result.wasDuplicate;
        return result.wasDuplicate ? prev : { ...prev, records: result.records };
      });
      if (wasDuplicate) {
        return {
          ok: false,
          message: 'Attendance has already been recorded for today.',
        };
      }
      return {
        ok: true,
        message: 'Attendance recorded in local preview (backend Google Sheets sync pending).',
      };
    },
    [commit, currentUser]
  );

  const setManualAttendance = useCallback(
    (memberId: string, dateIso: string, status: AttendanceStatus, note?: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target) {
        return { ok: false, message: 'Member not found.' };
      }
      const existed = store.records.some(
        (r) => r.memberId === memberId && r.date === dateIso
      );
      const nowIso = new Date().toISOString();
      commit((prev) => {
        const result = upsertAttendanceRecord(prev.records, {
          memberId,
          memberName: target.name,
          memberRoll: target.rollNumber,
          date: dateIso,
          time: formatTimeIST(nowIso),
          status,
          method: 'manual',
          actorId: currentUser.id,
          actorName: currentUser.name,
          isAdminAction: true,
          note: note?.trim() || undefined,
          timestamp: nowIso,
        });
        return {
          ...prev,
          records: result.records,
          correctionLogs: result.correctionLog
            ? [result.correctionLog, ...prev.correctionLogs]
            : prev.correctionLogs,
        };
      });
      return {
        ok: true,
        message: existed
          ? `Correction saved for ${target.name}. Original method preserved in Correction Log.`
          : `Manual attendance saved for ${target.name}.`,
      };
    },
    [commit, currentUser, store.members, store.records]
  );

  const approvePendingAccount = useCallback(
    (memberId: string, asAdmin: boolean) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target || target.status !== 'pending') {
        return { ok: false, message: 'Pending account not found.' };
      }
      if (asAdmin && !canRequestAdmin(target.academicYear)) {
        return {
          ok: false,
          message: 'Only 3rd and 4th year students are eligible for Admin access.',
        };
      }
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                role: asAdmin ? 'admin' : 'member',
                status: asAdmin ? 'active_admin' : 'active_member',
                requestedAdmin: false,
                statusChangedAt: now,
                statusChangedBy: currentUser.name,
              }
            : m
        ),
      }));
      return {
        ok: true,
        message: `${target.name} approved as ${asAdmin ? 'Active Admin' : 'Active Member'}.`,
      };
    },
    [commit, currentUser, store.members]
  );

  const declinePendingAccount = useCallback(
    (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target || target.status !== 'pending') {
        return { ok: false, message: 'Pending account not found.' };
      }
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                status: 'deactivated',
                requestedAdmin: false,
                statusChangedAt: now,
                statusChangedBy: currentUser.name,
              }
            : m
        ),
      }));
      return { ok: true, message: `${target.name}'s request was declined.` };
    },
    [commit, currentUser, store.members]
  );

  const promoteMemberToAdmin = useCallback(
    (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target) return { ok: false, message: 'Member not found.' };
      if (!canPromoteToAdmin(target)) {
        return {
          ok: false,
          message:
            'Only active 3rd and 4th year members are eligible for promotion to Admin.',
        };
      }
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                role: 'admin',
                status: 'active_admin',
                statusChangedAt: now,
                statusChangedBy: currentUser.name,
              }
            : m
        ),
      }));
      return { ok: true, message: `${target.name} promoted to Active Admin.` };
    },
    [commit, currentUser, store.members]
  );

  const deactivateAccount = useCallback(
    (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (memberId === currentUser.id) {
        return { ok: false, message: 'You cannot deactivate your own account.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target) return { ok: false, message: 'Account not found.' };
      if (target.isCredentialAdmin) {
        return {
          ok: false,
          message: 'The Credential Admin account cannot be deactivated.',
        };
      }
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                status: 'deactivated',
                statusChangedAt: now,
                statusChangedBy: currentUser.name,
              }
            : m
        ),
      }));
      return {
        ok: true,
        message: `${target.name} deactivated. Historical attendance records preserved.`,
      };
    },
    [commit, currentUser, store.members]
  );

  const archiveAccount = useCallback(
    (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (memberId === currentUser.id) {
        return { ok: false, message: 'You cannot archive your own account.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target) return { ok: false, message: 'Account not found.' };
      if (target.isCredentialAdmin) {
        return {
          ok: false,
          message: 'The Credential Admin account cannot be archived.',
        };
      }
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                status: 'archived',
                statusChangedAt: now,
                statusChangedBy: currentUser.name,
              }
            : m
        ),
      }));
      return {
        ok: true,
        message: `${target.name} archived as graduated. Attendance history preserved.`,
      };
    },
    [commit, currentUser, store.members]
  );

  const reactivateAccount = useCallback(
    (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const target = store.members.find((m) => m.id === memberId);
      if (!target) return { ok: false, message: 'Account not found.' };
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                role: 'member',
                status: 'active_member',
                statusChangedAt: now,
                statusChangedBy: currentUser.name,
              }
            : m
        ),
      }));
      return { ok: true, message: `${target.name} reactivated as Active Member.` };
    },
    [commit, currentUser, store.members]
  );

  const value = useMemo(
    () => ({
      members: store.members,
      records: store.records,
      correctionLogs: store.correctionLogs,
      attendanceConfig: store.config,
      currentUser,
      pendingApprovalUser,
      notifications: store.notifications,
      pendingCount,
      login,
      register,
      resetPassword,
      clearPendingView,
      logout,
      changePassword,
      updateNotifications,
      updateAttendanceConfig,
      markGeofenceAttendance,
      setManualAttendance,
      approvePendingAccount,
      declinePendingAccount,
      promoteMemberToAdmin,
      deactivateAccount,
      archiveAccount,
      reactivateAccount,
    }),
    [
      store.members,
      store.records,
      store.correctionLogs,
      store.config,
      store.notifications,
      currentUser,
      pendingApprovalUser,
      pendingCount,
      login,
      register,
      resetPassword,
      clearPendingView,
      logout,
      changePassword,
      updateNotifications,
      updateAttendanceConfig,
      markGeofenceAttendance,
      setManualAttendance,
      approvePendingAccount,
      declinePendingAccount,
      promoteMemberToAdmin,
      deactivateAccount,
      archiveAccount,
      reactivateAccount,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
