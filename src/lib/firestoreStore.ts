import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { updateProfile, type User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AlertEventType,
  ModelEvaluationArchiveDoc,
  ModelHealthResponse,
  OfficialPredictionArchiveDoc,
  RiskLevel,
  SolarEventArchiveDoc,
  SolarObservationArchiveDoc,
  SolarTelemetryResponse,
  SystemStatusArchiveDoc,
} from '../types/solar';

function sanitizeId(raw: string, fallback = 'doc'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function ensureUserProfile(
  user: User,
  preferredTheme: 'dark' | 'light' = 'dark'
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const prefPath = `users/${user.uid}/preferences/default`;
  const prefRef = doc(db, 'users', user.uid, 'preferences', 'default');

  try {
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Solar Operator').slice(
      0,
      80
    );
    const email = (user.email || '').slice(0, 160);
    const photoURL = (user.photoURL || '').slice(0, 500);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        organization: 'Space Weather Operations',
        preferredTheme,
        accountStatus: 'active',
        emailNotificationsEnabled: false,
        alertThresholdPct: 35,
        notificationEmail: email,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        photoURL: photoURL || snap.data().photoURL || '',
      });
    }

    const prefSnap = await getDoc(prefRef);
    if (!prefSnap.exists()) {
      await setDoc(prefRef, {
        uid: user.uid,
        preferredTheme,
        emailNotificationsEnabled: false,
        alertThresholdPct: 35,
        notificationEmail: email,
        autoRefreshSec: 60,
        defaultClassFilter: 'M+',
        updatedAt: serverTimestamp(),
      });
    }

    const rosterRef = doc(db, 'operator_roster', user.uid);
    const rosterSnap = await getDoc(rosterRef);
    if (!rosterSnap.exists()) {
      await setDoc(rosterRef, {
        uid: user.uid,
        accountStatus: 'active',
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } else {
      await updateDoc(rosterRef, {
        lastLoginAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${path} (${prefPath})`);
  }
}

export async function updateUserProfileSettings(
  uid: string,
  updates: {
    displayName: string;
    photoURL?: string;
    organization: string;
    preferredTheme?: 'dark' | 'light';
    emailNotificationsEnabled: boolean;
    alertThresholdPct: number;
    notificationEmail: string;
  },
  authUser?: User | null
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const cleanName = updates.displayName.trim().slice(0, 80) || 'Solar Operator';
  const cleanPhoto = (updates.photoURL ?? '').trim().slice(0, 500);
  const cleanEmail = updates.notificationEmail.trim().slice(0, 160);
  const cleanThreshold = Math.min(100, Math.max(1, Math.round(updates.alertThresholdPct)));
  const cleanTheme = updates.preferredTheme === 'light' ? 'light' : 'dark';

  try {
    await updateDoc(ref, {
      displayName: cleanName,
      photoURL: cleanPhoto,
      organization: updates.organization.trim().slice(0, 120),
      preferredTheme: cleanTheme,
      emailNotificationsEnabled: Boolean(updates.emailNotificationsEnabled),
      alertThresholdPct: cleanThreshold,
      notificationEmail: cleanEmail,
      updatedAt: serverTimestamp(),
    });

    const prefRef = doc(db, 'users', uid, 'preferences', 'default');
    const prefSnap = await getDoc(prefRef);
    if (prefSnap.exists()) {
      await updateDoc(prefRef, {
        preferredTheme: cleanTheme,
        emailNotificationsEnabled: Boolean(updates.emailNotificationsEnabled),
        alertThresholdPct: cleanThreshold,
        notificationEmail: cleanEmail,
        updatedAt: serverTimestamp(),
      });
    }

    if (authUser && (authUser.displayName !== cleanName || (cleanPhoto && authUser.photoURL !== cleanPhoto))) {
      await updateProfile(authUser, {
        displayName: cleanName,
        photoURL: cleanPhoto || authUser.photoURL || undefined,
      }).catch(() => undefined);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveUserPreferences(
  uid: string,
  updates: {
    preferredTheme: 'dark' | 'light';
    autoRefreshSec: number;
    defaultClassFilter: 'ALL' | 'C+' | 'M+' | 'X';
  }
): Promise<void> {
  const path = `users/${uid}/preferences/default`;
  const ref = doc(db, 'users', uid, 'preferences', 'default');
  const cleanRefresh = Math.min(3600, Math.max(0, Math.round(updates.autoRefreshSec)));
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        preferredTheme: updates.preferredTheme,
        autoRefreshSec: cleanRefresh,
        defaultClassFilter: updates.defaultClassFilter,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        preferredTheme: updates.preferredTheme,
        emailNotificationsEnabled: false,
        alertThresholdPct: 35,
        notificationEmail: '',
        autoRefreshSec: cleanRefresh,
        defaultClassFilter: updates.defaultClassFilter,
        updatedAt: serverTimestamp(),
      });
    }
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
    dedupeKey?: string;
    eventType?: AlertEventType;
    sourceTimestamp?: string;
    riskLevel: RiskLevel;
    probabilityPct: number;
    channel: 'email' | 'dashboard';
    message: string;
  }
): Promise<string | null> {
  const cleanAlertId = sanitizeId(input.alertId, 'manual');
  const cleanDedupeKey = input.dedupeKey ? sanitizeId(input.dedupeKey, '') : '';
  const path = cleanDedupeKey
    ? `users/${uid}/notifications/${cleanDedupeKey}`
    : `users/${uid}/notifications`;

  const payload: Record<string, unknown> = {
    uid,
    alertId: cleanAlertId,
    alertName: input.alertName.trim().slice(0, 80) || 'Threshold Alert',
    riskLevel: input.riskLevel,
    probabilityPct: Math.min(100, Math.max(0, Number(input.probabilityPct.toFixed(2)))),
    channel: input.channel,
    message: input.message.trim().slice(0, 300),
    acknowledged: false,
    createdAt: serverTimestamp(),
  };
  if (cleanDedupeKey) payload.dedupeKey = cleanDedupeKey;
  if (input.eventType) payload.eventType = input.eventType;
  if (input.sourceTimestamp) payload.sourceTimestamp = input.sourceTimestamp.slice(0, 64);

  try {
    if (cleanDedupeKey) {
      const targetRef = doc(db, 'users', uid, 'notifications', cleanDedupeKey);
      const existing = await getDoc(targetRef);
      if (existing.exists()) {
        // Duplicate prevention: do not send repeated notifications for the same prediction/event window
        return null;
      }
      await setDoc(targetRef, payload);
      return cleanDedupeKey;
    }

    const docRef = await addDoc(collection(db, 'users', uid, 'notifications'), payload);
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markAllNotificationsRead(
  uid: string,
  notificationIds: string[]
): Promise<void> {
  if (notificationIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of notificationIds.slice(0, 100)) {
      batch.update(doc(db, 'users', uid, 'notifications', id), { acknowledged: true });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications`);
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
    persistenceBaselinePct?: number;
    riskLevel: RiskLevel;
    modelVersion?: string;
    brierScore: number;
    tss: number;
    currentFluxWm2: number;
    predictionTimestamp?: string;
  }
): Promise<string> {
  const path = `users/${uid}/saved_predictions`;
  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'saved_predictions'), {
      uid,
      title: input.title.trim().slice(0, 120) || 'Solar Intelligence Snapshot',
      predictedProbabilityPct: Math.min(
        100,
        Math.max(0, Number(input.predictedProbabilityPct.toFixed(2)))
      ),
      persistenceBaselinePct:
        input.persistenceBaselinePct !== undefined
          ? Math.min(100, Math.max(0, Number(input.persistenceBaselinePct.toFixed(2))))
          : 0,
      riskLevel: input.riskLevel,
      modelVersion: (input.modelVersion || 'solar-sentinel-gbdt-v2.0').slice(0, 64),
      brierScore: Math.min(1, Math.max(0, Number(input.brierScore.toFixed(4)))),
      tss: Math.min(1, Math.max(-1, Number(input.tss.toFixed(4)))),
      currentFluxWm2: Math.max(0, input.currentFluxWm2),
      predictionTimestamp: (input.predictionTimestamp || new Date().toISOString()).slice(0, 64),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteSavedSnapshot(
  uid: string,
  reportId: string,
  collectionSource: 'saved_predictions' | 'reports' = 'saved_predictions'
): Promise<void> {
  const path = `users/${uid}/${collectionSource}/${reportId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, collectionSource, reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveSolarEventBookmark(
  uid: string,
  event: {
    id: string;
    flareClass: string;
    beginTime: string;
    peakTime?: string | null;
    peakFluxWm2: number;
    source: string;
    activeRegion?: number | null;
  }
): Promise<string> {
  const docId = sanitizeId(event.id, `evt_${Date.now()}`);
  const path = `users/${uid}/saved_events/${docId}`;
  try {
    const targetRef = doc(db, 'users', uid, 'saved_events', docId);
    const snap = await getDoc(targetRef);
    if (snap.exists()) return docId;

    const payload: Record<string, unknown> = {
      uid,
      eventId: event.id.slice(0, 128),
      flareClass: event.flareClass.slice(0, 16),
      beginTime: event.beginTime.slice(0, 64),
      peakFluxWm2: Math.max(0, event.peakFluxWm2),
      source: event.source.slice(0, 64),
      createdAt: serverTimestamp(),
    };
    if (event.peakTime) payload.peakTime = event.peakTime.slice(0, 64);
    if (typeof event.activeRegion === 'number' && Number.isFinite(event.activeRegion)) {
      payload.activeRegion = event.activeRegion;
    }

    await setDoc(targetRef, payload);
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteSavedSolarEvent(uid: string, docId: string): Promise<void> {
  const path = `users/${uid}/saved_events/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'saved_events', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Authorized Admin Sync: idempotently archives current NOAA GOES observation, recent M/X flares,
 * live GBDT prediction, model evaluation, and system status using deterministic document IDs.
 */
export async function syncOfficialArchivesToFirestore(
  adminUid: string,
  telemetry: SolarTelemetryResponse,
  modelHealth: ModelHealthResponse | null
): Promise<{
  observationId: string;
  predictionId: string;
  eventsArchived: number;
}> {
  const obsKey = sanitizeId(
    `${telemetry.currentFlux.timeTag.slice(0, 16)}_G${telemetry.currentFlux.satellite}`,
    'obs_latest'
  );
  const predKey = sanitizeId(
    `${telemetry.fetchedAt.slice(0, 13)}_${telemetry.prediction.modelVersion ?? 'gbdt'}`,
    'pred_latest'
  );
  const evalKey = sanitizeId(
    `${telemetry.evaluation.modelVersion ?? 'solar-sentinel-gbdt-v2_0'}_${telemetry.evaluation.splitTimestamp.slice(0, 10)}`,
    'eval_latest'
  );

  try {
    const obsRef = doc(db, 'solar_observations', obsKey);
    const obsSnap = await getDoc(obsRef);
    if (!obsSnap.exists()) {
      await setDoc(obsRef, {
        observationTimestamp: telemetry.currentFlux.timeTag.slice(0, 64),
        satellite: `GOES-${telemetry.currentFlux.satellite}`.slice(0, 32),
        shortChannelFluxWm2: Math.max(0, telemetry.currentFlux.shortFluxWm2),
        longChannelFluxWm2: Math.max(0, telemetry.currentFlux.longFluxWm2),
        flareClass: telemetry.currentFlux.flareClass.slice(0, 16),
        dataSource: 'NOAA SWPC GOES Primary'.slice(0, 80),
        dataQualityStatus: telemetry.prediction.dataQualityStatus ?? (telemetry.isStale ? 'stale' : 'valid'),
        recordedByUid: adminUid,
        ingestedAt: serverTimestamp(),
      });
    }

    const predRef = doc(db, 'predictions', predKey);
    const predSnap = await getDoc(predRef);
    if (!predSnap.exists()) {
      const predPayload: Record<string, unknown> = {
        predictionTimestamp: telemetry.fetchedAt.slice(0, 64),
        forecastHorizonHours: telemetry.prediction.horizonHours,
        probabilityMPlus24h: Number(telemetry.prediction.predictedProbability24h.toFixed(4)),
        persistenceBaseline24h: Number(telemetry.prediction.persistenceBaseline24h.toFixed(4)),
        riskCategory: telemetry.prediction.riskLevel,
        modelVersion: (telemetry.prediction.modelVersion ?? 'solar-sentinel-gbdt-v2.0').slice(0, 64),
        latestInputObservationTimestamp: (
          telemetry.prediction.latestInputObservationTimestamp ?? telemetry.currentFlux.timeTag
        ).slice(0, 64),
        dataFreshnessStatus: telemetry.prediction.dataQualityStatus ?? 'valid',
        recordedByUid: adminUid,
        modelGeneratedAt: serverTimestamp(),
      };
      if (telemetry.prediction.logRegProbability24h !== undefined) {
        predPayload.logRegProbability24h = Number(
          telemetry.prediction.logRegProbability24h.toFixed(4)
        );
      }
      await setDoc(predRef, predPayload);
    }

    const evalRef = doc(db, 'model_evaluations', evalKey);
    const evalSnap = await getDoc(evalRef);
    if (!evalSnap.exists()) {
      const evalPayload: Record<string, unknown> = {
        modelVersion: (telemetry.evaluation.modelVersion ?? 'solar-sentinel-gbdt-v2.0').slice(0, 64),
        brierScore: telemetry.evaluation.aiMetrics.brierScore,
        brierSkillScore: telemetry.evaluation.aiMetrics.brierSkillScore ?? 0,
        tss: telemetry.evaluation.aiMetrics.tss,
        rocAuc: telemetry.evaluation.aiMetrics.rocAuc,
        prAuc: telemetry.evaluation.aiMetrics.prAuc ?? 0,
        testSamples: telemetry.evaluation.testSamples,
        persistenceBrierScore: telemetry.evaluation.persistenceMetrics.brierScore,
        persistenceTss: telemetry.evaluation.persistenceMetrics.tss,
        testPeriodStart: (
          telemetry.evaluation.splits?.testPeriod[0] ?? telemetry.evaluation.splitTimestamp
        ).slice(0, 64),
        testPeriodEnd: (
          telemetry.evaluation.splits?.testPeriod[1] ?? telemetry.fetchedAt
        ).slice(0, 64),
        calibrationSummary: `${telemetry.evaluation.calibrationBins.length} probability bins evaluated on ${telemetry.evaluation.testSamples} untouched holdout windows.`.slice(0, 300),
        recordedByUid: adminUid,
        evaluatedAt: serverTimestamp(),
      };
      if (telemetry.evaluation.logRegMetrics) {
        evalPayload.logRegBrierScore = telemetry.evaluation.logRegMetrics.brierScore;
        evalPayload.logRegTss = telemetry.evaluation.logRegMetrics.tss;
      }
      if (telemetry.evaluation.aiMetrics.ece !== undefined) {
        evalPayload.calibrationError = telemetry.evaluation.aiMetrics.ece;
      }
      await setDoc(evalRef, evalPayload);
    }

    let eventsArchived = 0;
    const majorEvents = telemetry.recentFlares
      .filter((f) => f.classLetter === 'M' || f.classLetter === 'X')
      .slice(0, 5);
    for (const ev of majorEvents) {
      const evKey = sanitizeId(ev.id, `flr_${ev.beginTime.slice(0, 16)}`);
      const evRef = doc(db, 'solar_events', evKey);
      const evSnap = await getDoc(evRef);
      if (!evSnap.exists()) {
        const evPayload: Record<string, unknown> = {
          eventId: ev.id.slice(0, 128),
          beginTime: ev.beginTime.slice(0, 64),
          peakTime: ev.maxTime.slice(0, 64),
          endTime: ev.endTime.slice(0, 64),
          flareClass: ev.flareClass.slice(0, 16),
          peakFluxWm2: Math.max(0, ev.peakFluxWm2),
          sourceAttribution: ev.source.slice(0, 80),
          recordedByUid: adminUid,
          ingestedAt: serverTimestamp(),
        };
        if (ev.location) evPayload.sourceLocation = ev.location.slice(0, 64);
        await setDoc(evRef, evPayload);
        eventsArchived++;
      }
    }

    const statusRef = doc(db, 'system_status', 'primary');
    await setDoc(statusRef, {
      serviceName: 'solar-sentinel-core',
      noaaStatus: telemetry.sources.noaaFlux.status,
      nasaStatus: telemetry.sources.nasaDonki.status,
      mlModelStatus: modelHealth?.status ?? 'ready',
      modelVersion: (telemetry.prediction.modelVersion ?? 'solar-sentinel-gbdt-v2.0').slice(0, 64),
      ingestionRecordCount: telemetry.sources.noaaFlux.recordCount,
      note: `Synced observation ${obsKey} & forecast ${predKey}`.slice(0, 300),
      updatedByUid: adminUid,
      lastCheckedAt: serverTimestamp(),
    });

    return { observationId: obsKey, predictionId: predKey, eventsArchived };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'official_archives_sync');
  }
}

export async function fetchOfficialArchivesForAdmin(): Promise<{
  observations: SolarObservationArchiveDoc[];
  events: SolarEventArchiveDoc[];
  predictions: OfficialPredictionArchiveDoc[];
  evaluations: ModelEvaluationArchiveDoc[];
  systemStatuses: SystemStatusArchiveDoc[];
}> {
  try {
    const [obsSnap, evtSnap, predSnap, evalSnap, sysSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'solar_observations'),
          where('dataQualityStatus', 'in', ['valid', 'stale', 'degraded']),
          orderBy('ingestedAt', 'desc'),
          limit(10)
        )
      ),
      getDocs(
        query(
          collection(db, 'solar_events'),
          where('peakFluxWm2', '>=', 0),
          orderBy('peakTime', 'desc'),
          limit(10)
        )
      ),
      getDocs(
        query(
          collection(db, 'predictions'),
          where('probabilityMPlus24h', '>=', 0),
          orderBy('modelGeneratedAt', 'desc'),
          limit(10)
        )
      ),
      getDocs(
        query(
          collection(db, 'model_evaluations'),
          where('brierScore', '>=', 0),
          limit(5)
        )
      ),
      getDocs(
        query(
          collection(db, 'system_status'),
          where('ingestionRecordCount', '>=', 0),
          limit(5)
        )
      ),
    ]);

    return {
      observations: obsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SolarObservationArchiveDoc, 'id'>),
      })),
      events: evtSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SolarEventArchiveDoc, 'id'>),
      })),
      predictions: predSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<OfficialPredictionArchiveDoc, 'id'>),
      })),
      evaluations: evalSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ModelEvaluationArchiveDoc, 'id'>),
      })),
      systemStatuses: sysSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SystemStatusArchiveDoc, 'id'>),
      })),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'system_status / official_archives');
  }
}

export async function fetchOperatorCountForAdmin(): Promise<number> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'operator_roster'),
        where('accountStatus', 'in', ['active', 'suspended']),
        limit(500)
      )
    );
    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'operator_roster');
  }
}

export async function wipeAllUserFirestoreData(uid: string): Promise<void> {
  const subcollections = [
    'preferences',
    'saved_predictions',
    'reports',
    'saved_events',
    'alerts',
    'notifications',
  ];
  try {
    for (const sub of subcollections) {
      const snap = await getDocs(
        query(collection(db, 'users', uid, sub), where('uid', '==', uid), limit(100))
      );
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'operator_roster', uid)).catch(() => undefined);
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}
