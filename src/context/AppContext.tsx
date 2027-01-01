import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  setDevPassword,
  verifyDevPassword,
} from '../services/localAuthStore.ts';
import { loadLocalStore, saveLocalStore } from '../services/storageService.ts';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient.ts';
import {
  fetchMyProfile,
  invokeEdgeFunction,
  loadSupabaseWorkspace,
} from '../services/supabaseDataService.ts';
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
  code?: string;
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
  isLiveBackend: boolean;
  authLoading: boolean;
  members: MemberAccount[];
  records: AttendanceRecord[];
  correctionLogs: CorrectionLogEntry[];
  attendanceConfig: AttendanceConfig;
  currentUser: MemberAccount | null;
  pendingApprovalUser: MemberAccount | null;
  notifications: NotificationPreferences;
  pendingCount: number;
  refreshWorkspace: () => Promise<void>;
  syncSheetsNow: () => Promise<ActionResult>;
  login: (
    email: string,
    password: string
  ) => Promise<ActionResult & { isPending?: boolean }>;
  register: (
    payload: RegisterPayload
  ) => Promise<ActionResult & { isPending?: boolean }>;
  resetPassword: (email: string) => Promise<ActionResult>;
  clearPendingView: () => void;
  logout: () => void;
  changePassword: (currentPassword: string, newPassword: string) => Promise<ActionResult>;
  updateNotifications: (prefs: NotificationPreferences) => void;
  updateAttendanceConfig: (nextConfig: AttendanceConfig) => Promise<ActionResult>;
  markGeofenceAttendance: (
    dateIso: string,
    coords?: { latitude: number; longitude: number }
  ) => Promise<ActionResult>;
  setManualAttendance: (
    memberId: string,
    dateIso: string,
    status: AttendanceStatus,
    note?: string
  ) => Promise<ActionResult>;
  approvePendingAccount: (memberId: string, asAdmin: boolean) => Promise<ActionResult>;
  declinePendingAccount: (memberId: string) => Promise<ActionResult>;
  promoteMemberToAdmin: (memberId: string) => Promise<ActionResult>;
  deactivateAccount: (memberId: string) => Promise<ActionResult>;
  archiveAccount: (memberId: string) => Promise<ActionResult>;
  reactivateAccount: (memberId: string) => Promise<ActionResult>;
}

const DEFAULT_EMPTY_CONFIG: AttendanceConfig = {
  locationName: 'UNCONFIGURED — supply verified club location before enabling',
  latitude: 0,
  longitude: 0,
  radiusMeters: 0,
  openTime: '',
  closeTime: '',
  enabled: false,
  trackingStartDate: '',
  coordinatesVerified: false,
};

const DEFAULT_NOTIFICATIONS: NotificationPreferences = {
  attendanceReminders: true,
  adminApprovalAlerts: true,
  accountUpdates: true,
};

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isLiveBackend = isSupabaseConfigured() && Boolean(supabase);

  const [store, setStore] = useState<LocalStoreState>(() =>
    isLiveBackend
      ? {
          version: 1,
          members: [],
          records: [],
          correctionLogs: [],
          config: DEFAULT_EMPTY_CONFIG,
          notifications: DEFAULT_NOTIFICATIONS,
        }
      : loadLocalStore()
  );

  const [authLoading, setAuthLoading] = useState<boolean>(isLiveBackend);
  const [liveUser, setLiveUser] = useState<MemberAccount | null>(null);
  const [livePendingUser, setLivePendingUser] = useState<MemberAccount | null>(null);
  const hydratedUserIdRef = useRef<string | null>(null);

  // Local preview session (kept strictly in React memory)
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  const commit = useCallback(
    (updater: (prev: LocalStoreState) => LocalStoreState) => {
      setStore((prev) => {
        const next = updater(prev);
        if (!isLiveBackend) saveLocalStore(next);
        return next;
      });
    },
    [isLiveBackend]
  );

  const hydrateLiveProfile = useCallback(async (userId: string) => {
    hydratedUserIdRef.current = userId;
    const profile = await fetchMyProfile(userId);
    if (!profile) {
      hydratedUserIdRef.current = null;
      setLiveUser(null);
      setLivePendingUser(null);
      return;
    }
    if (profile.status === 'pending') {
      setLiveUser(null);
      setLivePendingUser(profile);
      return;
    }
    if (profile.status === 'deactivated' || profile.status === 'archived') {
      hydratedUserIdRef.current = null;
      setLiveUser(null);
      setLivePendingUser(null);
      return;
    }

    setLivePendingUser(null);
    setLiveUser(profile);
    const data = await loadSupabaseWorkspace(profile);
    setStore({
      version: 1,
      members: data.members,
      records: data.records,
      correctionLogs: data.correctionLogs,
      config: data.config ?? DEFAULT_EMPTY_CONFIG,
      notifications: data.notifications ?? DEFAULT_NOTIFICATIONS,
    });
  }, []);

  useEffect(() => {
    if (!isLiveBackend || !supabase) return;
    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      if (data.session?.user?.id) {
        await hydrateLiveProfile(data.session.user.id);
      }
      if (active) setAuthLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user?.id) {
        const uid = session.user.id;
        // Skip duplicate hydration if login()/getSession() already hydrated this user;
        // defer outside onAuthStateChange callback to avoid supabase-js v2 auth lock contention
        if (hydratedUserIdRef.current === uid) return;
        window.setTimeout(() => {
          if (active && hydratedUserIdRef.current !== uid) {
            void hydrateLiveProfile(uid);
          }
        }, 0);
      } else {
        hydratedUserIdRef.current = null;
        setLiveUser(null);
        setLivePendingUser(null);
        setStore({
          version: 1,
          members: [],
          records: [],
          correctionLogs: [],
          config: DEFAULT_EMPTY_CONFIG,
          notifications: DEFAULT_NOTIFICATIONS,
        });
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [isLiveBackend, hydrateLiveProfile]);

  const refreshWorkspace = useCallback(async () => {
    if (!isLiveBackend || !liveUser) return;
    const data = await loadSupabaseWorkspace(liveUser);
    setStore({
      version: 1,
      members: data.members,
      records: data.records,
      correctionLogs: data.correctionLogs,
      config: data.config ?? DEFAULT_EMPTY_CONFIG,
      notifications: data.notifications ?? DEFAULT_NOTIFICATIONS,
    });
  }, [isLiveBackend, liveUser]);

  const syncSheetsNow = useCallback(async (): Promise<ActionResult> => {
    if (!isLiveBackend) {
      return {
        ok: false,
        message: 'Live backend is not configured yet.',
      };
    }
    const res = await invokeEdgeFunction<{ ok?: boolean; message?: string }>(
      'sync-sheets',
      {}
    );
    return {
      ok: Boolean(res.ok && res.data?.ok),
      message: res.data?.message || 'Unable to trigger Google Sheets sync.',
    };
  }, [isLiveBackend]);

  const currentUser = useMemo(() => {
    if (isLiveBackend) return liveUser;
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
  }, [isLiveBackend, liveUser, store.members, sessionUserId]);

  const pendingApprovalUser = useMemo(() => {
    if (isLiveBackend) return livePendingUser;
    if (!pendingUserId) return null;
    const found = store.members.find((m) => m.id === pendingUserId);
    return found && found.status === 'pending' ? found : null;
  }, [isLiveBackend, livePendingUser, store.members, pendingUserId]);

  const pendingCount = useMemo(
    () => store.members.filter((m) => m.status === 'pending').length,
    [store.members]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const normalized = email.trim().toLowerCase();

      if (isLiveBackend && supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalized,
          password,
        });
        if (error || !data.user) {
          return {
            ok: false,
            message: error?.message || 'Invalid email or password.',
          };
        }
        const profile = await fetchMyProfile(data.user.id);
        if (!profile) {
          await supabase.auth.signOut();
          return {
            ok: false,
            message: 'Account profile not found. Please contact a Club Admin.',
          };
        }
        if (profile.status === 'deactivated') {
          await supabase.auth.signOut();
          return {
            ok: false,
            message:
              'This account has been deactivated. Contact a Club Admin for assistance.',
          };
        }
        if (profile.status === 'archived') {
          await supabase.auth.signOut();
          return {
            ok: false,
            message:
              'This account is archived as a graduated member. Historical attendance remains preserved.',
          };
        }
        if (profile.status === 'pending') {
          setLivePendingUser(profile);
          setLiveUser(null);
          return {
            ok: true,
            isPending: true,
            message: 'Your account is awaiting Admin approval.',
          };
        }

        await hydrateLiveProfile(data.user.id);
        return { ok: true, message: `Signed in as ${profile.name}.` };
      }

      // Local preview fallback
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
    [isLiveBackend, store.members, hydrateLiveProfile]
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const normalizedEmail = payload.email.trim().toLowerCase();
      const normalizedRoll = payload.rollNumber.trim().toUpperCase();
      const eligibleForAdminRequest = canRequestAdmin(payload.academicYear);
      const wantsAdmin = eligibleForAdminRequest && payload.requestAdmin;

      if (isLiveBackend && supabase) {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password: payload.password,
          options: {
            data: {
              full_name: payload.name.trim(),
              roll_number: normalizedRoll,
              branch: payload.branch,
              academic_year: String(payload.academicYear),
              requested_admin: wantsAdmin,
            },
          },
        });
        if (error) {
          return { ok: false, message: error.message || 'Unable to register account.' };
        }
        // Database trigger ALWAYS creates accounts as role='member', status='pending'.
        // Only query profiles when Supabase returned an active session (avoids 401 when
        // email confirmation is required before sign-in).
        if (data.session && data.user) {
          const profile = await fetchMyProfile(data.user.id);
          if (profile) {
            hydratedUserIdRef.current = data.user.id;
            setLivePendingUser(profile);
            setLiveUser(null);
          }
        }
        return {
          ok: true,
          isPending: true,
          message:
            'Registration submitted. Verify your email if prompted — every new account awaits Club Admin approval.',
        };
      }

      // Local preview fallback
      if (store.members.some((m) => m.email.toLowerCase() === normalizedEmail)) {
        return { ok: false, message: 'An account with this email already exists.' };
      }
      if (store.members.some((m) => m.rollNumber.toUpperCase() === normalizedRoll)) {
        return { ok: false, message: 'An account with this roll number already exists.' };
      }
      const newMember: MemberAccount = {
        id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: payload.name.trim(),
        email: normalizedEmail,
        rollNumber: normalizedRoll,
        branch: payload.branch,
        academicYear: payload.academicYear,
        role: 'member',
        status: wantsAdmin ? 'pending' : 'active_member',
        requestedAdmin: wantsAdmin,
        joinedDate: getTodayIsoDate(),
      };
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
    [isLiveBackend, commit, store.members]
  );

  const resetPassword = useCallback(
    async (email: string) => {
      if (!email.trim() || !email.includes('@')) {
        return { ok: false, message: 'Please enter a valid email address.' };
      }
      if (isLiveBackend && supabase) {
        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          { redirectTo: window.location.origin }
        );
        if (error) return { ok: false, message: error.message };
        return {
          ok: true,
          message: 'If this email is registered, a password reset link has been sent.',
        };
      }
      return {
        ok: true,
        message:
          'Reset request accepted. Live email delivery requires the configured backend API.',
      };
    },
    [isLiveBackend]
  );

  const clearPendingView = useCallback(() => {
    setPendingUserId(null);
    setLivePendingUser(null);
    if (isLiveBackend && supabase) {
      void supabase.auth.signOut();
    }
  }, [isLiveBackend]);

  const logout = useCallback(() => {
    hydratedUserIdRef.current = null;
    setPendingUserId(null);
    setSessionUserId(null);
    setLivePendingUser(null);
    setLiveUser(null);
    if (isLiveBackend && supabase) {
      void supabase.auth.signOut();
    }
  }, [isLiveBackend]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!currentUser) return { ok: false, message: 'You are not signed in.' };
      if (newPassword.length < 8) {
        return { ok: false, message: 'New password must be at least 8 characters.' };
      }
      if (isLiveBackend && supabase) {
        // Re-verify current password first
        const { error: verifyErr } = await supabase.auth.signInWithPassword({
          email: currentUser.email,
          password: currentPassword,
        });
        if (verifyErr) {
          return { ok: false, message: 'Current password is incorrect.' };
        }
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) return { ok: false, message: error.message };
        return { ok: true, message: 'Password updated successfully.' };
      }
      if (!verifyDevPassword(currentUser.email, currentPassword)) {
        return { ok: false, message: 'Current password is incorrect.' };
      }
      setDevPassword(currentUser.email, newPassword);
      return {
        ok: true,
        message: 'Password updated for the current session (not stored in localStorage).',
      };
    },
    [isLiveBackend, currentUser]
  );

  const updateNotifications = useCallback(
    (prefs: NotificationPreferences) => {
      commit((prev) => ({ ...prev, notifications: prefs }));
      if (isLiveBackend && supabase && currentUser) {
        void supabase
          .from('notification_preferences')
          .upsert({
            user_id: currentUser.id,
            attendance_reminders: prefs.attendanceReminders,
            admin_approval_alerts: prefs.adminApprovalAlerts,
            account_updates: prefs.accountUpdates,
          })
          .then(({ error }) => {
            if (error) {
              console.error('Failed to persist notification preferences:', error.message);
            }
          });
      }
    },
    [isLiveBackend, commit, currentUser]
  );

  const updateAttendanceConfig = useCallback(
    async (nextConfig: AttendanceConfig) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      const validationError = validateAttendanceConfig(nextConfig);
      if (validationError) {
        return { ok: false, message: validationError };
      }

      if (isLiveBackend) {
        const res = await invokeEdgeFunction<{
          ok?: boolean;
          message?: string;
        }>(
          'attendance-config',
          {
            locationName: nextConfig.locationName.trim(),
            latitude: nextConfig.latitude,
            longitude: nextConfig.longitude,
            radiusMeters: nextConfig.radiusMeters,
            openTime: nextConfig.openTime,
            closeTime: nextConfig.closeTime,
            trackingStartDate: nextConfig.trackingStartDate,
            enabled: nextConfig.enabled,
            coordinatesVerified: true,
          },
          'PUT'
        );
        if (!res.ok || !res.data?.ok) {
          return {
            ok: false,
            message: res.data?.message || 'Failed to save attendance configuration.',
          };
        }
        await refreshWorkspace();
        return { ok: true, message: res.data.message || 'Configuration saved.' };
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
    [isLiveBackend, commit, currentUser, refreshWorkspace]
  );

  const markGeofenceAttendance = useCallback(
    async (dateIso: string, coords?: { latitude: number; longitude: number }) => {
      if (!currentUser) return { ok: false, message: 'Please sign in first.' };

      if (isLiveBackend) {
        if (!coords) {
          return { ok: false, message: 'Location coordinates are required.' };
        }
        const res = await invokeEdgeFunction<{
          ok?: boolean;
          code?: string;
          message?: string;
        }>('mark-attendance', {
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
        if (!res.ok || !res.data?.ok) {
          return {
            ok: false,
            code: res.data?.code,
            message: res.data?.message || 'Attendance could not be recorded.',
          };
        }
        await refreshWorkspace();
        return {
          ok: true,
          message: res.data.message || 'Attendance recorded successfully.',
        };
      }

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
          code: 'duplicate',
          message: 'Attendance has already been recorded for today.',
        };
      }
      return {
        ok: true,
        message: 'Attendance recorded in local preview (backend Google Sheets sync pending).',
      };
    },
    [isLiveBackend, commit, currentUser, refreshWorkspace]
  );

  const setManualAttendance = useCallback(
    async (
      memberId: string,
      dateIso: string,
      status: AttendanceStatus,
      note?: string
    ) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }

      if (isLiveBackend) {
        const res = await invokeEdgeFunction<{ ok?: boolean; message?: string }>(
          'manual-attendance',
          { memberId, dateIso, status, note: note?.trim() || undefined }
        );
        if (!res.ok || !res.data?.ok) {
          return {
            ok: false,
            message: res.data?.message || 'Unable to save manual attendance.',
          };
        }
        await refreshWorkspace();
        return { ok: true, message: res.data.message || 'Attendance saved.' };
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
    [isLiveBackend, commit, currentUser, store.members, store.records, refreshWorkspace]
  );

  const runLiveMemberAction = useCallback(
    async (memberId: string, action: string): Promise<ActionResult> => {
      const res = await invokeEdgeFunction<{ ok?: boolean; message?: string }>(
        'manage-member',
        { memberId, action }
      );
      if (!res.ok || !res.data?.ok) {
        return {
          ok: false,
          message: res.data?.message || 'Unable to update member account.',
        };
      }
      await refreshWorkspace();
      return { ok: true, message: res.data.message || 'Account updated.' };
    },
    [refreshWorkspace]
  );

  const approvePendingAccount = useCallback(
    async (memberId: string, asAdmin: boolean) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (isLiveBackend) {
        return runLiveMemberAction(memberId, asAdmin ? 'approve_admin' : 'approve_member');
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
    [isLiveBackend, runLiveMemberAction, commit, currentUser, store.members]
  );

  const declinePendingAccount = useCallback(
    async (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (isLiveBackend) return runLiveMemberAction(memberId, 'decline_pending');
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
    [isLiveBackend, runLiveMemberAction, commit, currentUser, store.members]
  );

  const promoteMemberToAdmin = useCallback(
    async (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (isLiveBackend) return runLiveMemberAction(memberId, 'promote_admin');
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
    [isLiveBackend, runLiveMemberAction, commit, currentUser, store.members]
  );

  const deactivateAccount = useCallback(
    async (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (isLiveBackend) return runLiveMemberAction(memberId, 'deactivate');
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
    [isLiveBackend, runLiveMemberAction, commit, currentUser, store.members]
  );

  const archiveAccount = useCallback(
    async (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (isLiveBackend) return runLiveMemberAction(memberId, 'archive');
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
    [isLiveBackend, runLiveMemberAction, commit, currentUser, store.members]
  );

  const reactivateAccount = useCallback(
    async (memberId: string) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { ok: false, message: 'Admin permission required.' };
      }
      if (isLiveBackend) return runLiveMemberAction(memberId, 'reactivate');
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
    [isLiveBackend, runLiveMemberAction, commit, currentUser, store.members]
  );

  const value = useMemo(
    () => ({
      isLiveBackend,
      authLoading,
      members: store.members,
      records: store.records,
      correctionLogs: store.correctionLogs,
      attendanceConfig: store.config,
      currentUser,
      pendingApprovalUser,
      notifications: store.notifications,
      pendingCount,
      refreshWorkspace,
      syncSheetsNow,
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
      isLiveBackend,
      authLoading,
      store.members,
      store.records,
      store.correctionLogs,
      store.config,
      store.notifications,
      currentUser,
      pendingApprovalUser,
      pendingCount,
      refreshWorkspace,
      syncSheetsNow,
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
