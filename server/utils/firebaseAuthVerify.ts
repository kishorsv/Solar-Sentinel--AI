import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

interface FirebaseTokenClaims {
  aud?: string;
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean;
  exp?: number;
  iat?: number;
}

const GOOGLE_X509_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const BOOTSTRAP_ADMIN_EMAIL = 'kishukishorsv123@gmail.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;
let cachedProjectId: string | null = null;

async function getFirebaseProjectId(): Promise<string> {
  if (cachedProjectId) return cachedProjectId;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = await fs.readFile(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  cachedProjectId = parsed.projectId;
  return cachedProjectId;
}

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_X509_URL);
  if (!res.ok) {
    throw new Error(`Unable to load Google public signing certs (HTTP ${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) : 3600;
  cachedCerts = certs;
  cachedCertsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(pad);
    const json = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    throw Object.assign(new Error('Invalid JWT encoding.'), { statusCode: 401 });
  }
}

export async function verifyFirebaseAdminBearerToken(
  authHeader: string | undefined
): Promise<{ uid: string; email: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw Object.assign(new Error('Missing Bearer authorization token.'), { statusCode: 401 });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw Object.assign(new Error('Malformed JWT token.'), { statusCode: 401 });
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
  const claims = decodeBase64UrlJson<FirebaseTokenClaims>(parts[1]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw Object.assign(new Error('Unsupported JWT signature algorithm.'), { statusCode: 401 });
  }

  const projectId = await getFirebaseProjectId();
  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw Object.assign(new Error('Unknown signing key ID in ID token.'), { statusCode: 401 });
  }

  const signature = Buffer.from(
    parts[2].replace(/-/g, '+').replace(/_/g, '/') +
      '='.repeat((4 - (parts[2].length % 4)) % 4),
    'base64'
  );
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  if (!verifier.verify(certPem, signature)) {
    throw Object.assign(new Error('Invalid Firebase ID token signature.'), { statusCode: 401 });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) {
    throw Object.assign(new Error('Token audience mismatch.'), { statusCode: 401 });
  }
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) {
    throw Object.assign(new Error('Token issuer mismatch.'), { statusCode: 401 });
  }
  if (!claims.sub || typeof claims.sub !== 'string') {
    throw Object.assign(new Error('Token missing subject UID.'), { statusCode: 401 });
  }
  if (!claims.exp || claims.exp <= nowSec) {
    throw Object.assign(new Error('Firebase ID token expired.'), { statusCode: 401 });
  }
  if (!claims.email_verified || !claims.email) {
    throw Object.assign(new Error('Verified email required.'), { statusCode: 403 });
  }
  if (claims.email !== BOOTSTRAP_ADMIN_EMAIL) {
    throw Object.assign(new Error('Administrator clearance required.'), { statusCode: 403 });
  }

  return { uid: claims.sub, email: claims.email };
}
