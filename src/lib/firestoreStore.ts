import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { RiskLevel } from '../types/solar';

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const displayName = (user.displayName || user.email?.split('@')[0] || 'Solar Operator').slice(
        0,
        80
      );
      const email = (user.email || '').slice(0, 160);
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        organization: 'Space Weather Operations',
        emailNotificationsEnabled: false,
        alertThresholdPct: 35,
        notificationEmail: email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfileSettings(
  uid: string,
  updates: {
    displayName: string;
    organization: string;
    emailNotificationsEnabled: boolean;
    alertThresholdPct: number;
    notificationEmail: string;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      displayName: updates.displayName.trim().slice(0, 80) || 'Solar Operator',
      organization: updates.organization.trim().slice(0, 120),
      emailNotificationsEnabled: Boolean(updates.emailNotificationsEnabled),
      alertThresholdPct: Math.min(100, Math.max(1, Math.round(updates.alertThresholdPct))),
      notificationEmail: updates.notificationEmail.trim().slice(0, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createUserAlertRule(
  uid: string,
  input: {
    name: string;
    probabilityThreshold: number;
    minFlareClass: 'C5' | 'M1' | 'M5' | 'X1';
    emailNotify: boolean;
  }
): Promise<string> {
  const path = `users/${uid}/alerts`;
  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'alerts'), {
      uid,
      name: input.name.trim().slice(0, 80) || 'M-Class Threshold Alert',
      probabilityThreshold: Math.min(99, Math.max(1, Math.round(input.probabilityThreshold))),
      minFlareClass: input.minFlareClass,
      emailNotify: Boolean(input.emailNotify),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleUserAlertRule(
  uid: string,
  alertId: string,
  active: boolean
): Promise<void> {
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alerts', alertId), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserAlertRule(uid: string, alertId: string): Promise<void> {
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alerts', alertId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function recordAlertNotification(
  uid: string,
  input: {
    alertId: string;
    alertName: string;
    riskLevel: RiskLevel;
    probabilityPct: number;
    channel: 'email' | 'dashboard';
    message: string;
  }
): Promise<string> {
  const path = `users/${uid}/notifications`;
  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'notifications'), {
      uid,
      alertId: input.alertId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'manual',
      alertName: input.alertName.trim().slice(0, 80) || 'Threshold Alert',
      riskLevel: input.riskLevel,
      probabilityPct: Math.min(100, Math.max(0, Number(input.probabilityPct.toFixed(2)))),
      channel: input.channel,
      message: input.message.trim().slice(0, 300),
      acknowledged: false,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function acknowledgeUserNotification(
  uid: string,
  notificationId: string
): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
      acknowledged: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserNotification(
  uid: string,
  notificationId: string
): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notifications', notificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function savePredictionSnapshot(
  uid: string,
  input: {
    title: string;
    predictedProbabilityPct: number;
    riskLevel: RiskLevel;
    brierScore: number;
    tss: number;
    currentFluxWm2: number;
  }
): Promise<string> {
  const path = `users/${uid}/reports`;
  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'reports'), {
      uid,
      title: input.title.trim().slice(0, 120) || 'Solar Intelligence Snapshot',
      predictedProbabilityPct: Math.min(
        100,
        Math.max(0, Number(input.predictedProbabilityPct.toFixed(2)))
      ),
      riskLevel: input.riskLevel,
      brierScore: Math.min(1, Math.max(0, Number(input.brierScore.toFixed(4)))),
      tss: Math.min(1, Math.max(-1, Number(input.tss.toFixed(4)))),
      currentFluxWm2: Math.max(0, input.currentFluxWm2),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteSavedSnapshot(uid: string, reportId: string): Promise<void> {
  const path = `users/${uid}/reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'reports', reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
