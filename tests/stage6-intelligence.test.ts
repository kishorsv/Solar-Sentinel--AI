import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyFirebaseAdminBearerToken } from '../server/utils/firebaseAuthVerify.ts';
import { askSolarCopilot } from '../server/services/geminiCopilotService.ts';
import { getSpaceWeatherEnvironment } from '../server/services/spaceWeatherService.ts';
import { evaluateUserAlertsServerSide } from '../server/services/alertEngineService.ts';

test('verifyFirebaseAdminBearerToken rejects missing or malformed tokens with 401', async () => {
  await assert.rejects(
    () => verifyFirebaseAdminBearerToken(undefined),
    (err: Error & { statusCode?: number }) => err.statusCode === 401
  );

  await assert.rejects(
    () => verifyFirebaseAdminBearerToken('Bearer invalid-token'),
    (err: Error & { statusCode?: number }) => err.statusCode === 401
  );

  await assert.rejects(
    () => verifyFirebaseAdminBearerToken('Bearer aaa.bbb.ccc'),
    (err: Error & { statusCode?: number }) => err.statusCode === 401
  );
});

test('askSolarCopilot fails cleanly when GEMINI_API_KEY is missing or placeholder', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = '';
    await assert.rejects(
      () => askSolarCopilot({ message: 'Explain current X-ray flux' }),
      /GEMINI_API_KEY is not configured/
    );

    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    await assert.rejects(
      () => askSolarCopilot({ message: 'Explain current X-ray flux' }),
      /GEMINI_API_KEY is not configured/
    );
  } finally {
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
  }
});

test('getSpaceWeatherEnvironment returns 4 regimes, 5 infrastructure sectors, and non-collision disclaimer', async () => {
  const env = await getSpaceWeatherEnvironment(false);
  assert.ok(env.fetchedAt);
  assert.equal(env.physicalRegimes.length, 4);
  assert.equal(env.sectorImpacts.length, 5);
  assert.match(env.satelliteContext.disclaimer, /do NOT predict individual satellite orbits, conjunctions, or physical collisions/i);
  assert.ok(env.satelliteContext.items.length >= 3);
  for (const sector of env.sectorImpacts) {
    assert.ok(sector.sourceAttribution);
    assert.ok(sector.limitationNote);
    assert.ok(sector.confidence);
  }
});

test('evaluateUserAlertsServerSide produces forecast alerts and deterministic dedupe keys', async () => {
  const res = await evaluateUserAlertsServerSide({
    rules: [
      {
        id: 'rule_low_thresh',
        name: 'Always Trigger Test',
        probabilityThreshold: 1,
        minFlareClass: 'C5',
        emailNotify: true,
        active: true,
      },
    ],
    emailNotificationsEnabled: false,
    includeManualFallback: true,
  });

  assert.ok(res.evaluatedAt);
  const forecastCandidates = res.candidates.filter((c) => c.eventType === 'forecast');
  assert.equal(forecastCandidates.length, 1);
  assert.ok(forecastCandidates[0].dedupeKey.startsWith('forecast_rule_low_thresh_'));
  assert.equal(forecastCandidates[0].channel, 'dashboard');

  const noMatchRes = await evaluateUserAlertsServerSide({
    rules: [
      {
        id: 'rule_high_thresh',
        name: 'Unmatched Rule',
        probabilityThreshold: 99,
        minFlareClass: 'X1',
        emailNotify: false,
        active: true,
      },
    ],
    emailNotificationsEnabled: false,
    includeManualFallback: true,
  });

  assert.ok(noMatchRes.candidates.length >= 1);
  const manualOrObserved = noMatchRes.candidates.every(
    (c) => c.eventType === 'manual_check' || c.eventType === 'observed_event'
  );
  assert.equal(manualOrObserved, true);
});
