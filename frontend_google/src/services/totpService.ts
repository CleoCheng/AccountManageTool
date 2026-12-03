/**
 * RFC 6238 / RFC 4226 TOTP Engine in pure TypeScript
 * 100% compatible with backend TotpService.cs and Google Authenticator
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Standard SHA-1 implementation (FIPS 180-1)
function sha1(bytes: Uint8Array): Uint8Array {
  const len = bytes.length;
  // Pre-processing: padding
  const bitLen = len * 8;
  const padLen = (len % 64 < 56) ? (56 - (len % 64)) : (120 - (len % 64));
  const totalLen = len + padLen + 8;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes, 0);
  padded[len] = 0x80;

  const view = new DataView(padded.buffer);
  // High 32 bits (almost always 0 for TOTP message length)
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  // Low 32 bits
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i++) {
      const v = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (v << 1) | (v >>> 31);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

// RFC 2104 HMAC-SHA1
function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  let k = key;
  if (k.length > blockSize) {
    k = sha1(k);
  }
  const keyPad = new Uint8Array(blockSize);
  keyPad.set(k, 0);

  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i++) {
    oKeyPad[i] = keyPad[i] ^ 0x5c;
    iKeyPad[i] = keyPad[i] ^ 0x36;
  }

  const inner = new Uint8Array(blockSize + message.length);
  inner.set(iKeyPad, 0);
  inner.set(message, blockSize);
  const innerHash = sha1(inner);

  const outer = new Uint8Array(blockSize + innerHash.length);
  outer.set(oKeyPad, 0);
  outer.set(innerHash, blockSize);
  return sha1(outer);
}

const SCHEMELESS_TWO_FA_URL_REGEX =
  /^[A-Za-z0-9.-]*(?:2fa|totp|otp|mfa)[A-Za-z0-9.-]*\.[A-Za-z]{2,}(?:\/|\?|#).+$/i;
const GROUPED_BASE32_BLOCKS_REGEX = /^[A-Za-z2-7]{4}(?:[\s-][A-Za-z2-7]{4}){3,}$/;
const HIGH_CONFIDENCE_SECRET_KEYS = [
  'secret',
  'totp',
  '2fa',
  'otp',
  'totp_secret',
  'twofa',
  'secretkey',
  'secret_key',
];
const MEDIUM_CONFIDENCE_SECRET_KEYS = ['key', 'token', 'code', 's', 'k', 't', 'tok'];

function stripOptionalLabelBeforeUri(trimmed: string): string {
  const lower = trimmed.toLowerCase();
  let earliest = -1;
  for (const scheme of ['otpauth://', 'https://', 'http://']) {
    const idx = lower.indexOf(scheme);
    if (idx >= 0 && (earliest < 0 || idx < earliest)) {
      earliest = idx;
    }
  }

  if (earliest <= 0) return trimmed;
  const last = trimmed[earliest - 1];
  if (last === ':' || last === '：' || last === '=' || /\s/.test(last)) {
    return trimmed.slice(earliest);
  }
  return trimmed;
}

function unescapeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function cleanBase32Chars(raw: string, decodePercent = false): string {
  const source = decodePercent ? unescapeSafe(raw) : raw;
  let result = '';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '-' || ch === '=') {
      continue;
    }
    result += ch.toUpperCase();
  }
  return result;
}

function isNormalizedBase32(cleaned: string, minLen = 8): boolean {
  if (cleaned.length < minLen || cleaned.length > 128) return false;
  for (let i = 0; i < cleaned.length; i++) {
    if (BASE32_ALPHABET.indexOf(cleaned[i]) < 0) return false;
  }
  return true;
}

function looksLikeStrongUnlabeledSecret(rawSegment: string, cleaned: string): boolean {
  if (!isNormalizedBase32(cleaned, 16)) return false;
  if (/[2-7]/.test(cleaned)) return true;
  if (!/[a-z]/.test(rawSegment) && !rawSegment.includes('-')) return true;
  return GROUPED_BASE32_BLOCKS_REGEX.test(rawSegment.trim().replace(/=+$/, ''));
}

function tryExtractFromQueryString(query: string, isTwoFaContext: boolean): string {
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const byLowerKey = new Map<string, string>();
  for (const [k, v] of params.entries()) {
    const kl = k.toLowerCase();
    if (!byLowerKey.has(kl)) {
      byLowerKey.set(kl, v);
    }
  }

  const checkKey = (key: string, minLen: number): string => {
    const rawVal = byLowerKey.get(key);
    if (!rawVal || !rawVal.trim()) return '';
    const unescaped = unescapeSafe(rawVal.trim());
    if (unescaped.toLowerCase().startsWith('otpauth://')) {
      return tryExtractSecretFromUri(unescaped);
    }
    const cleaned = cleanBase32Chars(unescaped, false);
    return isNormalizedBase32(cleaned, minLen) ? cleaned : '';
  };

  const highMinLen = isTwoFaContext ? 8 : 12;
  for (const key of HIGH_CONFIDENCE_SECRET_KEYS) {
    const hit = checkKey(key, highMinLen);
    if (hit) return hit;
  }

  if (isTwoFaContext) {
    for (const key of MEDIUM_CONFIDENCE_SECRET_KEYS) {
      const hit = checkKey(key, 8);
      if (hit) return hit;
    }
  }

  return '';
}

function tryExtractFromBareSegment(rawBody: string, isTwoFaContext: boolean): string {
  const unescapedBody = unescapeSafe(rawBody.trim()).replace(/^\/+|\/+$/g, '');
  if (!unescapedBody) return '';

  if (unescapedBody.toLowerCase().startsWith('otpauth://')) {
    return tryExtractSecretFromUri(unescapedBody);
  }

  const parts = unescapedBody.split('/').filter(Boolean);
  const rawSegment = (parts[parts.length - 1] || '').trim();
  if (!rawSegment) return '';

  if (rawSegment.toLowerCase().startsWith('otpauth://')) {
    return tryExtractSecretFromUri(rawSegment);
  }

  const cleaned = cleanBase32Chars(rawSegment, false);
  const valid = isTwoFaContext
    ? isNormalizedBase32(cleaned, 8)
    : looksLikeStrongUnlabeledSecret(rawSegment, cleaned);
  return valid ? cleaned : '';
}

export function looksLikeUriInput(rawInput: string | null | undefined): boolean {
  if (!rawInput || !rawInput.trim()) return false;
  const candidate = stripOptionalLabelBeforeUri(rawInput.trim());
  const lower = candidate.toLowerCase();
  return (
    lower.startsWith('otpauth://') ||
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    SCHEMELESS_TWO_FA_URL_REGEX.test(candidate)
  );
}

export function tryExtractSecretFromUri(rawInput: string | null | undefined): string {
  if (!rawInput || !rawInput.trim()) return '';
  let candidate = stripOptionalLabelBeforeUri(rawInput.trim());
  const lower = candidate.toLowerCase();

  // Support otpauth://totp/...?secret=XXXX
  if (lower.startsWith('otpauth://')) {
    let secretCandidate = '';
    try {
      const url = new URL(candidate);
      secretCandidate = url.searchParams.get('secret') || '';
    } catch {
      const idx = lower.indexOf('secret=');
      if (idx >= 0) {
        const sub = candidate.slice(idx + 7);
        const amp = sub.indexOf('&');
        secretCandidate = amp >= 0 ? sub.slice(0, amp) : sub;
      }
    }
    if (!secretCandidate.trim()) return '';
    const cleaned = cleanBase32Chars(secretCandidate, true);
    return isNormalizedBase32(cleaned, 8) ? cleaned : '';
  }

  const hasHttpScheme = lower.startsWith('https://') || lower.startsWith('http://');
  if (!hasHttpScheme) {
    if (!SCHEMELESS_TWO_FA_URL_REGEX.test(candidate)) return '';
    candidate = `https://${candidate}`;
  }

  let httpUrl: URL;
  try {
    httpUrl = new URL(candidate);
  } catch {
    return '';
  }
  if (httpUrl.protocol !== 'http:' && httpUrl.protocol !== 'https:') {
    return '';
  }

  const hostLower = httpUrl.hostname.toLowerCase();
  const pathLower = httpUrl.pathname.toLowerCase();
  const isTwoFaHost =
    hostLower.includes('2fa') ||
    hostLower.includes('totp') ||
    hostLower.includes('otp') ||
    hostLower.includes('mfa') ||
    hostLower.includes('auth');
  const isTwoFaPath =
    pathLower.includes('/2fa') ||
    pathLower.includes('/totp') ||
    pathLower.includes('/otp') ||
    pathLower.includes('/tok/') ||
    pathLower.includes('/token/') ||
    pathLower.includes('/secret/');
  const isTwoFaContext = isTwoFaHost || isTwoFaPath;

  // 1. Query params
  if (httpUrl.search && httpUrl.search.includes('=')) {
    const hit = tryExtractFromQueryString(httpUrl.search, isTwoFaContext);
    if (hit) return hit;
  }

  // 2. Fragment
  const fragment = httpUrl.hash.replace(/^#+/, '');
  if (fragment) {
    if (fragment.includes('=')) {
      const qIdx = fragment.indexOf('?');
      const fragQuery = qIdx >= 0 ? fragment.slice(qIdx + 1) : fragment;
      const hit = tryExtractFromQueryString(fragQuery, isTwoFaContext);
      if (hit) return hit;
    } else {
      const hit = tryExtractFromBareSegment(fragment, isTwoFaContext);
      if (hit) return hit;
    }
  }

  // 3. Bare query without '='
  const bareQuery = httpUrl.search.replace(/^\?+/, '');
  if (bareQuery && !bareQuery.includes('=')) {
    const hit = tryExtractFromBareSegment(bareQuery, isTwoFaContext);
    if (hit) return hit;
  }

  // 4. Path last segment (only in 2FA context)
  if (isTwoFaContext) {
    const trimmedPath = httpUrl.pathname.replace(/^\/+|\/+$/g, '');
    if (trimmedPath) {
      const parts = trimmedPath.split('/').filter(Boolean);
      const lastSeg = parts[parts.length - 1] || '';
      if (lastSeg) {
        const cleanedPath = cleanBase32Chars(lastSeg, true);
        if (
          isNormalizedBase32(cleanedPath, 16) ||
          (isNormalizedBase32(cleanedPath, 12) && /[2-7]/.test(cleanedPath))
        ) {
          return cleanedPath;
        }
      }
    }
  }

  return '';
}

export function normalizeSecret(rawInput: string | null | undefined): string {
  if (!rawInput || !rawInput.trim()) return '';
  let trimmed = rawInput.trim();

  const uriSecret = tryExtractSecretFromUri(trimmed);
  if (uriSecret) return uriSecret;
  if (looksLikeUriInput(trimmed)) return '';

  // Handle copied prefixes like "密钥: xxxx" or "Secret: xxxx"
  const colonIdx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf('：'));
  if (colonIdx >= 0 && colonIdx < trimmed.length - 1) {
    trimmed = trimmed.slice(colonIdx + 1);
  }

  return cleanBase32Chars(trimmed, false);
}

export function isValidBase32(secret: string | null | undefined): boolean {
  const norm = normalizeSecret(secret);
  if (norm.length < 8) return false;
  for (let i = 0; i < norm.length; i++) {
    if (BASE32_ALPHABET.indexOf(norm[i]) < 0) return false;
  }
  return true;
}

export function decodeBase32(normalizedSecret: string): Uint8Array {
  let bitBuffer = 0;
  let bitsInBuffer = 0;
  const output: number[] = [];

  for (let i = 0; i < normalizedSecret.length; i++) {
    const ch = normalizedSecret[i];
    const val = BASE32_ALPHABET.indexOf(ch);
    if (val < 0) throw new Error(`非法 Base32 字符: ${ch}`);

    bitBuffer = (bitBuffer << 5) | val;
    bitsInBuffer += 5;

    if (bitsInBuffer >= 8) {
      bitsInBuffer -= 8;
      output.push((bitBuffer >> bitsInBuffer) & 0xff);
    }
  }

  return new Uint8Array(output);
}

export function generateTotpCode(
  rawSecret: string | null | undefined,
  unixSeconds: number,
  stepSeconds = 30,
  digits = 6
): string {
  const norm = normalizeSecret(rawSecret);
  if (!isValidBase32(norm)) return '';

  const key = decodeBase32(norm);
  if (key.length === 0) return '';

  const counter = Math.floor(unixSeconds / stepSeconds);
  const counterBytes = new Uint8Array(8);
  const view = new DataView(counterBytes.buffer);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const hash = hmacSha1(key, counterBytes);
  const offset = hash[19] & 0x0f;

  const binaryCode =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);

  let mod = 1;
  for (let i = 0; i < digits; i++) mod *= 10;

  const otp = binaryCode % mod;
  return otp.toString().padStart(digits, '0');
}

export interface TotpCodesResult {
  current: string;
  next: string;
  remainingSeconds: number;
  effectiveUnixSeconds: number;
}

export function getCurrentAndNextCode(
  rawSecret: string | null | undefined,
  offsetSeconds = 0,
  overrideNowUnix?: number
): TotpCodesResult {
  const now = (overrideNowUnix ?? Math.floor(Date.now() / 1000)) + offsetSeconds;
  const remaining = 30 - (((now % 30) + 30) % 30);
  if (!rawSecret) {
    return { current: '', next: '', remainingSeconds: remaining, effectiveUnixSeconds: now };
  }

  const current = generateTotpCode(rawSecret, now);
  const next = current ? generateTotpCode(rawSecret, now + 30) : '';
  return { current, next, remainingSeconds: remaining, effectiveUnixSeconds: now };
}

export interface TotpInspectResult {
  isValid: boolean;
  errorMessage: string;
  normalizedSecret: string;
  currentTotp: string;
  nextTotp: string;
  currentCode: string;
  nextCode: string;
  remainingSeconds: number;
}

export function inspectTotpSecret(
  rawSecret: string | null | undefined,
  offsetSeconds = 0
): TotpInspectResult {
  if (!rawSecret || !rawSecret.trim()) {
    return {
      isValid: false,
      errorMessage: '密钥不能为空',
      normalizedSecret: '',
      currentTotp: '',
      nextTotp: '',
      currentCode: '',
      nextCode: '',
      remainingSeconds: 30,
    };
  }

  const norm = normalizeSecret(rawSecret);
  if (norm.length === 0 && looksLikeUriInput(rawSecret)) {
    return {
      isValid: false,
      errorMessage: '未能从该 2FA 链接中提取有效的 Base32 密钥',
      normalizedSecret: '',
      currentTotp: '',
      nextTotp: '',
      currentCode: '',
      nextCode: '',
      remainingSeconds: 30,
    };
  }

  if (norm.length < 8) {
    return {
      isValid: false,
      errorMessage: '密钥长度过短，标准 Base32 密钥通常为 16 或 32 位',
      normalizedSecret: norm,
      currentTotp: '',
      nextTotp: '',
      currentCode: '',
      nextCode: '',
      remainingSeconds: 30,
    };
  }

  for (let i = 0; i < norm.length; i++) {
    if (BASE32_ALPHABET.indexOf(norm[i]) < 0) {
      return {
        isValid: false,
        errorMessage: `包含非法 Base32 字符 '${norm[i]}'（仅允许 A-Z 和 2-7）`,
        normalizedSecret: norm,
        currentTotp: '',
        nextTotp: '',
        currentCode: '',
        nextCode: '',
        remainingSeconds: 30,
      };
    }
  }

  try {
    const { current, next, remainingSeconds } = getCurrentAndNextCode(norm, offsetSeconds);
    return {
      isValid: true,
      errorMessage: '',
      normalizedSecret: norm,
      currentTotp: current,
      nextTotp: next,
      currentCode: current,
      nextCode: next,
      remainingSeconds,
    };
  } catch (err: any) {
    return {
      isValid: false,
      errorMessage: err.message || '2FA 密钥解析失败',
      normalizedSecret: norm,
      currentTotp: '',
      nextTotp: '',
      currentCode: '',
      nextCode: '',
      remainingSeconds: 30,
    };
  }
}
