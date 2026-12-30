import { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  formatAdminDenyConsoleMessage,
  resolveAdminRouteDecision,
  type AdminAccessState,
} from './lib/adminAccess';
import { readCachedLastActiveMs, shouldUpdateLastActive, writeCachedLastActiveMs } from './lib/activity';
import { isUserEmailReady, mapFirebaseAuthError } from './lib/authHelpers';
import {
  createFeedbackDoc,
  createOpportunityWithReminders,
  deleteOpportunityWithReminders,
  deleteUserAccountData,
  ensureUserProfile,
  logExtractionClientFallback,
  subscribeOpportunities,
  subscribeReminders,
  toggleOpportunityApplied,
  touchUserLastActive,
  updateOpportunityChecklist,
  updateOpportunityDetails,
  updateOpportunityEligibilityOverrides,
  updateUserProfileDoc,
} from './lib/firestoreStore';
import {
  fetchAppliedUpdatesApi,
  profileToSyncUser,
  sendTestReminderApi,
  syncRemindersApi,
} from './lib/remindersClient';
import { buildDemoSeedData } from './lib/demoData';
import { computeReminderSchedule, separateLegacyEligibilityAndDocs } from './lib/deadline';
import { compressImageFileToJpeg } from './lib/imageUtils';
import { buildAddDraftFieldsFromShare, consumePendingShareTarget } from './lib/pwa';
import {
  applyThemeToDocument,
  getSystemPrefersDark,
  readStoredThemePreference,
  resolveEffectiveTheme,
  toggleEffectiveTheme,
  writeStoredThemePreference,
  type ThemePreference,
} from './lib/theme';
import { AddScreen, type AddDraftState } from './components/AddScreen';
import { AdminAccessScreen } from './components/AdminAccessScreen';
import { AdminDashboardScreen } from './components/AdminDashboardScreen';
import { AppShellExtrasContext } from './components/AppShell';
import {
  ConfirmScreen,
  extractionToConfirmDraft,
  opportunityToConfirmDraft,
  type ConfirmDraft,
} from './components/ConfirmScreen';
import { DetailScreen } from './components/DetailScreen';
import { FeedbackModal, type FeedbackSubmitPayload } from './components/FeedbackModal';
import { OnboardingScreen } from './components/OnboardingScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { TrackerScreen, type FilterChip } from './components/TrackerScreen';
import { VerifyEmailScreen } from './components/VerifyEmailScreen';
import { WelcomeScreen } from './components/WelcomeScreen';
import type {
  EligibilityOverrideValue,
  ExtractApiResponse,
  Opportunity,
  Reminder,
  SourceType,
  UserProfile,
} from './types';

type Screen = 'tracker' | 'add' | 'confirm' | 'detail' | 'profile' | 'admin';

const DEMO_STORAGE_KEY = 'oya_apply_demo_v1';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [isDemo, setIsDemo] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });
  const isDemoRef = useRef(isDemo);
  isDemoRef.current = isDemo;
  const pendingSignupNameRef = useRef<string | undefined>(undefined);
  const reconciledUidRef = useRef<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  const [adminAccess, setAdminAccess] = useState<AdminAccessState>({
    status: 'loading',
    uid: null,
  });
  const [adminCheckNonce, setAdminCheckNonce] = useState(0);
  const loggedAdminDenyKeyRef = useRef<string | null>(null);

  const [screen, setScreen] = useState<Screen>(() =>
    typeof window !== 'undefined' && window.location.pathname === '/admin'
      ? 'admin'
      : 'tracker'
  );
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [trackerTab, setTrackerTab] = useState<'tracker' | 'applied'>('tracker');
  const [filter, setFilter] = useState<FilterChip>('all');
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [confirmDraft, setConfirmDraft] = useState<ConfirmDraft | null>(null);

  const [addDraft, setAddDraft] = useState<AddDraftState>(() => {
    const params = new URLSearchParams(window.location.search);
    const fields = buildAddDraftFieldsFromShare({
      title: params.get('title') || '',
      text: params.get('text') || '',
      url: params.get('url') || '',
    });
    return {
      ...fields,
      images: [],
    };
  });

  const [profileReturnScreen, setProfileReturnScreen] = useState<'tracker' | 'confirm'>('tracker');
  const [profileFocusField, setProfileFocusField] = useState<keyof UserProfile | undefined>(
    undefined
  );

  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    readStoredThemePreference()
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark()
  );
  const effectiveTheme = resolveEffectiveTheme(themePreference, systemPrefersDark);

  useEffect(() => {
    applyThemeToDocument(effectiveTheme);
  }, [effectiveTheme]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handleChangeThemePreference = (nextPref: ThemePreference) => {
    setThemePreference(nextPref);
    writeStoredThemePreference(nextPref);
  };

  const handleToggleTheme = () => {
    handleChangeThemePreference(toggleEffectiveTheme(effectiveTheme));
  };

  // Scroll to top cleanly on screen changes
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen, trackerTab]);

  // Keep /admin URL synced with browser back/forward
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === '/admin') {
        setScreen('admin');
      } else {
        setScreen((prev) => (prev === 'admin' ? 'tracker' : prev));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Single source of truth for admin access: verify ID token & read is_admin on the server
  useEffect(() => {
    if (!authReady) return;
    if (!user || !isUserEmailReady(user)) {
      setAdminAccess({
        status: 'denied',
        uid: user?.uid ?? null,
        reason: !user ? 'no_token' : 'email_not_verified',
        message: !user
          ? 'No signed-in user or Firebase ID token.'
          : 'Your email address is not verified yet.',
      });
      return;
    }

    let cancelled = false;
    const uid = user.uid;
    setAdminAccess({ status: 'loading', uid });

    void (async () => {
      try {
        const token = await user.getIdToken();
        if (!token) {
          if (!cancelled) {
            setAdminAccess({
              status: 'denied',
              uid,
              reason: 'no_token',
              message: 'No Firebase ID token available.',
            });
          }
          return;
        }

        const res = await fetch('/api/admin/check', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          isAdmin?: boolean;
          reason?: string;
          message?: string;
        };

        if (cancelled) return;
        if (res.ok && json.ok && json.isAdmin === true) {
          setAdminAccess({ status: 'allowed', uid });
          return;
        }

        const reason =
          json.reason ||
          (res.status === 401
            ? 'no_token'
            : res.status === 403
              ? 'is_admin_missing_or_false'
              : 'server_error');
        const message = json.message || `Server returned HTTP ${res.status}.`;
        setAdminAccess({ status: 'denied', uid, reason, message });
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Network error calling /api/admin/check.';
        setAdminAccess({ status: 'denied', uid, reason: 'server_error', message });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user, adminCheckNonce]);

  const adminDecision = resolveAdminRouteDecision({
    authReady,
    hasUser: Boolean(user),
    userUid: user?.uid ?? null,
    emailReady: Boolean(user && isUserEmailReady(user)),
    adminAccess:
      profileLoadError && adminAccess.status === 'allowed'
        ? {
            status: 'denied',
            uid: user?.uid ?? null,
            reason: 'server_error',
            message: profileLoadError,
          }
        : adminAccess,
    hasProfile: Boolean(profile),
  });

  // Log the exact admin denial reason to the console when viewing /admin
  useEffect(() => {
    if (screen !== 'admin' || adminDecision !== 'denied') {
      loggedAdminDenyKeyRef.current = null;
      return;
    }
    const reason = profileLoadError
      ? 'server_error'
      : adminAccess.status === 'denied'
        ? adminAccess.reason
        : !user
          ? 'no_token'
          : !isUserEmailReady(user)
            ? 'email_not_verified'
            : 'server_error';
    const message = profileLoadError
      ? profileLoadError
      : adminAccess.status === 'denied'
        ? adminAccess.message
        : !user
          ? 'No signed-in user or Firebase ID token.'
          : 'Your email address is not verified yet.';
    const logKey = `${user?.uid ?? 'anon'}:${reason}:${message}`;
    if (loggedAdminDenyKeyRef.current !== logKey) {
      loggedAdminDenyKeyRef.current = logKey;
      console.error(formatAdminDenyConsoleMessage(reason, message));
    }
  }, [screen, adminDecision, adminAccess, profileLoadError, user]);

  // Update lastActiveAt on the user's profile at most once per hour
  useEffect(() => {
    if (!authReady || !user || !isUserEmailReady(user) || !profile) return;

    const uid = user.uid;
    const maybeTouchLastActive = () => {
      const nowMs = Date.now();
      const shouldUpdate = shouldUpdateLastActive({
        lastActiveIso: profile.lastActiveAt,
        cachedTimestampMs: readCachedLastActiveMs(uid),
        nowMs,
      });
      if (!shouldUpdate) return;
      writeCachedLastActiveMs(uid, nowMs);
      const nextIso = new Date(nowMs).toISOString();
      setProfile((prev) => (prev && prev.userId === uid ? { ...prev, lastActiveAt: nextIso } : prev));
      void touchUserLastActive(uid).catch(() => {});
    };

    maybeTouchLastActive();
    window.addEventListener('focus', maybeTouchLastActive);
    return () => window.removeEventListener('focus', maybeTouchLastActive);
  }, [authReady, user, profile, screen]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setIsDemo(false);
        setProfileLoadError(null);
        if (isUserEmailReady(nextUser)) {
          setDataLoading(true);
          try {
            const loadedProfile = await ensureUserProfile(
              nextUser,
              pendingSignupNameRef.current
            );
            pendingSignupNameRef.current = undefined;
            setProfile(loadedProfile);
            const idToken = await nextUser.getIdToken().catch(() => null);
            void syncRemindersApi(idToken, {
              action: 'sync_user',
              user: profileToSyncUser(loadedProfile)!,
            });
          } catch (err) {
            console.error(err);
            setProfileLoadError(
              err instanceof Error && err.message ? err.message : 'Failed to load profile.'
            );
            setDataLoading(false);
          }
        } else {
          setProfile(null);
          setOpportunities([]);
          setReminders([]);
          setDataLoading(false);
        }
      } else if (!isDemoRef.current) {
        setProfile(null);
        setProfileLoadError(null);
        reconciledUidRef.current = null;
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Firestore real-time subscriptions gated strictly on authReady & verified user
  useEffect(() => {
    if (!authReady || !user || !isUserEmailReady(user)) return;
    setDataLoading(true);
    const unsubOpps = subscribeOpportunities(user.uid, (items) => {
      setOpportunities(items);
      setDataLoading(false);
    });
    const unsubRems = subscribeReminders(user.uid, (items) => {
      setReminders(items);
    });
    return () => {
      unsubOpps();
      unsubRems();
    };
  }, [authReady, user]);

  // Reconcile one-click "I've already applied" & unsubscribe links clicked from emails
  useEffect(() => {
    if (!authReady || !user || !isUserEmailReady(user) || !profile || dataLoading) return;
    if (reconciledUidRef.current === user.uid) return;
    reconciledUidRef.current = user.uid;

    void (async () => {
      const idToken = await user.getIdToken().catch(() => null);
      const updates = await fetchAppliedUpdatesApi(idToken);
      if (!updates?.ok || !updates.dbConfigured) return;

      const appliedSet = new Set(updates.appliedOpportunityIds || []);
      for (const opp of opportunities) {
        if (appliedSet.has(opp.id) && opp.status !== 'applied') {
          const related = reminders.filter((r) => r.opportunityId === opp.id);
          await toggleOpportunityApplied(opp.id, true, related).catch(() => {});
        }
      }

      if (updates.remindersEnabled === false && profile.remindersEnabled !== false) {
        await updateUserProfileDoc(user.uid, { remindersEnabled: false }).catch(() => {});
        setProfile((prev) => (prev ? { ...prev, remindersEnabled: false } : prev));
      }
    })();
  }, [authReady, user, profile, dataLoading, opportunities, reminders]);

  // Demo mode initialization & localStorage persistence
  useEffect(() => {
    if (!isDemo || user) return;
    const params = new URLSearchParams(window.location.search);
    const forceOnboarding = params.get('onboarding') === '1';
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos';
    if (!forceOnboarding) {
      try {
        const saved = localStorage.getItem(DEMO_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as {
            profile: UserProfile;
            opportunities: Opportunity[];
            reminders: Reminder[];
          };
          if (parsed?.profile && Array.isArray(parsed?.opportunities)) {
            setProfile(parsed.profile);
            setOpportunities(parsed.opportunities);
            setReminders(parsed.reminders || []);
            return;
          }
        }
      } catch {
        // ignore corrupt localStorage
      }
    }
    const seed = buildDemoSeedData(browserTz);
    if (forceOnboarding) {
      seed.profile = {
        userId: seed.profile.userId,
        fullName: seed.profile.fullName,
        firstName: seed.profile.firstName,
        email: seed.profile.email,
        timezone: seed.profile.timezone,
        remindersEnabled: true,
        onboarded: false,
      };
    }
    setProfile(seed.profile);
    setOpportunities(seed.opportunities);
    setReminders(seed.reminders);
  }, [isDemo, user]);

  useEffect(() => {
    if (!isDemo || user || !profile) return;
    try {
      localStorage.setItem(
        DEMO_STORAGE_KEY,
        JSON.stringify({ profile, opportunities, reminders })
      );
    } catch {
      // ignore quota errors
    }
  }, [isDemo, user, profile, opportunities, reminders]);

  // Auto-open Add screen if shared content arrived via query params or Web Share Target
  useEffect(() => {
    if (!user && !isDemo) return;
    const params = new URLSearchParams(window.location.search);
    const hasQueryShare = Boolean(params.get('text') || params.get('url') || params.get('title'));
    const hasSwShare = params.get('shared') === '1';

    if (hasQueryShare) {
      setScreen('add');
    }

    if (!hasSwShare) return;

    let cancelled = false;
    void (async () => {
      const pending = await consumePendingShareTarget();
      if (cancelled || !pending) return;

      const fields = buildAddDraftFieldsFromShare({
        title: pending.title,
        text: pending.text,
        url: pending.url,
      });

      const compressedImages: AddDraftState['images'] = [];
      for (const file of pending.files.slice(0, 3)) {
        try {
          const item = await compressImageFileToJpeg(file, {
            maxLongSide: 1600,
            quality: 0.8,
          });
          compressedImages.push(item);
        } catch {
          // Skip invalid or unreadable shared image file
        }
      }

      if (cancelled) return;
      if (fields.text || fields.url || compressedImages.length > 0) {
        setAddDraft({
          tab: compressedImages.length > 0 && !fields.text && !fields.url ? 'screenshot' : fields.tab,
          text: fields.text,
          url: fields.url,
          images: compressedImages,
        });
        setScreen('add');
      }

      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('shared');
        window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      } catch {
        // Ignore history errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, isDemo]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setScreen('tracker');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      setScreen('tracker');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSignUp = async (fullName: string, email: string, password: string) => {
    setAuthError(null);
    setAuthLoading(true);
    pendingSignupNameRef.current = fullName;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName }).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});
      setScreen('tracker');
    } catch (err) {
      pendingSignupNameRef.current = undefined;
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err || '');
      if (!raw.includes('auth/user-not-found')) {
        setAuthError(mapFirebaseAuthError(err));
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCheckVerified = async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    await current.getIdToken(true);
    const refreshed = auth.currentUser;
    if (refreshed && isUserEmailReady(refreshed)) {
      setUser(refreshed);
      const loadedProfile = await ensureUserProfile(
        refreshed,
        pendingSignupNameRef.current
      );
      pendingSignupNameRef.current = undefined;
      setProfile(loadedProfile);
      const idToken = await refreshed.getIdToken().catch(() => null);
      void syncRemindersApi(idToken, {
        action: 'sync_user',
        user: profileToSyncUser(loadedProfile)!,
      });
      return true;
    }
    return false;
  };

  const handleResendVerification = async () => {
    const current = auth.currentUser;
    if (!current) return;
    await sendEmailVerification(current);
  };

  const handleEnterDemo = () => {
    setAuthError(null);
    setIsDemo(true);
    setScreen('tracker');
  };

  const handleSignOut = async () => {
    if (isDemo) {
      setIsDemo(false);
      setProfile(null);
      setOpportunities([]);
      setReminders([]);
      setScreen('tracker');
      return;
    }
    await signOut(auth);
    setOpportunities([]);
    setReminders([]);
    setScreen('tracker');
  };

  const handleDeleteAccount = async () => {
    if (isDemo && !user) {
      try {
        localStorage.removeItem(DEMO_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      setIsDemo(false);
      setProfile(null);
      setOpportunities([]);
      setReminders([]);
      setScreen('tracker');
      return;
    }

    if (!user) return;
    const idToken = await getIdToken();
    await syncRemindersApi(idToken, { action: 'delete_account' });
    await deleteUserAccountData(user.uid);
    try {
      await deleteUser(user);
    } catch {
      // If Firebase Auth requires recent login, Firestore data is already wiped; sign out cleanly
    }
    try {
      await signOut(auth);
    } catch {
      // ignore if deleteUser already signed out
    }
    setProfile(null);
    setOpportunities([]);
    setReminders([]);
    setScreen('tracker');
  };

  const getIdToken = async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  };

  const handleExtracted = (
    result: ExtractApiResponse,
    sourceType: SourceType,
    rawInput: string
  ) => {
    if (!result.extraction) return;
    const tz = profile?.timezone || result.resolvedTimezone || 'Africa/Lagos';
    const draft = extractionToConfirmDraft({
      extraction: result.extraction,
      deadlineAtIso: result.deadlineAtIso ?? null,
      resolvedTimezone: tz,
      defaultedTime: Boolean(result.defaultedTime),
      sourceType,
      rawInput,
    });
    setConfirmDraft(draft);
    setScreen('confirm');
  };

  const handleSaveConfirm = async (payload: {
    mode: 'create' | 'edit';
    existingId?: string;
    title: string;
    category: Opportunity['category'];
    organisation: string;
    deadlineAt: string | null;
    deadlineSourceText: string;
    deadlineConfidence: Opportunity['deadlineConfidence'];
    opensAt: string | null;
    benefits: string;
    eligibility: string[];
    eligibilityOverrides: Record<string, EligibilityOverrideValue>;
    skills: string[];
    requirements: string[];
    applicationUrl: string;
    sourceType: SourceType;
    rawInput: string;
  }) => {
    const tz = profile?.timezone || 'Africa/Lagos';

    if (isDemo && !user) {
      if (payload.mode === 'edit' && payload.existingId) {
        setOpportunities((prev) =>
          prev.map((o) =>
            o.id === payload.existingId
              ? {
                  ...o,
                  title: payload.title,
                  category: payload.category,
                  organisation: payload.organisation,
                  deadlineAt: payload.deadlineAt,
                  deadlineSourceText: payload.deadlineSourceText,
                  deadlineConfidence: payload.deadlineConfidence,
                  opensAt: payload.opensAt,
                  benefits: payload.benefits,
                  eligibility: payload.eligibility,
                  eligibilityOverrides: payload.eligibilityOverrides,
                  skills: payload.skills,
                  requirements: payload.requirements,
                  applicationUrl: payload.applicationUrl,
                }
              : o
          )
        );
        const schedule = computeReminderSchedule(payload.deadlineAt, tz);
        setReminders((prev) => [
          ...prev.filter((r) => r.opportunityId !== payload.existingId),
          ...schedule.upcoming.map((s) => ({
            id: `${payload.existingId}_${s.kind}`,
            userId: 'demo-student',
            opportunityId: payload.existingId!,
            kind: s.kind,
            sendAt: s.sendAtIso,
            sentAt: null,
            cancelledAt: null,
            actionToken: `demo_${payload.existingId}_${s.kind}`,
          })),
        ]);
        setSelectedOppId(payload.existingId);
        setScreen('detail');
        return;
      }

      const newId = `opp_${Date.now()}`;
      const newOpp: Opportunity = {
        id: newId,
        userId: 'demo-student',
        title: payload.title,
        category: payload.category,
        organisation: payload.organisation,
        deadlineAt: payload.deadlineAt,
        deadlineSourceText: payload.deadlineSourceText,
        deadlineConfidence: payload.deadlineConfidence,
        opensAt: payload.opensAt,
        benefits: payload.benefits,
        eligibility: payload.eligibility,
        eligibilityOverrides: payload.eligibilityOverrides,
        skills: payload.skills,
        requirements: payload.requirements,
        applicationUrl: payload.applicationUrl,
        sourceType: payload.sourceType,
        rawInput: payload.rawInput,
        status: 'saved',
        appliedAt: null,
        createdAt: new Date().toISOString(),
      };
      const schedule = computeReminderSchedule(payload.deadlineAt, tz);
      const newRems: Reminder[] = schedule.upcoming.map((s) => ({
        id: `${newId}_${s.kind}`,
        userId: 'demo-student',
        opportunityId: newId,
        kind: s.kind,
        sendAt: s.sendAtIso,
        sentAt: null,
        cancelledAt: null,
        actionToken: `demo_${newId}_${s.kind}`,
      }));

      setOpportunities((prev) => [newOpp, ...prev]);
      setReminders((prev) => [...prev, ...newRems]);
      setAddDraft({ tab: 'text', text: '', url: '', images: [] });
      setConfirmDraft(null);
      setSelectedOppId(newId);
      setTrackerTab('tracker');
      setScreen('detail');
      return;
    }

    if (!user) return;

    if (payload.mode === 'edit' && payload.existingId) {
      await updateOpportunityDetails(
        user.uid,
        payload.existingId,
        tz,
        {
          title: payload.title,
          category: payload.category,
          organisation: payload.organisation,
          deadlineAt: payload.deadlineAt,
          deadlineSourceText: payload.deadlineSourceText,
          deadlineConfidence: payload.deadlineConfidence,
          opensAt: payload.opensAt,
          benefits: payload.benefits,
          eligibility: payload.eligibility,
          skills: payload.skills,
          requirements: payload.requirements,
          applicationUrl: payload.applicationUrl,
        },
        reminders
      );
      await updateOpportunityEligibilityOverrides(
        payload.existingId,
        payload.eligibilityOverrides
      );
      const existingOpp = opportunities.find((o) => o.id === payload.existingId);
      const idToken = await getIdToken();
      void syncRemindersApi(idToken, {
        action: 'sync_opportunity',
        user: profileToSyncUser(profile),
        opportunity: {
          id: payload.existingId,
          title: payload.title,
          benefits: payload.benefits,
          requirements: payload.requirements,
          completedRequirements: existingOpp?.completedRequirements || [],
          applicationUrl: payload.applicationUrl,
          deadlineAt: payload.deadlineAt,
          status: existingOpp?.status || 'saved',
        },
      });
      setConfirmDraft(null);
      setSelectedOppId(payload.existingId);
      setScreen('detail');
      return;
    }

    const newId = await createOpportunityWithReminders(user.uid, tz, {
      title: payload.title,
      category: payload.category,
      organisation: payload.organisation,
      deadlineAt: payload.deadlineAt,
      deadlineSourceText: payload.deadlineSourceText,
      deadlineConfidence: payload.deadlineConfidence,
      opensAt: payload.opensAt,
      benefits: payload.benefits,
      eligibility: payload.eligibility,
      eligibilityOverrides: payload.eligibilityOverrides,
      skills: payload.skills,
      requirements: payload.requirements,
      completedRequirements: [],
      applicationUrl: payload.applicationUrl,
      sourceType: payload.sourceType,
      rawInput: payload.rawInput,
      status: 'saved',
    });

    const idToken = await getIdToken();
    void syncRemindersApi(idToken, {
      action: 'sync_opportunity',
      user: profileToSyncUser(profile),
      opportunity: {
        id: newId,
        title: payload.title,
        benefits: payload.benefits,
        requirements: payload.requirements,
        completedRequirements: [],
        applicationUrl: payload.applicationUrl,
        deadlineAt: payload.deadlineAt,
        status: 'saved',
      },
    });

    setAddDraft({ tab: 'text', text: '', url: '', images: [] });
    setConfirmDraft(null);
    setSelectedOppId(newId);
    setTrackerTab('tracker');
    setScreen('detail');
  };

  const handleToggleApplied = async (opp: Opportunity, nextApplied: boolean) => {
    const related = reminders.filter((r) => r.opportunityId === opp.id);

    if (isDemo && !user) {
      const nowIso = new Date().toISOString();
      setOpportunities((prev) =>
        prev.map((o) =>
          o.id === opp.id
            ? {
                ...o,
                status: nextApplied ? 'applied' : 'saved',
                appliedAt: nextApplied ? nowIso : null,
              }
            : o
        )
      );
      setReminders((prev) =>
        prev.map((r) =>
          r.opportunityId === opp.id
            ? { ...r, cancelledAt: nextApplied ? nowIso : null }
            : r
        )
      );
      return;
    }

    await toggleOpportunityApplied(opp.id, nextApplied, related);
    const idToken = await getIdToken();
    void syncRemindersApi(idToken, {
      action: 'sync_opportunity',
      user: profileToSyncUser(profile),
      opportunity: {
        id: opp.id,
        title: opp.title,
        benefits: opp.benefits,
        requirements: separateLegacyEligibilityAndDocs(opp).requirements,
        completedRequirements: opp.completedRequirements || [],
        applicationUrl: opp.applicationUrl,
        deadlineAt: opp.deadlineAt,
        status: nextApplied ? 'applied' : 'saved',
      },
    });
  };

  const handleDeleteOpportunity = async (opp: Opportunity) => {
    const related = reminders.filter((r) => r.opportunityId === opp.id);
    if (isDemo && !user) {
      setOpportunities((prev) => prev.filter((o) => o.id !== opp.id));
      setReminders((prev) => prev.filter((r) => r.opportunityId !== opp.id));
      setSelectedOppId(null);
      setScreen('tracker');
      return;
    }
    await deleteOpportunityWithReminders(opp.id, related);
    const idToken = await getIdToken();
    void syncRemindersApi(idToken, {
      action: 'delete_opportunity',
      user: profileToSyncUser(profile),
      opportunityId: opp.id,
    });
    setSelectedOppId(null);
    setScreen('tracker');
  };

  const handleToggleRequirement = async (opp: Opportunity, requirement: string) => {
    const current = opp.completedRequirements || [];
    const exists = current.includes(requirement);
    const next = exists
      ? current.filter((item) => item !== requirement)
      : [...current, requirement];

    if (isDemo && !user) {
      setOpportunities((prev) =>
        prev.map((o) =>
          o.id === opp.id ? { ...o, completedRequirements: next } : o
        )
      );
      return;
    }

    setOpportunities((prev) =>
      prev.map((o) =>
        o.id === opp.id ? { ...o, completedRequirements: next } : o
      )
    );
    await updateOpportunityChecklist(opp.id, next);
    const idToken = await getIdToken();
    void syncRemindersApi(idToken, {
      action: 'sync_checklist',
      user: profileToSyncUser(profile),
      opportunityId: opp.id,
      completedRequirements: next,
    });
  };

  const handleSetEligibilityOverride = async (
    opp: Opportunity,
    ruleKey: string,
    choice: EligibilityOverrideValue | null
  ) => {
    const nextOverrides: Record<string, EligibilityOverrideValue> = {
      ...(opp.eligibilityOverrides || {}),
    };
    if (choice === null) {
      delete nextOverrides[ruleKey];
    } else {
      nextOverrides[ruleKey] = choice;
    }

    setOpportunities((prev) =>
      prev.map((o) =>
        o.id === opp.id ? { ...o, eligibilityOverrides: nextOverrides } : o
      )
    );

    if (isDemo && !user) return;
    await updateOpportunityEligibilityOverrides(opp.id, nextOverrides);
  };

  const handleSendTestReminder = async (
    opp: Opportunity
  ): Promise<{ ok: boolean; sentTo?: string; subject?: string; message?: string }> => {
    if (isDemo && !user) {
      return {
        ok: false,
        message: 'Sign in with your account first to send a real reminder email.',
      };
    }
    const idToken = await getIdToken();
    return sendTestReminderApi(idToken, {
      opportunityId: opp.id,
      user: profileToSyncUser(profile),
      opportunity: {
        id: opp.id,
        title: opp.title,
        benefits: opp.benefits,
        requirements: separateLegacyEligibilityAndDocs(opp).requirements,
        completedRequirements: opp.completedRequirements || [],
        applicationUrl: opp.applicationUrl,
        deadlineAt: opp.deadlineAt,
        status: opp.status,
      },
    });
  };

  const handleSaveProfile = async (updates: Partial<Omit<UserProfile, 'userId'>>) => {
    if (isDemo && !user) {
      setProfile((prev) => (prev ? { ...prev, ...updates } : null));
      return;
    }
    if (!user) return;
    await updateUserProfileDoc(user.uid, updates);
    const nextProfile = profile ? { ...profile, ...updates } : null;
    setProfile(nextProfile);
    if (nextProfile) {
      const idToken = await getIdToken();
      void syncRemindersApi(idToken, {
        action: 'sync_user',
        user: profileToSyncUser(nextProfile)!,
      });
    }
  };

  const navigateScreen = (next: Exclude<Screen, 'admin'>) => {
    if (typeof window !== 'undefined' && window.location.pathname === '/admin') {
      window.history.pushState({}, '', '/');
    }
    setScreen(next);
  };

  if (screen === 'admin') {
    if (adminDecision === 'loading') {
      return (
        <AdminAccessScreen
          mode="loading"
          isSignedIn={Boolean(user)}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onBackToTracker={() => navigateScreen('tracker')}
        />
      );
    }
    if (adminDecision === 'denied') {
      return (
        <AdminAccessScreen
          mode="denied"
          isSignedIn={Boolean(user)}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onBackToTracker={() => navigateScreen('tracker')}
          onRetry={user ? () => setAdminCheckNonce((n) => n + 1) : undefined}
        />
      );
    }
  }

  if (!authReady && !isDemo) {
    return (
      <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] flex items-center justify-center p-6">
        <p className="font-heading text-[18px] text-[var(--oya-muted)]">Loading Oya Apply...</p>
      </div>
    );
  }

  if (!user && !isDemo) {
    return (
      <WelcomeScreen
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onPasswordReset={handlePasswordReset}
        onEnterDemo={handleEnterDemo}
        authLoading={authLoading}
        authError={authError}
        onClearAuthError={() => setAuthError(null)}
        effectiveTheme={effectiveTheme}
        onToggleTheme={handleToggleTheme}
      />
    );
  }

  if (user && !isUserEmailReady(user)) {
    return (
      <VerifyEmailScreen
        email={user.email || ''}
        effectiveTheme={effectiveTheme}
        onToggleTheme={handleToggleTheme}
        onCheckVerified={handleCheckVerified}
        onResendVerification={handleResendVerification}
        onSignOut={handleSignOut}
      />
    );
  }

  if (screen !== 'admin' && profile && profile.onboarded !== true) {
    return (
      <OnboardingScreen
        profile={profile}
        onSaveProfile={handleSaveProfile}
        effectiveTheme={effectiveTheme}
        onToggleTheme={handleToggleTheme}
      />
    );
  }

  if (user && !profile) {
    return (
      <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] flex items-center justify-center p-6">
        <p className="font-heading text-[18px] text-[var(--oya-muted)]">Setting up your account...</p>
      </div>
    );
  }

  const selectedOpportunity =
    opportunities.find((o) => o.id === selectedOppId) || null;
  const openProfileFrom = (from: 'tracker' | 'confirm', field?: keyof UserProfile) => {
    if (typeof window !== 'undefined' && window.location.pathname === '/admin') {
      window.history.pushState({}, '', '/');
    }
    setProfileReturnScreen(from);
    setProfileFocusField(field);
    setScreen('profile');
  };

  const serverIsAdmin = Boolean(
    user &&
      isUserEmailReady(user) &&
      adminAccess.status === 'allowed' &&
      adminAccess.uid === user.uid
  );

  const openAdminDashboard = () => {
    if (!serverIsAdmin) {
      return;
    }
    if (typeof window !== 'undefined' && window.location.pathname !== '/admin') {
      window.history.pushState({}, '', '/admin');
    }
    setScreen('admin');
  };

  const handleSubmitFeedback = async (payload: FeedbackSubmitPayload) => {
    if (isDemo && !user) {
      return;
    }
    if (!user) {
      throw new Error('Sign in required to send feedback.');
    }
    await createFeedbackDoc({
      userId: user.uid,
      email: payload.email || user.email || '',
      type: payload.type,
      message: payload.message,
      screenshotDataUrl: payload.screenshotDataUrl,
      canContact: payload.canContact,
      page: payload.page,
      device: payload.device,
      appVersion: payload.appVersion,
    });
  };

  const currentFeedbackPage =
    screen === 'admin'
      ? '/admin'
      : screen === 'tracker'
        ? trackerTab === 'applied'
          ? '/applied'
          : '/tracker'
        : `/${screen}`;

  return (
    <AppShellExtrasContext.Provider
      value={{
        onOpenFeedback: () => setFeedbackOpen(true),
        onOpenAdmin: serverIsAdmin ? openAdminDashboard : undefined,
        isAdmin: serverIsAdmin,
      }}
    >
      {screen === 'admin' && adminDecision === 'allowed' && profile && (
        <AdminDashboardScreen
          profile={profile}
          opportunities={opportunities}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onNavigate={(nav) => {
            if (nav === 'profile') {
              openProfileFrom('tracker');
            } else {
              setTrackerTab(nav);
              navigateScreen('tracker');
            }
          }}
          onOpenAdd={() => navigateScreen('add')}
          getIdToken={getIdToken}
          onAccessDenied={(reason, message) => {
            setAdminAccess({
              status: 'denied',
              uid: user?.uid ?? null,
              reason,
              message,
            });
          }}
        />
      )}

      {screen === 'tracker' && (
        <TrackerScreen
          activeTab={trackerTab}
          onTabChange={setTrackerTab}
          opportunities={opportunities}
          loading={dataLoading}
          filter={filter}
          onFilterChange={setFilter}
          profile={profile}
          photoURL={user?.photoURL || null}
          isDemo={isDemo && !user}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onOpenAdd={() => navigateScreen('add')}
          onSelectOpportunity={(opp) => {
            setSelectedOppId(opp.id);
            navigateScreen('detail');
          }}
          onOpenProfile={() => openProfileFrom('tracker')}
          onUndoApplied={(opp) => handleToggleApplied(opp, false)}
          onOpenFeedback={() => setFeedbackOpen(true)}
        />
      )}

      {screen === 'add' && (
        <AddScreen
          draft={addDraft}
          onDraftChange={setAddDraft}
          userTimezone={profile?.timezone || 'Africa/Lagos'}
          getIdToken={getIdToken}
          onBack={() => navigateScreen('tracker')}
          onExtracted={handleExtracted}
          onLogClientFallback={async (inputType, model, rawResponse, error, extras) => {
            if (user) {
              await logExtractionClientFallback({
                userId: user.uid,
                inputType,
                model,
                rawResponse,
                rawInput: extras?.rawInput,
                durationMs: extras?.durationMs,
                error,
              });
            }
          }}
          profile={profile}
          opportunities={opportunities}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onNavigate={(nav) => {
            if (nav === 'profile') {
              openProfileFrom('tracker');
            } else {
              setTrackerTab(nav);
              navigateScreen('tracker');
            }
          }}
        />
      )}

      {screen === 'confirm' && confirmDraft && (
        <ConfirmScreen
          initialDraft={confirmDraft}
          profile={profile}
          opportunities={opportunities}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onNavigate={(nav) => {
            if (nav === 'profile') {
              openProfileFrom('confirm');
            } else {
              setConfirmDraft(null);
              setTrackerTab(nav);
              navigateScreen('tracker');
            }
          }}
          onOpenAdd={() => {
            setConfirmDraft(null);
            navigateScreen('add');
          }}
          onBack={() => {
            if (confirmDraft.mode === 'edit') {
              navigateScreen('detail');
            } else {
              navigateScreen('add');
            }
          }}
          onCancel={() => {
            setConfirmDraft(null);
            navigateScreen(confirmDraft.mode === 'edit' ? 'detail' : 'tracker');
          }}
          onOpenProfileField={(field) => openProfileFrom('confirm', field)}
          onSave={handleSaveConfirm}
        />
      )}

      {screen === 'detail' && selectedOpportunity && (
        <DetailScreen
          opportunity={selectedOpportunity}
          reminders={reminders}
          opportunities={opportunities}
          profile={profile}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onNavigate={(nav) => {
            if (nav === 'profile') {
              openProfileFrom('tracker');
            } else {
              setTrackerTab(nav);
              navigateScreen('tracker');
            }
          }}
          onOpenAdd={() => navigateScreen('add')}
          onBack={() => navigateScreen('tracker')}
          onEdit={(opp) => {
            const tz = profile?.timezone || 'Africa/Lagos';
            setConfirmDraft(opportunityToConfirmDraft(opp, tz));
            navigateScreen('confirm');
          }}
          onToggleApplied={handleToggleApplied}
          onDelete={handleDeleteOpportunity}
          onToggleRequirement={handleToggleRequirement}
          onSetEligibilityOverride={handleSetEligibilityOverride}
          onSendTestReminder={handleSendTestReminder}
        />
      )}

      {screen === 'detail' && !selectedOpportunity && (
        <TrackerScreen
          activeTab={trackerTab}
          onTabChange={setTrackerTab}
          opportunities={opportunities}
          loading={dataLoading}
          filter={filter}
          onFilterChange={setFilter}
          profile={profile}
          photoURL={user?.photoURL || null}
          isDemo={isDemo && !user}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onOpenAdd={() => navigateScreen('add')}
          onSelectOpportunity={(opp) => {
            setSelectedOppId(opp.id);
            navigateScreen('detail');
          }}
          onOpenProfile={() => openProfileFrom('tracker')}
          onUndoApplied={(opp) => handleToggleApplied(opp, false)}
          onOpenFeedback={() => setFeedbackOpen(true)}
        />
      )}

      {screen === 'profile' && profile && (
        <ProfileScreen
          profile={profile}
          opportunities={opportunities}
          isDemo={isDemo && !user}
          backLabel={profileReturnScreen === 'confirm' ? 'Back' : 'Tracker'}
          focusField={profileFocusField}
          themePreference={themePreference}
          effectiveTheme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onNavigate={(nav) => {
            if (nav === 'profile') {
              navigateScreen('profile');
            } else {
              if (profileReturnScreen === 'confirm') {
                setConfirmDraft(null);
              }
              setTrackerTab(nav);
              navigateScreen('tracker');
            }
          }}
          onOpenAdd={() => {
            if (profileReturnScreen === 'confirm') {
              setConfirmDraft(null);
            }
            navigateScreen('add');
          }}
          onOpenFeedback={() => setFeedbackOpen(true)}
          onOpenAdmin={serverIsAdmin ? openAdminDashboard : undefined}
          onChangeThemePreference={handleChangeThemePreference}
          onBack={() => navigateScreen(profileReturnScreen)}
          onSaveProfile={handleSaveProfile}
          onSignOut={handleSignOut}
          onDeleteAccount={handleDeleteAccount}
        />
      )}

      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        userId={user?.uid || profile?.userId || 'demo-student'}
        userEmail={profile?.email || user?.email || ''}
        currentPage={currentFeedbackPage}
        onSubmitFeedback={handleSubmitFeedback}
      />
    </AppShellExtrasContext.Provider>
  );
}
