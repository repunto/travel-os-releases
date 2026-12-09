/**
 * Standalone Ed25519 Release Integrity & Signature Verifier for create-travel-os (T8.5).
 * Keep in sync with packages/travel-os/bin/releaseSignature.mjs.
 */
import crypto from 'node:crypto';
import path from 'node:path';

export const RELEASE_SIGNATURE_CONTEXT = 'travel-os-release-sums-v1';
export const DEFAULT_RELEASE_KID = 'release-20261203';

export const EMBEDDED_RELEASE_KEYS = Object.freeze({
  'release-20261203': 'MCowBQYDK2VwAyEANqLbMISbeBzryMJHWCDP674CXBn1mbNoztp9q9EG1xk=',
});

export function parseEd25519PublicKey(rawValue) {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('-----BEGIN')) {
      const key = crypto.createPublicKey(trimmed);
      return key.asymmetricKeyType === 'ed25519' ? key : null;
    }
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length !== 44 || buf.toString('base64') !== trimmed) return null;
    const key = crypto.createPublicKey({ key: buf, format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function resolveTrustedReleaseKeys({
  allowCustomSource = false,
  customKeysEnv = process.env.TRAVEL_OS_RELEASE_PUBLIC_KEYS,
} = {}) {
  const rawOverride = typeof customKeysEnv === 'string' ? customKeysEnv.trim() : '';
  if (rawOverride && !allowCustomSource) {
    throw new Error(
      'Refusing to use TRAVEL_OS_RELEASE_PUBLIC_KEYS without explicit --allow-custom-source flag.'
    );
  }
  const sourceMap = rawOverride ? (() => {
    let parsed;
    try {
      parsed = JSON.parse(rawOverride);
    } catch {
      throw new Error('TRAVEL_OS_RELEASE_PUBLIC_KEYS must be valid JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('TRAVEL_OS_RELEASE_PUBLIC_KEYS must be a JSON object mapping kid -> publicKey.');
    }
    return parsed;
  })() : EMBEDDED_RELEASE_KEYS;

  const resolved = Object.create(null);
  for (const [kid, val] of Object.entries(sourceMap)) {
    const cleanKid = String(kid || '').trim();
    if (!cleanKid || RESERVED_KEYS.has(cleanKid)) {
      throw new Error(`Invalid release key identifier "${kid}".`);
    }
    const pub = parseEd25519PublicKey(String(val || ''));
    if (!pub) {
      throw new Error(`Invalid Ed25519 release public key for kid "${cleanKid}".`);
    }
    resolved[cleanKid] = pub;
  }
  if (Object.keys(resolved).length === 0) {
    throw new Error('No trusted release public keys configured.');
  }
  return resolved;
}

export function buildReleaseSumsSigningPayload({ sumsBytes, kid, tag = '', sha256 }) {
  const body = Buffer.isBuffer(sumsBytes) ? sumsBytes : Buffer.from(String(sumsBytes ?? ''), 'utf8');
  const envelopeHeader = JSON.stringify({
    v: 1,
    kid: String(kid || ''),
    tag: String(tag || ''),
    sha256: String(sha256 || '').toLowerCase(),
  });
  return Buffer.concat([Buffer.from(`${RELEASE_SIGNATURE_CONTEXT}\n${envelopeHeader}\n`, 'utf8'), body]);
}

export function verifyReleaseSumsSignature({
  sumsBytes,
  sigContent,
  expectedTag = null,
  trustedKeys = resolveTrustedReleaseKeys(),
}) {
  if (!sigContent || !String(sigContent).trim()) {
    throw new Error('Release signature check failed: SHA256SUMS.sig is empty or missing.');
  }
  const body = Buffer.isBuffer(sumsBytes) ? sumsBytes : Buffer.from(String(sumsBytes ?? ''), 'utf8');
  if (body.length === 0) {
    throw new Error('Release integrity check failed: SHA256SUMS file is empty or missing.');
  }

  let parsed;
  try {
    parsed = JSON.parse(String(sigContent));
  } catch {
    throw new Error('Release signature check failed: SHA256SUMS.sig is not valid JSON.');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.v !== 1 ||
    parsed.alg !== 'Ed25519' ||
    parsed.context !== RELEASE_SIGNATURE_CONTEXT ||
    typeof parsed.tag !== 'string' ||
    !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(parsed.tag) ||
    typeof parsed.sha256 !== 'string' ||
    !/^[a-fA-F0-9]{64}$/.test(parsed.sha256)
  ) {
    throw new Error('Release signature check failed: invalid SHA256SUMS.sig envelope.');
  }

  if (expectedTag && parsed.tag !== String(expectedTag)) {
    throw new Error(`Release signature tag "${parsed.tag}" does not match expected tag "${expectedTag}".`);
  }

  const kid = typeof parsed.kid === 'string' ? parsed.kid.trim() : '';
  if (!kid || RESERVED_KEYS.has(kid) || !trustedKeys || !Object.hasOwn(trustedKeys, kid)) {
    throw new Error(`Release signature key "${kid || 'missing'}" is not trusted.`);
  }

  const sigStr = typeof parsed.signature === 'string' ? parsed.signature : '';
  const sigBuf = Buffer.from(sigStr, 'base64');
  if (sigBuf.length !== 64 || sigBuf.toString('base64') !== sigStr) {
    throw new Error('Release signature encoding invalid.');
  }

  const declaredSha = parsed.sha256.toLowerCase();
  const actualSumsSha = crypto.createHash('sha256').update(body).digest('hex');
  if (
    declaredSha.length !== actualSumsSha.length ||
    !crypto.timingSafeEqual(Buffer.from(declaredSha, 'utf8'), Buffer.from(actualSumsSha, 'utf8'))
  ) {
    throw new Error('Release SHA256SUMS digest does not match signed envelope.');
  }

  const payload = buildReleaseSumsSigningPayload({
    sumsBytes: body,
    kid,
    tag: parsed.tag,
    sha256: declaredSha,
  });
  if (!crypto.verify(null, payload, trustedKeys[kid], sigBuf)) {
    throw new Error('Release SHA256SUMS Ed25519 signature verification failed.');
  }

  return { ok: true, kid, tag: parsed.tag, sha256: actualSumsSha };
}

export function verifyTarballAgainstSignedSums({
  tarballBytes,
  tarballFileName,
  sumsBytes,
  sigContent,
  expectedTag = null,
  allowCustomSource = false,
}) {
  const safeBaseName = path.posix.basename(String(tarballFileName || '').trim());
  const tarMatch = /^repunto-travel-os-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz$/i.exec(safeBaseName);
  if (!tarMatch) {
    throw new Error(`Invalid release tarball name "${tarballFileName}".`);
  }
  if (expectedTag) {
    const expectedVersion = String(expectedTag).trim().replace(/^v/i, '');
    if (tarMatch[1] !== expectedVersion) {
      throw new Error(
        `Release tarball version mismatch: file "${safeBaseName}" does not match signed tag "${expectedTag}".`
      );
    }
  }

  const trustedKeys = resolveTrustedReleaseKeys({ allowCustomSource });
  const verifiedSig = verifyReleaseSumsSignature({
    sumsBytes,
    sigContent,
    expectedTag,
    trustedKeys,
  });

  const sumsText = Buffer.isBuffer(sumsBytes) ? sumsBytes.toString('utf8') : String(sumsBytes ?? '');
  let declaredTarSha = '';
  for (const rawLine of sumsText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const m = /^([a-fA-F0-9]{64})\s+\*?([^\s]+)$/.exec(trimmed);
    if (!m) continue;
    if (path.posix.basename(m[2].replace(/\\/g, '/')) === safeBaseName) {
      declaredTarSha = m[1].toLowerCase();
      break;
    }
  }
  if (!declaredTarSha) {
    throw new Error(`Checksum entry for ${safeBaseName} missing from SHA256SUMS.`);
  }
  const actualTarSha = crypto.createHash('sha256').update(tarballBytes).digest('hex');
  if (
    declaredTarSha.length !== actualTarSha.length ||
    !crypto.timingSafeEqual(Buffer.from(declaredTarSha, 'utf8'), Buffer.from(actualTarSha, 'utf8'))
  ) {
    throw new Error(`SHA-256 mismatch for ${safeBaseName} (expected ${declaredTarSha}, got ${actualTarSha}).`);
  }
  return { ...verifiedSig, tarballSha256: actualTarSha };
}
