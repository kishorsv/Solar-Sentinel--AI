import React, { createContext, useContext, useEffect, useState } from 'react';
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
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { ensureUserProfile, wipeAllUserFirestoreData } from '../lib/firestoreStore';
import type {
  NotificationDoc,
  SavedEventDoc,
  SavedReportDoc,
  UserAlertDoc,
  UserPreferenceDoc,
  UserProfileDoc,
} from '../types/solar';

const BOOTSTRAP_ADMIN_EMAIL = 'kishukishorsv123@gmail.com';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  authNotice: string | null;
  isAdmin: boolean;
  profile: UserProfileDoc | null;
  preferences: UserPreferenceDoc | null;
  alerts: UserAlertDoc[];
  notifications: NotificationDoc[];
  savedReports: SavedReportDoc[];
  savedEvents: SavedEventDoc[];
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshUserSession: () => Promise<void>;
  signOutUser: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  clearAuthError: () => void;
  clearAuthNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: string }).code)
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Use Google Sign-In or enable Email/Password in Firebase Console.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or resetting your password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many authentication attempts. Please wait a minute and retry.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign back in recently before deleting your account.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups for this preview window and retry.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet listed under Firebase Console → Authentication → Settings → Authorized domains.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [sessionTick, setSessionTick] = useState(0);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [preferences, setPreferences] = useState<UserPreferenceDoc | null>(null);
  const [alerts, setAlerts] = useState<UserAlertDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [savedReports, setSavedReports] = useState<SavedReportDoc[]>([]);
  const [savedEvents, setSavedEvents] = useState<SavedEventDoc[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser && nextUser.emailVerified) {
        try {
          await ensureUserProfile(nextUser);
          let hasAdminDoc = false;
          try {
            const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
            hasAdminDoc = adminSnap.exists();
          } catch {
            hasAdminDoc = false;
          }
          setIsAdmin(hasAdminDoc || nextUser.email === BOOTSTRAP_ADMIN_EMAIL);
        } catch (err) {
          console.error('Failed to sync user profile:', err);
        }
      } else {
        setIsAdmin(false);
        setProfile(null);
        setPreferences(null);
        setAlerts([]);
        setNotifications([]);
        setSavedReports([]);
        setSavedEvents([]);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    const uid = user.uid;
    const getSortMs = (ts: unknown): number => {
      if (
        ts &&
        typeof ts === 'object' &&
        'toMillis' in ts &&
        typeof (ts as { toMillis: () => number }).toMillis === 'function'
      ) {
        return (ts as { toMillis: () => number }).toMillis();
      }
      return Date.now();
    };

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfileDoc);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const unsubPrefs = onSnapshot(
      doc(db, 'users', uid, 'preferences', 'default'),
      (snap) => {
        if (snap.exists()) {
          setPreferences(snap.data() as UserPreferenceDoc);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/preferences/default`)
    );

    const alertsQuery = query(
      collection(db, 'users', uid, 'alerts'),
      where('uid', '==', uid),
      limit(30)
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<UserAlertDoc, 'id'>) }))
          .sort((a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt));
        setAlerts(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/alerts`)
    );

    const notifQuery = query(
      collection(db, 'users', uid, 'notifications'),
      where('uid', '==', uid),
      limit(40)
    );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationDoc, 'id'>) }))
          .sort((a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt));
        setNotifications(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/notifications`)
    );

    let savedPredDocs: SavedReportDoc[] = [];
    let legacyReportDocs: SavedReportDoc[] = [];
    const syncCombinedReports = () => {
      setSavedReports(
        [...savedPredDocs, ...legacyReportDocs].sort(
          (a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt)
        )
      );
    };

    const unsubSavedPreds = onSnapshot(
      query(collection(db, 'users', uid, 'saved_predictions'), where('uid', '==', uid), limit(30)),
      (snap) => {
        savedPredDocs = snap.docs.map((d) => ({
          id: d.id,
          collectionSource: 'saved_predictions' as const,
          ...(d.data() as Omit<SavedReportDoc, 'id'>),
        }));
        syncCombinedReports();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/saved_predictions`)
    );

    const unsubLegacyReports = onSnapshot(
      query(collection(db, 'users', uid, 'reports'), where('uid', '==', uid), limit(20)),
      (snap) => {
        legacyReportDocs = snap.docs.map((d) => ({
          id: d.id,
          collectionSource: 'reports' as const,
          ...(d.data() as Omit<SavedReportDoc, 'id'>),
        }));
        syncCombinedReports();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/reports`)
    );

    const unsubSavedEvents = onSnapshot(
      query(collection(db, 'users', uid, 'saved_events'), where('uid', '==', uid), limit(40)),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SavedEventDoc, 'id'>) }))
          .sort((a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt));
        setSavedEvents(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/saved_events`)
    );

    return () => {
      unsubProfile();
      unsubPrefs();
      unsubAlerts();
      unsubNotifs();
      unsubSavedPreds();
      unsubLegacyReports();
      unsubSavedEvents();
    };
  }, [authReady, user, sessionTick]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      if (result.user && result.user.emailVerified) {
        await ensureUserProfile(result.user);
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user && !cred.user.emailVerified) {
        setAuthNotice(
          'Your email is not yet verified. Check your inbox or click "Resend Verification Email" to unlock Firestore sync.'
        );
      } else if (cred.user) {
        await ensureUserProfile(cred.user);
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
      }
      await sendEmailVerification(cred.user);
      setAuthNotice(
        `Account created! A verification email was sent to ${email.trim()}. Verify your address and click "Refresh Verification Status" to activate Firestore access.`
      );
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const sendPasswordReset = async (email: string) => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setAuthNotice(`Password reset link sent to ${email.trim()}.`);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice(`Verification email resent to ${auth.currentUser.email}.`);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const refreshUserSession = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await auth.currentUser.reload();
      const reloaded = auth.currentUser;
      if (reloaded.emailVerified) {
        await reloaded.getIdToken(true);
        await ensureUserProfile(reloaded);
        let hasAdminDoc = false;
        try {
          const adminSnap = await getDoc(doc(db, 'admins', reloaded.uid));
          hasAdminDoc = adminSnap.exists();
        } catch {
          hasAdminDoc = false;
        }
        setIsAdmin(hasAdminDoc || reloaded.email === BOOTSTRAP_ADMIN_EMAIL);
        setUser(reloaded);
        setSessionTick((t) => t + 1);
        setAuthNotice('Email verified! Full Firestore synchronization is now active.');
      } else {
        setUser(reloaded);
        setSessionTick((t) => t + 1);
        setAuthNotice('Email is still unverified. Please confirm the link in your inbox.');
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    setAuthNotice(null);
    await signOut(auth);
  };

  const deleteAccount = async () => {
    const current = auth.currentUser;
    if (!current) return;
    setAuthError(null);
    try {
      if (current.emailVerified) {
        await wipeAllUserFirestoreData(current.uid);
      }
      await deleteUser(current);
      setAuthNotice('Your Solar Sentinel account and private Firestore records were deleted.');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authError,
        authNotice,
        isAdmin,
        profile,
        preferences,
        alerts,
        notifications,
        savedReports,
        savedEvents,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        refreshUserSession,
        signOutUser,
        deleteAccount,
        clearAuthError: () => setAuthError(null),
        clearAuthNotice: () => setAuthNotice(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
