import {
  AccountDto,
  AccountGroupDto,
  AppSettingsDto,
  ArchiveFilePayload,
  ArchiveImportPreviewResult,
  BackupFileInfoDto,
  BatchImportRequest,
  BatchImportResult,
  CredentialHistoryDto,
  OpenAiInspectResult,
  ParsedImportItem,
  QuickSaleRequest,
  QuickSaleResult,
  RtBatchImportResult,
  SubscriptionPlanPreset,
  buildAgyTokenJson,
  computeAutoSecurityStatus as computeAutoSecFromFlags,
  createEmptyAccount,
  formatMultiAccountExportLines,
  isAccountIssueStatus,
  isScanQrWarmingGroup,
  normalizePlatformClient,
} from '../types';

function applyScanQrWarmingTransitionClient(
  acc: AccountDto,
  previousGroupName: string | undefined,
  nowStr: string,
  opts?: {
    preserveAccountStatus?: boolean;
    preserveSaleStatus?: boolean;
    preserveCreatedAt?: boolean;
  }
) {
  if (!isScanQrWarmingGroup(acc.groupName)) return;
  const wasScanQr = isScanQrWarmingGroup(previousGroupName);
  if (!opts?.preserveAccountStatus) {
    acc.accountStatus = 'risk';
  }
  if (
    !opts?.preserveSaleStatus &&
    (!acc.saleStatus || acc.saleStatus === 'disabled' || acc.saleStatus === 'in_stock')
  ) {
    acc.saleStatus = 'self_use';
  }
  if (!opts?.preserveCreatedAt && (!wasScanQr || !acc.createdAt)) {
    acc.createdAt = nowStr;
  }
}
import { getCurrentAndNextCode, inspectTotpSecret } from './totpService';
import { inspectOpenAiCredential, inspectRtJson, parseBatchText } from './smartImportParser';
import { parseArchiveFilesClient, payloadsToBinaryFiles } from './zipImportHelper';

declare global {
  interface Window {
    AndroidNative?: {
      readStoreFile: (key: string) => string;
      writeStoreFile: (key: string, content: string) => boolean;
      saveAndShareFile: (fileName: string, content: string, openShareSheet: boolean) => string;
    };
  }
}

export interface QuickCredentialMobileRequest {
  id?: number;
  accountId?: number;
  password?: string;
  newPassword?: string;
  recoveryEmail?: string;
  newRecoveryEmail?: string;
  recoveryPassword?: string;
  phone?: string;
  twoFaSecret?: string;
  newTwoFaSecret?: string;
  backupCodes?: string;
  secDevicesCleared?: boolean;
  forceSecurityStatus?: string;
  changeNote?: string;
}

const STORAGE_KEY_ACCOUNTS = 'acct_mgr_mobile_accounts_v1';
const STORAGE_KEY_HISTORY = 'acct_mgr_mobile_history_v1';
const STORAGE_KEY_BACKUPS = 'acct_mgr_mobile_backups_v1';
const STORAGE_KEY_SETTINGS = 'acct_mgr_mobile_settings_v1';

const PBKDF2_ITERATIONS = 120_000;

interface MobileSettings {
  totpOffsetSeconds: number;
  defaultExportTemplate: string;
  smartTotpCopy: boolean;
  maskSensitiveFields: boolean;
  maskEmailAccount?: boolean;
  masterPassword?: string;
  customGroups?: AccountGroupDto[];
  customSubscriptions?: SubscriptionPlanPreset[];
}

interface StoredLocalBackup {
  id: number;
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  createdAt: string;
  snapshot: string;
}

const DEFAULT_SETTINGS: MobileSettings = {
  totpOffsetSeconds: 0,
  defaultExportTemplate: '{email}----{password}----{twoFaSecret}',
  smartTotpCopy: true,
  maskSensitiveFields: false,
  maskEmailAccount: false,
};

let sessionUnlocked = false;

function readDurableItem(key: string): string | null {
  try {
    if (window.AndroidNative?.readStoreFile) {
      const nativeRaw = window.AndroidNative.readStoreFile(key);
      if (nativeRaw && nativeRaw.trim().length > 0) {
        return nativeRaw;
      }
    }
  } catch {
    // fallback to localStorage
  }

  try {
    const ls = localStorage.getItem(key);
    if (ls && window.AndroidNative?.writeStoreFile) {
      try {
        window.AndroidNative.writeStoreFile(key, ls);
      } catch {
        // ignore
      }
    }
    return ls;
  } catch {
    return null;
  }
}

function writeDurableItem(key: string, content: string): void {
  try {
    localStorage.setItem(key, content);
  } catch {
    // ignore quota error if native store succeeds
  }
  try {
    if (window.AndroidNative?.writeStoreFile) {
      window.AndroidNative.writeStoreFile(key, content);
    }
  } catch {
    // ignore
  }
}

function getStoredSettings(): MobileSettings {
  try {
    const raw = readDurableItem(STORAGE_KEY_SETTINGS);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // fallback
  }
  return { ...DEFAULT_SETTINGS };
}

function saveStoredSettings(settings: MobileSettings) {
  writeDurableItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
}

function isCurrentlyUnlocked(s: MobileSettings): boolean {
  if (!s.masterPassword) return true;
  return sessionUnlocked;
}

function getMergedCustomGroups(s: MobileSettings, accounts?: AccountDto[]): AccountGroupDto[] {
  const palette = ['violet', 'blue', 'emerald', 'amber', 'rose', 'cyan', 'indigo'];
  const list: AccountGroupDto[] = [];
  const seen = new Set<string>();
  for (const g of s.customGroups || []) {
    const name = (g.name || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    list.push({ name, color: g.color || palette[list.length % palette.length] });
  }
  const accs = accounts || getStoredAccounts();
  for (const a of accs) {
    const gn = (a.groupName || '').trim();
    if (gn && !seen.has(gn.toLowerCase())) {
      seen.add(gn.toLowerCase());
      list.push({ name: gn, color: palette[list.length % palette.length] });
    }
  }
  return list;
}

function buildSettingsDto(s: MobileSettings, accounts?: AccountDto[]): AppSettingsDto {
  return {
    authMode: s.masterPassword ? 'password' : 'dpapi',
    isUnlocked: isCurrentlyUnlocked(s),
    totpOffsetSeconds: s.totpOffsetSeconds ?? 0,
    defaultExportTemplate: s.defaultExportTemplate || '{email}----{password}----{twoFaSecret}',
    smartTotpCopy: s.smartTotpCopy ?? true,
    maskSensitiveFields: s.maskSensitiveFields ?? false,
    maskEmailAccount: s.maskEmailAccount ?? false,
    dataDirectory: 'Android 内部安全存储 (防清理)',
    dbFilePath: 'AndroidAppFiles/accounts_store.json',
    preferredBrowser: 'auto',
    customBrowserPath: '',
    defaultStartUrl: 'https://myaccount.google.com/',
    defaultBrowserLang: 'default',
    detectedChromePath: '',
    detectedEdgePath: '',
    autoCheckGcpOnWarmup: false,
    oauthClientId: '',
    oauthClientSecret: '',
    oauthScopes: 'openid email profile',
    customGroups: getMergedCustomGroups(s, accounts),
    customSubscriptions: s.customSubscriptions || [],
  };
}

function normalizeIncomingAccount(raw: any): AccountDto {
  const base = createEmptyAccount();
  const pick = <T>(camel: string, pascal: string, fallback: T): T => {
    if (raw[camel] !== undefined && raw[camel] !== null) return raw[camel];
    if (raw[pascal] !== undefined && raw[pascal] !== null) return raw[pascal];
    return fallback;
  };

  const costVal = raw.costPrice ?? raw.CostPrice ?? null;
  const saleVal = raw.salePrice ?? raw.SalePrice ?? null;
  const batchTag = String(pick('batchTag', 'BatchTag', ''));
  const groupName = String(pick('groupName', 'GroupName', ''));

  return {
    ...base,
    id: Number(pick('id', 'Id', 0)) || 0,
    platform: normalizePlatformClient(String(pick('platform', 'Platform', 'google'))),
    accountTitle: String(pick('accountTitle', 'AccountTitle', '')),
    groupName,
    email: String(pick('email', 'Email', '')).trim(),
    password: String(pick('password', 'Password', '')),
    recoveryEmail: String(pick('recoveryEmail', 'RecoveryEmail', '')),
    recoveryPassword: String(pick('recoveryPassword', 'RecoveryPassword', '')),
    twoFaSecret: String(pick('twoFaSecret', 'TwoFaSecret', '')),
    backupCodes: String(pick('backupCodes', 'BackupCodes', '')),
    openaiPlan: String(pick('openaiPlan', 'OpenaiPlan', 'free')) || 'free',
    openaiAuthType: String(pick('openaiAuthType', 'OpenaiAuthType', 'password')) || 'password',
    openaiAccessToken: String(pick('openaiAccessToken', 'OpenaiAccessToken', '')),
    openaiApiKey: String(pick('openaiApiKey', 'OpenaiApiKey', '')),
    openaiPlanExpireAt: String(pick('openaiPlanExpireAt', 'OpenaiPlanExpireAt', '')),
    openaiNotes: String(pick('openaiNotes', 'OpenaiNotes', '')),
    regYear: String(pick('regYear', 'RegYear', '')),
    region: String(pick('region', 'Region', '')),
    phone: String(pick('phone', 'Phone', '')),
    batchTag,
    tags: String(pick('tags', 'Tags', '')),
    notes: String(pick('notes', 'Notes', '')),

    securityStatus: String(pick('securityStatus', 'SecurityStatus', 'unmodified')) || 'unmodified',
    secPwdChanged: Boolean(pick('secPwdChanged', 'SecPwdChanged', false)),
    secRecoveryChanged: Boolean(pick('secRecoveryChanged', 'SecRecoveryChanged', false)),
    sec2faReset: Boolean(pick('sec2faReset', 'Sec2faReset', false)),
    secDevicesCleared: Boolean(pick('secDevicesCleared', 'SecDevicesCleared', false)),
    securityUpdatedAt: String(pick('securityUpdatedAt', 'SecurityUpdatedAt', '')),

    rtStatus: String(pick('rtStatus', 'RtStatus', 'none')) || 'none',
    rtTier: String(pick('rtTier', 'RtTier', '')),
    rtJson: String(pick('rtJson', 'RtJson', '')),
    rtToken: String(pick('rtToken', 'RtToken', '')),
    rtEmailMatch: String(pick('rtEmailMatch', 'RtEmailMatch', '')),
    rtUpdatedAt: String(pick('rtUpdatedAt', 'RtUpdatedAt', '')),

    accountStatus: String(pick('accountStatus', 'AccountStatus', 'normal')) || 'normal',
    gameTags: String(pick('gameTags', 'GameTags', '')),
    issueNotes: String(pick('issueNotes', 'IssueNotes', '')),

    gcpStatus: String(pick('gcpStatus', 'GcpStatus', 'none')) || 'none',
    gcpProjectId: String(pick('gcpProjectId', 'GcpProjectId', '')),
    gcpExpiryDate: String(pick('gcpExpiryDate', 'GcpExpiryDate', '')),
    gcpNotes: String(pick('gcpNotes', 'GcpNotes', '')),

    subscriptionPlan: String(pick('subscriptionPlan', 'SubscriptionPlan', '')),

    saleStatus: String(pick('saleStatus', 'SaleStatus', 'in_stock')) || 'in_stock',
    saleType: String(pick('saleType', 'SaleType', '')),
    buyerInfo: String(pick('buyerInfo', 'BuyerInfo', '')),
    costPrice: costVal !== null && costVal !== '' ? Number(costVal) : null,
    salePrice: saleVal !== null && saleVal !== '' ? Number(saleVal) : null,
    soldAt: String(pick('soldAt', 'SoldAt', '')),
    saleNotes: String(pick('saleNotes', 'SaleNotes', '')),
    deliverySnapshot: String(pick('deliverySnapshot', 'DeliverySnapshot', '')),

    browserProxy: String(pick('browserProxy', 'BrowserProxy', '')),
    browserLang: String(pick('browserLang', 'BrowserLang', '')),
    browserLastOpenedAt: String(pick('browserLastOpenedAt', 'BrowserLastOpenedAt', '')),
    browserOpenCount: Number(pick('browserOpenCount', 'BrowserOpenCount', 0)) || 0,
    fingerprintJson: String(pick('fingerprintJson', 'FingerprintJson', '')),

    createdAt: String(pick('createdAt', 'CreatedAt', '')),
    updatedAt: String(pick('updatedAt', 'UpdatedAt', '')),

    currentTotp: '',
    nextTotp: '',
    historyCount: 0,
    browserRunning: false,
    browserProfileExists: false,
    gcpChecking: false,
  };
}

function toPascalCaseAccount(a: AccountDto): Record<string, unknown> {
  return {
    Id: a.id,
    Platform: a.platform || 'google',
    AccountTitle: a.accountTitle || '',
    GroupName: a.groupName || '',
    Email: a.email,
    Password: a.password,
    RecoveryEmail: a.recoveryEmail,
    RecoveryPassword: a.recoveryPassword,
    TwoFaSecret: a.twoFaSecret,
    BackupCodes: a.backupCodes,
    OpenaiPlan: a.openaiPlan || 'free',
    OpenaiAuthType: a.openaiAuthType || 'password',
    OpenaiAccessToken: a.openaiAccessToken || '',
    OpenaiApiKey: a.openaiApiKey || '',
    OpenaiPlanExpireAt: a.openaiPlanExpireAt || '',
    OpenaiNotes: a.openaiNotes || '',
    RegYear: a.regYear,
    Region: a.region,
    Phone: a.phone,
    BatchTag: a.batchTag,
    Tags: a.tags,
    Notes: a.notes,
    SecurityStatus: a.securityStatus,
    SecPwdChanged: a.secPwdChanged,
    SecRecoveryChanged: a.secRecoveryChanged,
    Sec2faReset: a.sec2faReset,
    SecDevicesCleared: a.secDevicesCleared,
    SecurityUpdatedAt: a.securityUpdatedAt,
    RtStatus: a.rtStatus,
    RtTier: a.rtTier,
    RtJson: a.rtJson,
    RtToken: a.rtToken,
    RtEmailMatch: a.rtEmailMatch,
    RtUpdatedAt: a.rtUpdatedAt,
    AccountStatus: a.accountStatus,
    GameTags: a.gameTags,
    IssueNotes: a.issueNotes,
    GcpStatus: a.gcpStatus,
    GcpProjectId: a.gcpProjectId,
    GcpExpiryDate: a.gcpExpiryDate,
    GcpNotes: a.gcpNotes,
    SubscriptionPlan: a.subscriptionPlan || '',
    SaleStatus: a.saleStatus,
    SaleType: a.saleType,
    BuyerInfo: a.buyerInfo,
    CostPrice: a.costPrice,
    SalePrice: a.salePrice,
    SoldAt: a.soldAt,
    SaleNotes: a.saleNotes,
    DeliverySnapshot: a.deliverySnapshot,
    BrowserProxy: a.browserProxy,
    BrowserLang: a.browserLang,
    BrowserLastOpenedAt: a.browserLastOpenedAt,
    BrowserOpenCount: a.browserOpenCount,
    FingerprintJson: a.fingerprintJson || '',
    CreatedAt: a.createdAt,
    UpdatedAt: a.updatedAt,
  };
}

function getStoredAccounts(): AccountDto[] {
  try {
    const raw = readDurableItem(STORAGE_KEY_ACCOUNTS);
    if (raw) {
      const arr = JSON.parse(raw) as any[];
      return arr.map((a) => {
        const norm = normalizeIncomingAccount(a);
        if (isAccountIssueStatus(norm.accountStatus) && norm.saleStatus === 'in_stock') {
          norm.saleStatus = 'disabled';
        }
        return norm;
      });
    }
  } catch {
    // fallback
  }
  return [];
}

function saveStoredAccounts(accounts: AccountDto[]) {
  writeDurableItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(accounts));
}

function getStoredHistory(): Record<string, CredentialHistoryDto[]> {
  try {
    const raw = readDurableItem(STORAGE_KEY_HISTORY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  return {};
}

function saveStoredHistory(hist: Record<string, CredentialHistoryDto[]>) {
  writeDurableItem(STORAGE_KEY_HISTORY, JSON.stringify(hist));
}

function getStoredBackupsRaw(): StoredLocalBackup[] {
  try {
    const raw = readDurableItem(STORAGE_KEY_BACKUPS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as any[];
    return parsed.map((b, idx) => {
      const snap = typeof b.snapshot === 'string' ? b.snapshot : '[]';
      const id = b.id || Date.now() - idx;
      const fileName = b.fileName || `${b.label || '快照'}_${id}.db`;
      return {
        id,
        fileName,
        fullPath: b.fullPath || `local_backup_${id}`,
        sizeBytes: b.sizeBytes || new Blob([snap]).size,
        createdAt: b.createdAt || nowTimestamp(),
        snapshot: snap,
      };
    });
  } catch {
    return [];
  }
}

function saveStoredBackupsRaw(backups: StoredLocalBackup[]) {
  writeDurableItem(STORAGE_KEY_BACKUPS, JSON.stringify(backups));
}

function nowTimestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function hydrateAccountLive(
  acc: AccountDto,
  totpOffsetSeconds: number,
  historyMap?: Record<string, CredentialHistoryDto[]>
): AccountDto {
  const { current, next } = getCurrentAndNextCode(acc.twoFaSecret, totpOffsetSeconds);
  const hMap = historyMap || getStoredHistory();
  const hist = hMap[String(acc.id)] || [];
  return {
    ...acc,
    currentTotp: current,
    nextTotp: next,
    historyCount: hist.length,
    browserRunning: false,
    browserProfileExists: false,
    gcpChecking: false,
  };
}

// Base64 <-> Uint8Array helpers (safe for large payloads)
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.trim());
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAgbakKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * 100% compatible with PC CryptoService.EncryptPortableString:
 * AGBAK1:<base64(16-byte salt)>:<base64([12-byte nonce][16-byte tag][ciphertext])>
 */
export async function encryptPortableAgbak(plainJson: string, backupPassword: string): Promise<string> {
  if (!backupPassword || backupPassword.length < 4) {
    throw new Error('备份加密密码至少需要 4 位。');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAgbakKey(backupPassword, salt);
  const plainBytes = new TextEncoder().encode(plainJson);

  // WebCrypto returns [ciphertext][16-byte tag]
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 },
    key,
    plainBytes
  );
  const webOut = new Uint8Array(encryptedBuf);
  const cipherLen = webOut.length - 16;
  const cipher = webOut.subarray(0, cipherLen);
  const tag = webOut.subarray(cipherLen);

  // Repack to C# format: [12-byte nonce][16-byte tag][ciphertext]
  const packed = new Uint8Array(12 + 16 + cipherLen);
  packed.set(nonce, 0);
  packed.set(tag, 12);
  packed.set(cipher, 28);

  return `AGBAK1:${bytesToBase64(salt)}:${bytesToBase64(packed)}`;
}

/**
 * 100% compatible with PC CryptoService.DecryptPortableString
 */
export async function decryptPortableAgbak(packageContent: string, backupPassword: string): Promise<string> {
  const trimmed = packageContent.trim();
  if (!trimmed.startsWith('AGBAK1:')) {
    throw new Error('不是有效的加密备份包 (.agbak) 格式。');
  }
  const parts = trimmed.split(':');
  if (parts.length !== 3) {
    throw new Error('备份包文件结构已损坏。');
  }

  const salt = base64ToBytes(parts[1]);
  const packed = base64ToBytes(parts[2]);
  if (packed.length < 28) {
    throw new Error('备份密文数据不完整。');
  }

  const nonce = packed.subarray(0, 12);
  const tag = packed.subarray(12, 28);
  const cipher = packed.subarray(28);

  // Reassemble for WebCrypto: [ciphertext][16-byte tag]
  const webIn = new Uint8Array(cipher.length + 16);
  webIn.set(cipher, 0);
  webIn.set(tag, cipher.length);

  const key = await deriveAgbakKey(backupPassword, salt);
  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      key,
      webIn
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('备份密码错误或备份文件已被篡改。');
  }
}

export const MobileStorage = {
  getAppState() {
    const s = getStoredSettings();
    const settings = buildSettingsDto(s);
    const now = Math.floor(Date.now() / 1000) + s.totpOffsetSeconds;
    const remaining = 30 - (((now % 30) + 30) % 30);
    const accounts = settings.isUnlocked ? this.getAccounts() : [];

    return {
      settings,
      accounts,
      totpRemainingSeconds: remaining,
    };
  },

  getLiveTotpBatch() {
    const s = getStoredSettings();
    if (!isCurrentlyUnlocked(s)) {
      return {
        remainingSeconds: 30,
        serverUnixSeconds: Math.floor(Date.now() / 1000),
        codes: [],
        runningBrowserIds: [],
        gcpCheckingIds: [],
      };
    }

    const accounts = getStoredAccounts();
    const now = Math.floor(Date.now() / 1000) + s.totpOffsetSeconds;
    const remaining = 30 - (((now % 30) + 30) % 30);

    const codes = accounts.map((a) => {
      const { current, next } = getCurrentAndNextCode(a.twoFaSecret, s.totpOffsetSeconds);
      return {
        id: a.id,
        currentTotp: current,
        nextTotp: next,
        browserRunning: false,
      };
    });

    return {
      remainingSeconds: remaining,
      serverUnixSeconds: now,
      codes,
      runningBrowserIds: [],
      gcpCheckingIds: [],
    };
  },

  previewTotp(secret: string) {
    const s = getStoredSettings();
    return inspectTotpSecret(secret, s.totpOffsetSeconds);
  },

  unlockMasterPassword(password: string) {
    const s = getStoredSettings();
    if (!s.masterPassword || s.masterPassword === password) {
      sessionUnlocked = true;
      const state = this.getAppState();
      return {
        unlocked: true,
        ...state,
      };
    }
    return {
      unlocked: false,
      ...this.getAppState(),
    };
  },

  setMasterPassword(newPassword: string, currentPassword?: string) {
    if (!newPassword || newPassword.length < 4) {
      throw new Error('主密码长度至少需要 4 位');
    }
    const s = getStoredSettings();
    if (s.masterPassword && s.masterPassword !== currentPassword) {
      throw new Error('当前主密码不正确');
    }
    s.masterPassword = newPassword;
    sessionUnlocked = true;
    saveStoredSettings(s);
    return { settings: buildSettingsDto(s) };
  },

  disableMasterPassword(currentPassword: string) {
    const s = getStoredSettings();
    if (s.masterPassword && s.masterPassword !== currentPassword) {
      throw new Error('当前主密码不正确');
    }
    s.masterPassword = undefined;
    sessionUnlocked = true;
    saveStoredSettings(s);
    return { settings: buildSettingsDto(s) };
  },

  savePreferences(prefs: Record<string, any>): AppSettingsDto {
    const cur = getStoredSettings();
    const next: MobileSettings = {
      ...cur,
      totpOffsetSeconds:
        prefs.totpOffsetSeconds !== undefined
          ? Number(prefs.totpOffsetSeconds) || 0
          : cur.totpOffsetSeconds,
      defaultExportTemplate:
        prefs.defaultExportTemplate !== undefined
          ? String(prefs.defaultExportTemplate)
          : cur.defaultExportTemplate,
      smartTotpCopy:
        prefs.smartTotpCopy !== undefined ? Boolean(prefs.smartTotpCopy) : cur.smartTotpCopy,
      maskSensitiveFields:
        prefs.maskSensitiveFields !== undefined
          ? Boolean(prefs.maskSensitiveFields)
          : cur.maskSensitiveFields,
      maskEmailAccount:
        prefs.maskEmailAccount !== undefined
          ? Boolean(prefs.maskEmailAccount)
          : cur.maskEmailAccount ?? false,
    };
    saveStoredSettings(next);
    return buildSettingsDto(next);
  },

  getAccounts(): AccountDto[] {
    const s = getStoredSettings();
    const accounts = getStoredAccounts();
    const historyMap = getStoredHistory();
    return accounts.map((acc) => hydrateAccountLive(acc, s.totpOffsetSeconds, historyMap));
  },

  saveAccount(rawDto: AccountDto, changeNote = '编辑保存'): AccountDto {
    const s = getStoredSettings();
    const accounts = getStoredAccounts();
    const history = getStoredHistory();
    const nowStr = nowTimestamp();

    const dto: AccountDto = { ...normalizeIncomingAccount(rawDto) };
    if (!dto.email || !dto.email.trim()) {
      throw new Error('Google 邮箱地址不能为空');
    }
    dto.email = dto.email.trim().toLowerCase();

    if (dto.twoFaSecret && dto.twoFaSecret.trim()) {
      const check = inspectTotpSecret(dto.twoFaSecret, s.totpOffsetSeconds);
      if (!check.isValid) {
        throw new Error(`2FA 密钥格式不正确: ${check.errorMessage}`);
      }
      dto.twoFaSecret = check.normalizedSecret;
    } else {
      dto.twoFaSecret = '';
    }

    // 同步解析 RT JSON / 清空时重置状态
    if (dto.rtJson && dto.rtJson.trim()) {
      const rtCheck = inspectRtJson(dto.rtJson);
      if (!rtCheck.isValidJson) {
        throw new Error(rtCheck.errorMessage);
      }
      dto.rtJson = rtCheck.formattedJson;
      if (rtCheck.extractedToken) dto.rtToken = rtCheck.extractedToken;
      dto.rtEmailMatch = rtCheck.extractedEmail;
      if (!dto.rtTier && rtCheck.extractedTier) dto.rtTier = rtCheck.extractedTier;
      if (rtCheck.isBannedOrForbidden) {
        dto.rtStatus = 'banned';
      } else if (dto.rtStatus === 'none' && dto.rtToken) {
        dto.rtStatus = 'valid';
      }
      if (!dto.rtUpdatedAt) dto.rtUpdatedAt = nowStr;
    } else {
      dto.rtEmailMatch = '';
      if (!dto.rtToken || !dto.rtToken.trim()) {
        dto.rtToken = '';
        dto.rtStatus = 'none';
        dto.rtUpdatedAt = '';
      }
    }

    // 业务规则：被盗、封号或异常不属于待售状态
    if (isAccountIssueStatus(dto.accountStatus) && dto.saleStatus === 'in_stock') {
      dto.saleStatus = 'disabled';
    }

    dto.updatedAt = nowStr;

    if (!dto.id || dto.id <= 0) {
      const dup = accounts.find(
        (a) =>
          normalizePlatformClient(a.platform) === normalizePlatformClient(dto.platform) &&
          a.email.toLowerCase() === dto.email
      );
      if (dup) {
        throw new Error(`该平台下账号 ${dto.email} 已存在，请勿重复添加。`);
      }
      const maxId = accounts.reduce((m, a) => Math.max(m, a.id), 0);
      dto.id = maxId + 1;
      dto.createdAt = nowStr;
      applyScanQrWarmingTransitionClient(dto, undefined, nowStr, {
        preserveAccountStatus: Boolean(dto.accountStatus && dto.accountStatus !== 'normal'),
        preserveSaleStatus: dto.saleStatus === 'sold',
      });
      dto.securityStatus = computeAutoSecFromFlags(
        dto.secPwdChanged,
        dto.secRecoveryChanged,
        dto.sec2faReset,
        dto.secDevicesCleared,
        Boolean(dto.twoFaSecret),
        dto.securityStatus
      );
      accounts.unshift(dto);
    } else {
      const idx = accounts.findIndex((a) => a.id === dto.id);
      if (idx >= 0) {
        const existing = accounts[idx];
        const histList = history[String(dto.id)] || [];
        let credChanged = false;

        const recordDiff = (field: string, oldVal: string, newVal: string) => {
          if ((oldVal || '') !== (newVal || '')) {
            histList.unshift({
              id: Date.now() + Math.floor(Math.random() * 1000),
              accountId: dto.id,
              fieldName: field,
              oldValue: oldVal || '',
              newValue: newVal || '',
              changeNote: changeNote || '修改安全凭证',
              changedAt: nowStr,
            });
            return true;
          }
          return false;
        };

        if (recordDiff('password', existing.password, dto.password)) {
          dto.secPwdChanged = true;
          credChanged = true;
        }
        if (recordDiff('recoveryEmail', existing.recoveryEmail, dto.recoveryEmail)) {
          dto.secRecoveryChanged = true;
          credChanged = true;
        }
        if (recordDiff('recoveryPassword', existing.recoveryPassword, dto.recoveryPassword)) {
          credChanged = true;
        }
        if (recordDiff('twoFaSecret', existing.twoFaSecret, dto.twoFaSecret)) {
          if (dto.twoFaSecret) dto.sec2faReset = true;
          credChanged = true;
        }

        if (credChanged) {
          dto.securityUpdatedAt = nowStr;
          dto.securityStatus = computeAutoSecFromFlags(
            dto.secPwdChanged,
            dto.secRecoveryChanged,
            dto.sec2faReset,
            dto.secDevicesCleared,
            Boolean(dto.twoFaSecret),
            dto.securityStatus
          );
          history[String(dto.id)] = histList;
          saveStoredHistory(history);
        } else if (!dto.createdAt) {
          dto.createdAt = existing.createdAt || nowStr;
        }

        if (isScanQrWarmingGroup(dto.groupName) && !isScanQrWarmingGroup(existing.groupName)) {
          applyScanQrWarmingTransitionClient(dto, existing.groupName, nowStr, {
            preserveAccountStatus: dto.accountStatus !== existing.accountStatus,
            preserveSaleStatus: dto.saleStatus !== existing.saleStatus,
            preserveCreatedAt: dto.createdAt !== existing.createdAt,
          });
        }

        accounts[idx] = { ...existing, ...dto };
      } else {
        dto.createdAt = dto.createdAt || nowStr;
        accounts.unshift(dto);
      }
    }

    saveStoredAccounts(accounts);
    return hydrateAccountLive(dto, s.totpOffsetSeconds, history);
  },

  deleteAccounts(ids: number[]): number {
    const idSet = new Set(ids);
    const accounts = getStoredAccounts();
    if (ids.length >= 3) {
      this.createManualBackup('批量删除前自动快照');
    }
    const filtered = accounts.filter((a) => !idSet.has(a.id));
    const deletedCount = accounts.length - filtered.length;
    saveStoredAccounts(filtered);
    return deletedCount;
  },

  quickUpdateSecurity(params: {
    id: number;
    securityStatus: string;
    secPwdChanged: boolean;
    secRecoveryChanged: boolean;
    sec2faReset: boolean;
    secDevicesCleared: boolean;
  }): AccountDto {
    const s = getStoredSettings();
    const accounts = getStoredAccounts();
    const acc = accounts.find((a) => a.id === params.id);
    if (!acc) throw new Error('账号未找到');

    const nowStr = nowTimestamp();
    acc.securityStatus = params.securityStatus || 'secured';
    acc.secPwdChanged = Boolean(params.secPwdChanged);
    acc.secRecoveryChanged = Boolean(params.secRecoveryChanged);
    acc.sec2faReset = Boolean(params.sec2faReset);
    acc.secDevicesCleared = Boolean(params.secDevicesCleared);
    acc.securityUpdatedAt = acc.securityStatus === 'unmodified' ? '' : nowStr;
    acc.updatedAt = nowStr;

    saveStoredAccounts(accounts);
    return hydrateAccountLive(acc, s.totpOffsetSeconds);
  },

  quickUpdateAccountStatus(
    id: number,
    accountStatus: string,
    gameTags?: string,
    issueNotes?: string
  ): AccountDto {
    const s = getStoredSettings();
    const accounts = getStoredAccounts();
    const acc = accounts.find((a) => a.id === id);
    if (!acc) throw new Error('账号未找到');

    acc.accountStatus = accountStatus || 'normal';
    if (gameTags !== undefined) acc.gameTags = gameTags;
    if (issueNotes !== undefined) acc.issueNotes = issueNotes;
    acc.updatedAt = nowTimestamp();

    // 双向联动：被盗/异常移出待售；正常则恢复待售
    if (isAccountIssueStatus(acc.accountStatus)) {
      if (acc.saleStatus === 'in_stock') {
        acc.saleStatus = 'disabled';
      }
    } else if (acc.accountStatus === 'normal') {
      if (acc.saleStatus === 'disabled') {
        acc.saleStatus = 'in_stock';
      }
    }

    saveStoredAccounts(accounts);
    return hydrateAccountLive(acc, s.totpOffsetSeconds);
  },

  quickUpdateAccountMeta(req: {
    id: number;
    batchTag?: string;
    notes?: string;
    costPrice?: number | null;
    clearCostPrice?: boolean;
    salePrice?: number | null;
    clearSalePrice?: boolean;
  }): AccountDto {
    const s = getStoredSettings();
    const accounts = getStoredAccounts();
    const acc = accounts.find((a) => a.id === req.id);
    if (!acc) throw new Error('账号未找到');

    if (req.batchTag !== undefined) acc.batchTag = req.batchTag.trim();
    if (req.notes !== undefined) acc.notes = req.notes.trim();
    if (req.clearCostPrice) acc.costPrice = null;
    else if (req.costPrice !== undefined && req.costPrice !== null) acc.costPrice = Number(req.costPrice);
    if (req.clearSalePrice) acc.salePrice = null;
    else if (req.salePrice !== undefined && req.salePrice !== null) acc.salePrice = Number(req.salePrice);

    acc.updatedAt = nowTimestamp();
    saveStoredAccounts(accounts);
    return hydrateAccountLive(acc, s.totpOffsetSeconds);
  },

  quickUpdateCredentials(req: QuickCredentialMobileRequest): AccountDto {
    const targetId = req.id ?? req.accountId ?? 0;
    if (!targetId) throw new Error('无效的账号 ID');

    const accounts = getStoredAccounts();
    const existing = accounts.find((a) => a.id === targetId);
    if (!existing) throw new Error('找不到要修改的账号记录');

    const dto: AccountDto = { ...existing };
    const nextPwd = req.password ?? req.newPassword;
    const nextRecEmail = req.recoveryEmail ?? req.newRecoveryEmail;
    const nextTwoFa = req.twoFaSecret ?? req.newTwoFaSecret;

    if (nextPwd !== undefined && nextPwd !== null) dto.password = nextPwd.trim();
    if (nextRecEmail !== undefined && nextRecEmail !== null) {
      dto.recoveryEmail = nextRecEmail.trim().toLowerCase();
    }
    if (req.recoveryPassword !== undefined && req.recoveryPassword !== null) {
      dto.recoveryPassword = req.recoveryPassword.trim();
    }
    if (req.phone !== undefined && req.phone !== null) {
      dto.phone = req.phone.trim();
    }
    if (nextTwoFa !== undefined && nextTwoFa !== null) {
      dto.twoFaSecret = nextTwoFa.trim();
    }
    if (req.backupCodes !== undefined && req.backupCodes !== null) {
      dto.backupCodes = req.backupCodes.trim();
    }
    if (req.secDevicesCleared !== undefined) {
      dto.secDevicesCleared = Boolean(req.secDevicesCleared);
    }
    if (req.forceSecurityStatus) {
      dto.securityStatus = req.forceSecurityStatus.trim();
    }

    return this.saveAccount(dto, req.changeNote || '极速修改安全凭证');
  },

  getCredentialHistory(accountId: number): CredentialHistoryDto[] {
    const history = getStoredHistory();
    return history[String(accountId)] || [];
  },

  batchUpdateFields(
    ids: number[],
    patch: {
      accountStatus?: string;
      gameTags?: string;
      issueNotes?: string;
      batchTag?: string;
      groupName?: string;
      platform?: string;
      openaiPlan?: string;
      subscriptionPlan?: string;
      saleStatus?: string;
      buyerInfo?: string;
      securityStatus?: string;
      rtStatus?: string;
      gcpStatus?: string;
    }
  ): number {
    const idSet = new Set(ids);
    const accounts = getStoredAccounts();
    let updated = 0;
    const nowStr = nowTimestamp();

    for (const acc of accounts) {
      if (!idSet.has(acc.id)) continue;
      if (patch.securityStatus) {
        acc.securityStatus = patch.securityStatus;
        acc.securityUpdatedAt = patch.securityStatus === 'unmodified' ? '' : nowStr;
        if (patch.securityStatus === 'secured') {
          acc.secPwdChanged = true;
          acc.secRecoveryChanged = true;
          acc.sec2faReset = true;
          acc.secDevicesCleared = true;
        }
      }
      if (patch.rtStatus) acc.rtStatus = patch.rtStatus;
      if (patch.gcpStatus) acc.gcpStatus = patch.gcpStatus;
      if (patch.saleStatus) {
        acc.saleStatus = patch.saleStatus;
        if (patch.saleStatus === 'sold' && !acc.soldAt) acc.soldAt = nowStr;
      }
      if (patch.buyerInfo !== undefined) acc.buyerInfo = String(patch.buyerInfo || '').trim();
      if (patch.batchTag !== undefined) acc.batchTag = patch.batchTag;
      if (patch.groupName !== undefined) acc.groupName = patch.groupName;
      if (patch.platform) acc.platform = normalizePlatformClient(patch.platform);
      if (patch.openaiPlan) acc.openaiPlan = patch.openaiPlan;
      if (patch.subscriptionPlan !== undefined) acc.subscriptionPlan = String(patch.subscriptionPlan || '').trim();
      if (patch.accountStatus) {
        acc.accountStatus = patch.accountStatus;
        if (patch.accountStatus === 'risk') {
          acc.createdAt = nowStr;
        }
        if (!patch.saleStatus) {
          if (isAccountIssueStatus(patch.accountStatus) && acc.saleStatus === 'in_stock') {
            acc.saleStatus = 'disabled';
          } else if (patch.accountStatus === 'normal' && acc.saleStatus === 'disabled') {
            acc.saleStatus = 'in_stock';
          }
        }
      }
      if (patch.groupName !== undefined && isScanQrWarmingGroup(patch.groupName)) {
        applyScanQrWarmingTransitionClient(acc, undefined, nowStr, {
          preserveAccountStatus: Boolean(patch.accountStatus),
          preserveSaleStatus: Boolean(patch.saleStatus),
          preserveCreatedAt: false,
        });
      }
      if (patch.gameTags !== undefined) acc.gameTags = patch.gameTags;
      if (patch.issueNotes !== undefined) acc.issueNotes = patch.issueNotes;
      acc.updatedAt = nowStr;
      updated++;
    }

    saveStoredAccounts(accounts);
    return updated;
  },

  batchUpdateAdvanced(req: any) {
    const ids: number[] = Array.isArray(req?.ids) ? req.ids : [];
    if (ids.length === 0) return { updatedCount: 0, accounts: this.getAccounts() };
    const accounts = getStoredAccounts();
    const history = getStoredHistory();
    const nowStr = nowTimestamp();
    const proxyLines: string[] =
      req.updateProxy && (req.proxyMode === 'list_1to1' || req.proxyMode === 'list_round_robin')
        ? String(req.proxyText || '')
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    let updatedCount = 0;
    ids.forEach((id, idx) => {
      const acc = accounts.find((a) => a.id === id);
      if (!acc) return;

      const wasScanQrWarming = isScanQrWarmingGroup(acc.groupName);
      if (req.updateGroupName) acc.groupName = String(req.groupName || '').trim();
      if (req.updateBatchTag) acc.batchTag = String(req.batchTag || '').trim();
      if (req.updateCreatedAt && req.createdAt) {
        acc.createdAt = String(req.createdAt).trim().replace('T', ' ');
      }
      if (req.updateCostPrice) {
        acc.costPrice =
          req.costPrice !== null && req.costPrice !== undefined && req.costPrice !== ''
            ? Number(req.costPrice)
            : null;
      }
      if (req.updateSalePrice) {
        acc.salePrice =
          req.salePrice !== null && req.salePrice !== undefined && req.salePrice !== ''
            ? Number(req.salePrice)
            : null;
      }
      if (req.updateNotes) {
        const mode = req.notesMode || 'append';
        const inc = String(req.notes || '').trim();
        if (mode === 'clear') acc.notes = '';
        else if (mode === 'overwrite') acc.notes = inc;
        else if (inc) {
          acc.notes = acc.notes
            ? acc.notes.toLowerCase().includes(inc.toLowerCase())
              ? acc.notes
              : `${acc.notes} | ${inc}`
            : inc;
        }
      }
      if (req.updateProxy) {
        const pMode = req.proxyMode || 'uniform';
        if (pMode === 'clear') acc.browserProxy = '';
        else if (pMode === 'list_1to1') {
          if (idx < proxyLines.length) acc.browserProxy = proxyLines[idx];
        } else if (pMode === 'list_round_robin' && proxyLines.length > 0) {
          acc.browserProxy = proxyLines[idx % proxyLines.length];
        } else {
          acc.browserProxy = String(req.proxyText || '').trim();
        }
      }
      if (req.updateBrowserLang) acc.browserLang = String(req.browserLang || '').trim();
      if (req.updateRegion) acc.region = String(req.region || '').trim();
      if (req.updateRegYear) acc.regYear = String(req.regYear || '').trim();
      if (req.updatePlatform && req.platform) acc.platform = normalizePlatformClient(req.platform);
      if (req.updateOpenaiPlan && req.openaiPlan) acc.openaiPlan = String(req.openaiPlan).trim();
      if (req.updateSubscriptionPlan) acc.subscriptionPlan = String(req.subscriptionPlan || '').trim();
      if (req.updateGcpStatus && req.gcpStatus) acc.gcpStatus = String(req.gcpStatus).trim();
      if (req.updateRtStatus && req.rtStatus) acc.rtStatus = String(req.rtStatus).trim();
      if (req.updateGameTags) {
        const gMode = req.gameTagsMode || 'append';
        const inc = String(req.gameTags || '').trim();
        if (gMode === 'clear') acc.gameTags = '';
        else if (gMode === 'overwrite') acc.gameTags = inc;
        else if (inc) {
          const merged = Array.from(
            new Set(
              `${acc.gameTags || ''},${inc}`
                .split(/[,，;；|]/)
                .map((s) => s.trim())
                .filter(Boolean)
            )
          );
          acc.gameTags = merged.join(',');
        }
      }
      if (req.updateAccountStatus && req.accountStatus) {
        acc.accountStatus = req.accountStatus;
        if (req.accountStatus === 'risk' && !req.updateCreatedAt) {
          acc.createdAt = nowStr;
        }
        if (req.issueNotes !== undefined) acc.issueNotes = String(req.issueNotes || '').trim();
        if (!req.updateSaleStatus) {
          if (isAccountIssueStatus(req.accountStatus) && acc.saleStatus === 'in_stock') {
            acc.saleStatus = 'disabled';
          } else if (req.accountStatus === 'normal' && acc.saleStatus === 'disabled') {
            acc.saleStatus = 'in_stock';
          }
        }
      }
      if (req.updateSaleStatus && req.saleStatus) {
        acc.saleStatus = req.saleStatus;
        if (req.saleStatus === 'sold' && !acc.soldAt) acc.soldAt = nowStr;
      }
      if (req.updateBuyerInfo) {
        acc.buyerInfo = String(req.buyerInfo || '').trim();
      }
      if (req.updateGroupName && isScanQrWarmingGroup(acc.groupName)) {
        const wasDisabledOrNew = !wasScanQrWarming || acc.saleStatus === 'disabled';
        applyScanQrWarmingTransitionClient(
          acc,
          wasDisabledOrNew ? undefined : '扫码养号',
          nowStr,
          {
            preserveAccountStatus: Boolean(req.updateAccountStatus),
            preserveSaleStatus: Boolean(req.updateSaleStatus),
            preserveCreatedAt: Boolean(req.updateCreatedAt),
          }
        );
      }
      if (req.updatePassword && req.password) {
        const newPwd = String(req.password).trim();
        if (newPwd && acc.password !== newPwd) {
          const key = String(acc.id);
          if (!history[key]) history[key] = [];
          if (acc.password) {
            history[key].unshift({
              id: Date.now() + idx,
              accountId: acc.id,
              fieldName: 'password',
              oldValue: acc.password,
              newValue: newPwd,
              changeNote: '批量修改密码自动归档',
              changedAt: nowStr,
            });
          }
          acc.password = newPwd;
          acc.secPwdChanged = true;
        }
      }
      if (req.updateRecoveryEmail) {
        const newRec = String(req.recoveryEmail || '').trim().toLowerCase();
        if ((acc.recoveryEmail || '').toLowerCase() !== newRec) {
          const key = String(acc.id);
          if (!history[key]) history[key] = [];
          if (acc.recoveryEmail) {
            history[key].unshift({
              id: Date.now() + idx + 1000,
              accountId: acc.id,
              fieldName: 'recovery_email',
              oldValue: acc.recoveryEmail,
              newValue: newRec,
              changeNote: '批量修改辅邮自动归档',
              changedAt: nowStr,
            });
          }
          acc.recoveryEmail = newRec;
          if (newRec) acc.secRecoveryChanged = true;
        }
      }
      if (req.updateRecoveryPassword) {
        acc.recoveryPassword = String(req.recoveryPassword || '').trim();
      }
      if (req.updateSecurityStatus && req.securityStatus) {
        acc.securityStatus = req.securityStatus;
        acc.securityUpdatedAt = req.securityStatus === 'unmodified' ? '' : nowStr;
        if (req.securityStatus === 'secured') {
          acc.secPwdChanged = true;
          acc.secRecoveryChanged = true;
          acc.sec2faReset = true;
          acc.secDevicesCleared = true;
        }
      }
      acc.updatedAt = nowStr;
      updatedCount++;
    });

    saveStoredHistory(history);
    saveStoredAccounts(accounts);
    return { updatedCount, accounts: this.getAccounts() };
  },

  saveCustomGroups(groups: AccountGroupDto[]): AccountGroupDto[] {
    const s = getStoredSettings();
    s.customGroups = (groups || [])
      .filter((g) => g.name && g.name.trim())
      .map((g) => ({ name: g.name.trim(), color: g.color || 'indigo' }));
    saveStoredSettings(s);
    return getMergedCustomGroups(s);
  },

  saveCustomSubscriptions(subscriptions: SubscriptionPlanPreset[]): SubscriptionPlanPreset[] {
    const s = getStoredSettings();
    s.customSubscriptions = subscriptions || [];
    saveStoredSettings(s);
    return s.customSubscriptions;
  },

  deleteCustomSubscription(keyOrLabel: string): SubscriptionPlanPreset[] {
    const s = getStoredSettings();
    const target = (keyOrLabel || '').trim().toLowerCase();
    s.customSubscriptions = (s.customSubscriptions || []).filter(
      (sub) => sub.key.toLowerCase() !== target && sub.label.toLowerCase() !== target
    );
    saveStoredSettings(s);
    return s.customSubscriptions;
  },

  renameAccountGroup(oldName: string, newName: string, color?: string) {
    const o = (oldName || '').trim();
    const n = (newName || '').trim();
    if (!o || !n) throw new Error('分组名称不能为空');
    const accounts = getStoredAccounts();
    for (const a of accounts) {
      if ((a.groupName || '').toLowerCase() === o.toLowerCase()) a.groupName = n;
    }
    saveStoredAccounts(accounts);
    const s = getStoredSettings();
    const list = getMergedCustomGroups(s, accounts);
    const updated = list.map((g) =>
      g.name.toLowerCase() === o.toLowerCase()
        ? { name: n, color: color || g.color }
        : g
    );
    s.customGroups = updated;
    saveStoredSettings(s);
    return { customGroups: getMergedCustomGroups(s, accounts), accounts: this.getAccounts() };
  },

  deleteAccountGroup(groupName: string) {
    const target = (groupName || '').trim();
    const accounts = getStoredAccounts();
    for (const a of accounts) {
      if ((a.groupName || '').toLowerCase() === target.toLowerCase()) a.groupName = '';
    }
    saveStoredAccounts(accounts);
    const s = getStoredSettings();
    s.customGroups = (s.customGroups || []).filter(
      (g) => g.name.toLowerCase() !== target.toLowerCase()
    );
    saveStoredSettings(s);
    return { customGroups: getMergedCustomGroups(s, accounts), accounts: this.getAccounts() };
  },

  inspectOpenAiCredential(rawTokenOrJson: string, rawApiKey: string): OpenAiInspectResult {
    return inspectOpenAiCredential(rawTokenOrJson, rawApiKey);
  },

  inspectOpenAiAccount(accountId: number): OpenAiInspectResult {
    const acc = this.getAccounts().find((a) => a.id === accountId);
    if (!acc) throw new Error('账号不存在');
    const res = inspectOpenAiCredential(acc.openaiAccessToken || '', acc.openaiApiKey || '');
    const saved = this.saveAccount({
      ...acc,
      openaiPlan: res.detectedPlan || acc.openaiPlan || 'free',
      openaiPlanExpireAt: res.expireAt || acc.openaiPlanExpireAt,
      openaiNotes: res.apiStatusNote || acc.openaiNotes,
    });
    return { ...res, updatedAccount: saved };
  },

  previewImport(rawText: string, defaultPlatform = 'auto') {
    const accounts = getStoredAccounts();
    const existing = new Set<string>();
    for (const a of accounts) {
      existing.add(`${normalizePlatformClient(a.platform)}:${a.email.toLowerCase()}`);
    }
    const s = getStoredSettings();
    return parseBatchText(rawText, existing, s.totpOffsetSeconds, defaultPlatform);
  },

  async previewImportArchiveFiles(
    files: ArchiveFilePayload[],
    defaultPlatform = 'auto'
  ): Promise<ArchiveImportPreviewResult> {
    const accounts = getStoredAccounts();
    const existing = new Set<string>();
    for (const a of accounts) {
      existing.add(`${normalizePlatformClient(a.platform)}:${a.email.toLowerCase()}`);
    }
    const s = getStoredSettings();
    return parseArchiveFilesClient(
      payloadsToBinaryFiles(files),
      existing,
      s.totpOffsetSeconds,
      defaultPlatform
    );
  },

  refreshImportPreviewItems(items: ParsedImportItem[], defaultPlatform = 'auto'): ParsedImportItem[] {
    const accounts = getStoredAccounts();
    const existing = new Set<string>();
    for (const a of accounts) {
      existing.add(`${normalizePlatformClient(a.platform)}:${a.email.toLowerCase()}`);
    }
    const normDef = (defaultPlatform || 'auto').trim().toLowerCase();
    const hasExplicit =
      normDef === 'google' || normDef === 'chatgpt' || normDef === 'claude' || normDef === 'other';

    return (items || []).map((item) => {
      const nextPlat = hasExplicit ? normDef : item.platform || 'google';
      const email = (item.email || '').trim().toLowerCase();
      const normP = normalizePlatformClient(nextPlat);
      return {
        ...item,
        platform: nextPlat,
        existsInDb: Boolean(
          email && (existing.has(`${normP}:${email}`) || (normP === 'google' && existing.has(email)))
        ),
      };
    });
  },

  importBatch(req: BatchImportRequest): BatchImportResult {
    const accounts = getStoredAccounts();
    const res: BatchImportResult = {
      inserted: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      warnings: [],
      rtAttachedAccountIds: [],
    };
    const nowStr = nowTimestamp();
    const effectiveGroup = (req.groupName || '').trim();

    for (const item of req.items || []) {
      const hasOpenAiFallback = Boolean(item.openaiAccessToken || item.openaiApiKey);
      const hasRtFallback = Boolean(item.rtToken || item.rtJson);
      if (!item.isValid || !item.email || (!item.password && !hasOpenAiFallback && !hasRtFallback)) {
        res.failed++;
        continue;
      }

      const itemPlatform = normalizePlatformClient(
        req.defaultPlatform && req.defaultPlatform !== 'auto'
          ? req.defaultPlatform
          : item.platform
      );
      const existingIdx = accounts.findIndex(
        (a) =>
          normalizePlatformClient(a.platform) === itemPlatform &&
          a.email.toLowerCase() === item.email.trim().toLowerCase()
      );

      if (existingIdx >= 0) {
        if (req.duplicateStrategy === 'skip') {
          res.skipped++;
        } else if (req.duplicateStrategy === 'fill_empty') {
          const ex = accounts[existingIdx];
          if (!ex.password && item.password) ex.password = item.password;
          if (!ex.recoveryEmail && item.recoveryEmail) ex.recoveryEmail = item.recoveryEmail;
          if (!ex.recoveryPassword && item.recoveryPassword) ex.recoveryPassword = item.recoveryPassword;
          if (!ex.twoFaSecret && item.twoFaSecret) ex.twoFaSecret = item.twoFaSecret;
          if (!ex.regYear && item.regYear) ex.regYear = item.regYear;
          if (!ex.region && item.region) ex.region = item.region;
          if (!ex.batchTag && req.batchTag) ex.batchTag = req.batchTag;
          if (!ex.groupName && effectiveGroup) ex.groupName = effectiveGroup;
          if (!ex.openaiAccessToken && item.openaiAccessToken) ex.openaiAccessToken = item.openaiAccessToken;
          if (!ex.openaiApiKey && item.openaiApiKey) ex.openaiApiKey = item.openaiApiKey;
          if (!ex.gcpProjectId && item.gcpProjectId) ex.gcpProjectId = item.gcpProjectId;
          if (!ex.rtJson && item.rtJson) {
            ex.rtJson = item.rtJson;
            ex.rtUpdatedAt = nowStr;
          }
          if (!ex.rtToken && item.rtToken) {
            ex.rtToken = item.rtToken;
            ex.rtEmailMatch = item.rtEmailMatch || ex.email;
            if (!ex.rtStatus || ex.rtStatus === 'none') ex.rtStatus = item.rtStatus || 'valid';
            ex.rtUpdatedAt = nowStr;
          }
          if (!ex.rtTier && item.rtTier) ex.rtTier = item.rtTier;
          if (!ex.notes && item.notes) ex.notes = item.notes;
          ex.updatedAt = nowStr;
          res.updated++;
          if (item.rtToken || item.rtJson) res.rtAttachedAccountIds?.push(ex.id);
        } else if (req.duplicateStrategy === 'overwrite') {
          const ex = accounts[existingIdx];
          if (item.password) ex.password = item.password;
          if (item.recoveryEmail) ex.recoveryEmail = item.recoveryEmail;
          if (item.recoveryPassword) ex.recoveryPassword = item.recoveryPassword;
          if (item.twoFaSecret) ex.twoFaSecret = item.twoFaSecret;
          if (item.regYear) ex.regYear = item.regYear;
          if (item.region) ex.region = item.region;
          if (req.batchTag) ex.batchTag = req.batchTag;
          if (effectiveGroup) ex.groupName = effectiveGroup;
          if (item.openaiAccessToken) ex.openaiAccessToken = item.openaiAccessToken;
          if (item.openaiApiKey) ex.openaiApiKey = item.openaiApiKey;
          if (item.gcpProjectId) ex.gcpProjectId = item.gcpProjectId;
          if (item.rtJson) {
            ex.rtJson = item.rtJson;
            ex.rtUpdatedAt = nowStr;
          }
          if (item.rtToken) {
            ex.rtToken = item.rtToken;
            ex.rtEmailMatch = item.rtEmailMatch || ex.email;
            ex.rtStatus = item.rtStatus || 'valid';
            ex.rtUpdatedAt = nowStr;
          }
          if (item.rtTier) ex.rtTier = item.rtTier;
          if (item.notes) {
            ex.notes = ex.notes
              ? ex.notes.toLowerCase().includes(item.notes.toLowerCase())
                ? ex.notes
                : `${ex.notes} | ${item.notes}`
              : item.notes;
          }
          ex.updatedAt = nowStr;
          res.updated++;
          if (item.rtToken || item.rtJson) res.rtAttachedAccountIds?.push(ex.id);
        }
      } else {
        const maxId = accounts.reduce((m, a) => Math.max(m, a.id), 0);
        const defaultNotes = (req.defaultNotes || '').trim();
        const itemNotes = (item.notes || '').trim();
        const mergedNotes =
          defaultNotes && itemNotes
            ? itemNotes.toLowerCase().includes(defaultNotes.toLowerCase())
              ? itemNotes
              : `${itemNotes} | ${defaultNotes}`
            : itemNotes || defaultNotes;
        const customCreated = (req.customCreatedAt || '').trim().replace('T', ' ');
        const rtInspect = item.rtJson ? inspectRtJson(item.rtJson) : null;
        const resolvedRtStatus = rtInspect?.isRegionUnsupported || rtInspect?.isBannedOrForbidden
          ? 'banned'
          : item.rtStatus || (item.rtToken || rtInspect?.extractedToken ? 'valid' : 'none');

        const newAcc: AccountDto = {
          ...createEmptyAccount(itemPlatform),
          id: maxId + 1,
          platform: itemPlatform,
          accountTitle: item.accountTitle || '',
          groupName: effectiveGroup,
          email: item.email.trim().toLowerCase(),
          password: item.password || '',
          recoveryEmail: item.recoveryEmail || '',
          recoveryPassword: item.recoveryPassword || '',
          twoFaSecret: item.twoFaSecret || '',
          openaiPlan: item.openaiPlan || 'free',
          openaiAccessToken: item.openaiAccessToken || '',
          openaiApiKey: item.openaiApiKey || '',
          rtJson: (rtInspect?.isValidJson && rtInspect.formattedJson) ? rtInspect.formattedJson : (item.rtJson || ''),
          rtToken: item.rtToken || rtInspect?.extractedToken || '',
          rtEmailMatch: item.rtEmailMatch || rtInspect?.extractedEmail || item.email.trim().toLowerCase(),
          rtTier: item.rtTier || rtInspect?.extractedTier || '',
          rtStatus: resolvedRtStatus,
          rtUpdatedAt: item.rtToken || item.rtJson ? nowStr : '',
          gcpProjectId: item.gcpProjectId || rtInspect?.extractedProjectId || '',
          gcpStatus: rtInspect?.isRegionUnsupported
            ? 'region_unsupported'
            : rtInspect?.isBannedOrForbidden
            ? 'project_suspended'
            : 'none',
          regYear: item.regYear || '',
          region: item.region || '',
          batchTag: req.batchTag || '',
          notes: mergedNotes,
          costPrice: req.defaultCostPrice,
          salePrice: req.defaultSalePrice ?? null,
          saleStatus:
            req.initialSaleStatus === 'self_use' || req.initialSaleStatus === 'disabled'
              ? req.initialSaleStatus
              : 'in_stock',
          createdAt: customCreated || nowStr,
          updatedAt: nowStr,
        };
        accounts.unshift(newAcc);
        res.inserted++;
        if (newAcc.rtToken || newAcc.rtJson) res.rtAttachedAccountIds?.push(newAcc.id);
      }
    }

    saveStoredAccounts(accounts);
    return res;
  },

  inspectRtJson(rawJson: string) {
    return inspectRtJson(rawJson);
  },

  importRtJsonText(rawText: string): RtBatchImportResult {
    const res: RtBatchImportResult = {
      matchedCount: 0,
      unmatchedCount: 0,
      unmatchedItems: [],
      matchedAccountIds: [],
    };
    if (!rawText || !rawText.trim()) return res;

    const accounts = getStoredAccounts();
    const nowStr = nowTimestamp();

    const applySingle = (rawSingle: string, hint: string) => {
      const inspect = inspectRtJson(rawSingle);
      let email = inspect.extractedEmail;
      if (!email && hint) {
        const m = hint.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
        if (m) email = m[0].toLowerCase();
      }
      if (!email) {
        res.unmatchedCount++;
        res.unmatchedItems.push(`${hint}: 未识别出关联邮箱`);
        return;
      }

      const acc = accounts.find((a) => a.email.toLowerCase() === email.toLowerCase());
      if (!acc) {
        res.unmatchedCount++;
        res.unmatchedItems.push(`${email}: 账号库中尚未录入该邮箱`);
        return;
      }

      acc.rtJson = inspect.formattedJson;
      if (inspect.extractedToken) acc.rtToken = inspect.extractedToken;
      acc.rtEmailMatch = email;
      if (inspect.extractedTier) acc.rtTier = inspect.extractedTier;
      if (!acc.gcpProjectId && inspect.extractedProjectId) acc.gcpProjectId = inspect.extractedProjectId;
      if (inspect.isRegionUnsupported) {
        acc.rtStatus = 'banned';
        acc.gcpStatus = 'region_unsupported';
      } else if (inspect.isBannedOrForbidden) {
        acc.rtStatus = 'banned';
        acc.gcpStatus = 'project_suspended';
      } else {
        acc.rtStatus = 'valid';
      }
      acc.rtUpdatedAt = nowStr;
      acc.updatedAt = nowStr;
      res.matchedCount++;
      res.matchedAccountIds?.push(acc.id);
    };

    try {
      const parsed = JSON.parse(rawText.trim());
      if (Array.isArray(parsed)) {
        parsed.forEach((el, i) => applySingle(JSON.stringify(el), `条目[${i + 1}]`));
      } else if (parsed && Array.isArray(parsed.accounts)) {
        parsed.accounts.forEach((el: any, i: number) => applySingle(JSON.stringify(el), `条目[${i + 1}]`));
      } else {
        applySingle(rawText.trim(), '粘贴内容');
      }
    } catch {
      applySingle(rawText.trim(), '粘贴内容');
    }

    saveStoredAccounts(accounts);
    return res;
  },

  executeQuickSale(req: QuickSaleRequest): QuickSaleResult {
    const s = getStoredSettings();
    const idSet = new Set(req.accountIds);
    const accounts = getStoredAccounts();
    const nowStr = nowTimestamp();
    const soldAccounts: AccountDto[] = [];
    const template = req.exportTemplate || '{email}----{password}----{twoFaSecret}';

    for (const acc of accounts) {
      if (!idSet.has(acc.id)) continue;
      const { current } = getCurrentAndNextCode(acc.twoFaSecret, s.totpOffsetSeconds);
      if (req.markAsSold) {
        acc.saleStatus = 'sold';
        acc.soldAt = nowStr;
      }
      if (req.buyerInfo !== undefined) acc.buyerInfo = req.buyerInfo;
      if (req.salePrice !== null && req.salePrice !== undefined) acc.salePrice = req.salePrice;
      if (req.saleNotes !== undefined) acc.saleNotes = req.saleNotes;
      acc.saleType = req.saleType || 'full';
      acc.currentTotp = current;
      acc.updatedAt = nowStr;

      const formattedLine = template
        .replace(/\{email\}/gi, acc.email || '')
        .replace(/\{password\}/gi, acc.password || '')
        .replace(/\{recoveryEmail\}/gi, acc.recoveryEmail || '')
        .replace(/\{recoveryPassword\}/gi, acc.recoveryPassword || '')
        .replace(/\{twoFaSecret\}/gi, acc.twoFaSecret || '')
        .replace(/\{2fa\}/gi, acc.twoFaSecret || '')
        .replace(/\{totp\}/gi, current || '')
        .replace(/\{regYear\}/gi, acc.regYear || '')
        .replace(/\{region\}/gi, acc.region || '')
        .replace(/\{rtToken\}/gi, acc.rtToken || '')
        .replace(/\{agyJson\}/gi, buildAgyTokenJson(acc.rtToken, acc.rtJson, acc.email, false))
        .replace(/\{magpieJson\}/gi, buildAgyTokenJson(acc.rtToken, acc.rtJson, acc.email, false))
        .replace(/\{buyerInfo\}/gi, acc.buyerInfo || '')
        .replace(/\{buyer\}/gi, acc.buyerInfo || '')
        .replace(/\{buyer_info\}/gi, acc.buyerInfo || '')
        .replace(/\{saleType\}/gi, acc.saleType || '')
        .replace(/\{soldAt\}/gi, acc.soldAt || '')
        .replace(/\{saleNotes\}/gi, acc.saleNotes || '')
        .replace(/\{salePrice\}/gi, acc.salePrice !== null && acc.salePrice !== undefined ? String(acc.salePrice) : '');

      acc.deliverySnapshot = formattedLine;
      soldAccounts.push({ ...acc, currentTotp: current, deliverySnapshot: formattedLine });
    }

    if (req.markAsSold) {
      saveStoredAccounts(accounts);
    }

    return {
      updatedCount: soldAccounts.length,
      exportText: formatMultiAccountExportLines(
        soldAccounts.map((a) => a.deliverySnapshot),
        req.multiAccountStyle || 'blank_line'
      ),
    };
  },

  listBackups(): BackupFileInfoDto[] {
    return getStoredBackupsRaw().map((b) => ({
      fileName: b.fileName,
      fullPath: b.fullPath,
      sizeBytes: b.sizeBytes,
      createdAt: b.createdAt,
    }));
  },

  createManualBackup(label = '手动快照') {
    const accounts = getStoredAccounts();
    const backups = getStoredBackupsRaw();
    const id = Date.now();
    const snapshot = JSON.stringify(accounts);
    const cleanLabel = (label || '手动快照').replace(/[^A-Za-z0-9_\-\u4e00-\u9fa5]/g, '_');
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    const item: StoredLocalBackup = {
      id,
      fileName: `${cleanLabel}_${stamp} (${accounts.length}号).bak`,
      fullPath: `local_backup_${id}`,
      sizeBytes: new Blob([snapshot]).size,
      createdAt: nowTimestamp(),
      snapshot,
    };
    backups.unshift(item);
    if (backups.length > 20) backups.pop();
    saveStoredBackupsRaw(backups);
    return {
      fileName: item.fileName,
      fullPath: item.fullPath,
      sizeBytes: item.sizeBytes,
      createdAt: item.createdAt,
    };
  },

  restoreLocalBackup(fullPathOrId: string | number) {
    const backups = getStoredBackupsRaw();
    const found = backups.find(
      (b) => b.fullPath === String(fullPathOrId) || String(b.id) === String(fullPathOrId)
    );
    if (!found) throw new Error('本地备份快照未找到');
    const restoredRaw = JSON.parse(found.snapshot) as any[];
    const restored = restoredRaw.map((a) => normalizeIncomingAccount(a));
    saveStoredAccounts(restored);
    const s = getStoredSettings();
    return { settings: buildSettingsDto(s), count: restored.length };
  },

  async exportPortableAgbakContent(backupPassword: string): Promise<{
    fileName: string;
    encryptedContent: string;
  }> {
    const s = getStoredSettings();
    const accounts = getStoredAccounts();
    const payload = {
      ExportedAt: nowTimestamp(),
      Accounts: accounts.map(toPascalCaseAccount),
      CustomSubscriptions: s.customSubscriptions || [],
      CustomGroups: getMergedCustomGroups(s, accounts),
    };
    const encryptedContent = await encryptPortableAgbak(JSON.stringify(payload), backupPassword);
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const fileName = `AccountBackup_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.agbak`;
    return { fileName, encryptedContent };
  },

  async importPortableContent(
    rawContent: string,
    backupPassword: string,
    duplicateStrategy: 'skip' | 'overwrite' = 'skip'
  ): Promise<BatchImportResult> {
    const trimmed = (rawContent || '').trim();
    if (!trimmed) {
      throw new Error('备份文件内容为空');
    }

    let plainJson = trimmed;
    if (trimmed.startsWith('AGBAK1:')) {
      if (!backupPassword || backupPassword.length < 4) {
        throw new Error('请输入至少 4 位备份解密密码');
      }
      plainJson = await decryptPortableAgbak(trimmed, backupPassword);
    }

    let data: any;
    try {
      data = JSON.parse(plainJson);
    } catch {
      throw new Error('备份文件解析失败，请确认选择了正确的 .agbak 或 .json 备份文件');
    }

    const incomingRaw: any[] = Array.isArray(data)
      ? data
      : data.Accounts || data.accounts || [];
    if (!Array.isArray(incomingRaw)) {
      throw new Error('备份包中未包含有效的账号列表');
    }

    this.createManualBackup('跨端导入前自动备份');

    // Merge custom subscriptions & custom groups metadata carried in .agbak packages
    const incomingSubs: any[] = Array.isArray(data)
      ? []
      : data.CustomSubscriptions || data.customSubscriptions || [];
    const incomingGroups: any[] = Array.isArray(data)
      ? []
      : data.CustomGroups || data.customGroups || [];

    if (incomingSubs.length > 0 || incomingGroups.length > 0) {
      const s = getStoredSettings();
      let settingsChanged = false;

      if (incomingSubs.length > 0) {
        const subMap = new Map<string, SubscriptionPlanPreset>();
        for (const cur of s.customSubscriptions || []) {
          if (cur.key) subMap.set(cur.key.toLowerCase(), cur);
        }
        for (const rawSub of incomingSubs) {
          const key = String(rawSub.key ?? rawSub.Key ?? rawSub.label ?? rawSub.Label ?? '').trim();
          if (!key) continue;
          const label = String(rawSub.label ?? rawSub.Label ?? key).trim();
          const shortLabel = String(rawSub.shortLabel ?? rawSub.ShortLabel ?? label.slice(0, 8)).trim();
          const color = String(rawSub.color ?? rawSub.Color ?? 'purple').trim().toLowerCase();
          const badgeClass = String(
            rawSub.badgeClass ??
              rawSub.BadgeClass ??
              `bg-${color}-500/15 text-${color}-300 border-${color}-500/35 hover:border-${color}-400`
          );
          const dotClass = String(rawSub.dotClass ?? rawSub.DotClass ?? `bg-${color}-400`);
          const icon = String(rawSub.icon ?? rawSub.Icon ?? '⭐');
          subMap.set(key.toLowerCase(), {
            key,
            label,
            shortLabel,
            color,
            badgeClass,
            dotClass,
            icon,
            isCustom: true,
          });
          settingsChanged = true;
        }
        s.customSubscriptions = Array.from(subMap.values());
      }

      if (incomingGroups.length > 0) {
        const grpMap = new Map<string, AccountGroupDto>();
        for (const cur of s.customGroups || []) {
          if (cur.name) grpMap.set(cur.name.toLowerCase(), cur);
        }
        for (const rawGrp of incomingGroups) {
          const name = String(rawGrp.name ?? rawGrp.Name ?? '').trim();
          if (!name) continue;
          const color = String(rawGrp.color ?? rawGrp.Color ?? 'indigo').trim().toLowerCase();
          if (!grpMap.has(name.toLowerCase())) {
            grpMap.set(name.toLowerCase(), { name, color });
            settingsChanged = true;
          }
        }
        s.customGroups = Array.from(grpMap.values());
      }

      if (settingsChanged) {
        saveStoredSettings(s);
      }
    }

    const accounts = getStoredAccounts();
    const nowStr = nowTimestamp();
    const res: BatchImportResult = {
      inserted: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      warnings: [],
    };

    for (const rawItem of incomingRaw) {
      const incoming = normalizeIncomingAccount(rawItem);
      if (!incoming.email) {
        res.failed++;
        continue;
      }
      if (isAccountIssueStatus(incoming.accountStatus) && incoming.saleStatus === 'in_stock') {
        incoming.saleStatus = 'disabled';
      }

      const exIdx = accounts.findIndex(
        (a) =>
          normalizePlatformClient(a.platform) === normalizePlatformClient(incoming.platform) &&
          a.email.toLowerCase() === incoming.email.toLowerCase()
      );
      if (exIdx < 0) {
        const maxId = accounts.reduce((m, a) => Math.max(m, a.id), 0);
        incoming.id = maxId + 1;
        incoming.createdAt = incoming.createdAt || nowStr;
        incoming.updatedAt = nowStr;
        accounts.push(incoming);
        res.inserted++;
      } else if (duplicateStrategy === 'overwrite') {
        incoming.id = accounts[exIdx].id;
        incoming.createdAt = accounts[exIdx].createdAt || incoming.createdAt || nowStr;
        incoming.updatedAt = nowStr;
        accounts[exIdx] = incoming;
        res.updated++;
      } else {
        res.skipped++;
      }
    }

    saveStoredAccounts(accounts);
    return res;
  },
};
