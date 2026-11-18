import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureIsoUtc,
  fluxToFlareClass,
  isObservationStale,
  isValidFluxMeasurement,
  isValidIsoDateParam,
  parseFlareClass,
  validateNoaaXrayRow,
} from './dataValidation.ts';

test('validateNoaaXrayRow rejects missing, zero, negative, and malformed records without converting to 0', () => {
  const valid = validateNoaaXrayRow({
    time_tag: '2026-11-18T12:00:00Z',
    satellite: 18,
    flux: 1.45e-6,
    energy: '0.1-0.8nm',
  });
  assert.ok(valid);
  assert.equal(valid.fluxWm2, 1.45e-6);
  assert.equal(valid.satellite, 18);
  assert.equal(valid.energy, '0.1-0.8nm');

  // Missing flux or zero flux must be rejected, never converted to 0
  assert.equal(
    validateNoaaXrayRow({
      time_tag: '2026-11-18T12:00:00Z',
      satellite: 18,
      flux: null,
      energy: '0.1-0.8nm',
    }),
    null
  );
  assert.equal(
    validateNoaaXrayRow({
      time_tag: '2026-11-18T12:00:00Z',
      satellite: 18,
      flux: 0,
      energy: '0.1-0.8nm',
    }),
    null
  );
  assert.equal(
    validateNoaaXrayRow({
      time_tag: 'not-a-timestamp',
      satellite: 18,
      flux: 1e-6,
      energy: '0.1-0.8nm',
    }),
    null
  );
});

test('isValidFluxMeasurement and fluxToFlareClass preserve scientific missing state', () => {
  assert.equal(isValidFluxMeasurement(null), false);
  assert.equal(isValidFluxMeasurement(0), false);
  assert.equal(isValidFluxMeasurement(2.5e-5), true);
  assert.equal(fluxToFlareClass(null), 'Unknown');
  assert.equal(fluxToFlareClass(2.5e-5), 'M2.5');
  assert.equal(fluxToFlareClass(1.2e-4), 'X1.2');
});

test('parseFlareClass extracts flare class letter, magnitude, and null-safe peak flux', () => {
  const m = parseFlareClass('M3.4', null);
  assert.equal(m.flareClass, 'M3.4');
  assert.equal(m.letter, 'M');
  assert.ok(Math.abs((m.fluxWm2 ?? 0) - 3.4e-5) < 1e-9);

  const unknown = parseFlareClass('', null);
  assert.equal(unknown.fluxWm2, null);
});

test('isObservationStale detects outdated or missing observations', () => {
  const now = Date.UTC(2026, 10, 18, 12, 0, 0);
  assert.equal(isObservationStale(now - 5 * 60 * 1000, 15 * 60 * 1000, now), false);
  assert.equal(isObservationStale(now - 25 * 60 * 1000, 15 * 60 * 1000, now), true);
  assert.equal(isObservationStale(null, 15 * 60 * 1000, now), true);
  assert.equal(ensureIsoUtc('bad-date'), null);
  assert.equal(isValidIsoDateParam('2026-11-18'), true);
  assert.equal(isValidIsoDateParam('18-11-2026'), false);
});
