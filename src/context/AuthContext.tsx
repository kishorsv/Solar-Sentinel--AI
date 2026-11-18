import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { ensureUserProfile } from '../lib/firestoreStore';
import type {
  NotificationDoc,
  SavedReportDoc,
  UserAlertDoc,
  UserProfileDoc,
} from '../types/solar';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  profile: UserProfileDoc | null;
  alerts: UserAlertDoc[];
  notifications: NotificationDoc[];
  savedReports: SavedReportDoc[];
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [alerts, setAlerts] = useState<UserAlertDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [savedReports, setSavedReports] = useState<SavedReportDoc[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.emailVerified) {
        try {
          await ensureUserProfile(nextUser);
        } catch (err) {
          console.error('Failed to sync user profile:', err);
        }
      } else {
        setProfile(null);
        setAlerts([]);
        setNotifications([]);
        setSavedReports([]);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    const uid = user.uid;
    const profilePath = `users/${uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfileDoc);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, profilePath)
    );

    const getSortMs = (ts: unknown): number => {
      if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      return Date.now();
    };

    const alertsPath = `users/${uid}/alerts`;
    const alertsQuery = query(
      collection(db, 'users', uid, 'alerts'),
      where('uid', '==', uid)
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserAlertDoc, 'id'>),
          }))
          .sort((a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt));
        setAlerts(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, alertsPath)
    );

    const notifPath = `users/${uid}/notifications`;
    const notifQuery = query(
      collection(db, 'users', uid, 'notifications'),
      where('uid', '==', uid)
    );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationDoc, 'id'>),
          }))
          .sort((a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt));
        setNotifications(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, notifPath)
    );

    const reportsPath = `users/${uid}/reports`;
    const reportsQuery = query(
      collection(db, 'users', uid, 'reports'),
      where('uid', '==', uid)
    );
    const unsubReports = onSnapshot(
      reportsQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SavedReportDoc, 'id'>),
          }))
          .sort((a, b) => getSortMs(b.createdAt) - getSortMs(a.createdAt));
        setSavedReports(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, reportsPath)
    );

    return () => {
      unsubProfile();
      unsubAlerts();
      unsubNotifs();
      unsubReports();
    };
  }, [authReady, user]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      if (result.user) {
        await ensureUserProfile(result.user);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(msg);
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authError,
        profile,
        alerts,
        notifications,
        savedReports,
        signInWithGoogle,
        signOutUser,
        clearAuthError: () => setAuthError(null),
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
