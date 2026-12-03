import type { AccountDto, SubscriptionPlanPreset, FormattedStockInTime, MultiAccountSeparatorStyle } from './account';
import { SUBSCRIPTION_PLAN_MAP } from './constants';
import { normalizeSecret } from '../services/totpService';

export function normalizeTwoFaClient(raw: string): string {
  return normalizeSecret(raw);
}

export function computeAutoSecurityStatus(
  secPwdChanged: boolean,
  secRecoveryChanged: boolean,
  sec2faReset: boolean,
  secDevicesCleared: boolean,
  hasTwoFaSecret: boolean,
  currentStatus: string
): 'unmodified' | 'partial' | 'secured' {
  if (currentStatus === 'secured') return 'secured';
  if (secPwdChanged && (sec2faReset || !hasTwoFaSecret || secRecoveryChanged)) {
    return 'secured';
  }
  if (secPwdChanged || secRecoveryChanged || sec2faReset || secDevicesCleared) {
    return 'partial';
  }
  return 'unmodified';
}

export function normalizePlatformClient(raw?: string): 'google' | 'chatgpt' | 'claude' | 'other' {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'chatgpt' || s === 'openai' || s === 'gpt') return 'chatgpt';
  if (s === 'claude' || s === 'anthropic') return 'claude';
  if (s === 'other') return 'other';
  return 'google';
}

export function isAccountIssueStatus(status: string): boolean {
  return ['banned', 'stolen', 'game_issue', 'risk'].includes(status);
}

const UNSUPPORTED_ANTIGRAVITY_REGION_MAP: Record<string, string> = {
  cn: 'China',
  china: 'China',
  'mainland china': 'China',
  "people's republic of china": 'China',
  中国: 'China',
  中国大陆: 'China',
  hk: 'Hong Kong',
  'hong kong': 'Hong Kong',
  'hong kong sar': 'Hong Kong',
  香港: 'Hong Kong',
  中国香港: 'Hong Kong',
  mo: 'Macau',
  macau: 'Macau',
  macao: 'Macau',
  'macao sar': 'Macau',
  澳门: 'Macau',
  中国澳门: 'Macau',
  ru: 'Russia',
  russia: 'Russia',
  'russian federation': 'Russia',
  俄罗斯: 'Russia',
  俄国: 'Russia',
  by: 'Belarus',
  belarus: 'Belarus',
  白俄罗斯: 'Belarus',
  ir: 'Iran',
  iran: 'Iran',
  'iran, islamic republic of': 'Iran',
  伊朗: 'Iran',
  kp: 'North Korea',
  'north korea': 'North Korea',
  dprk: 'North Korea',
  朝鲜: 'North Korea',
  cu: 'Cuba',
  cuba: 'Cuba',
  古巴: 'Cuba',
  sy: 'Syria',
  syria: 'Syria',
  'syrian arab republic': 'Syria',
  叙利亚: 'Syria',
  af: 'Afghanistan',
  afghanistan: 'Afghanistan',
  阿富汗: 'Afghanistan',
  mm: 'Myanmar',
  myanmar: 'Myanmar',
  burma: 'Myanmar',
  缅甸: 'Myanmar',
  crimea: 'Crimea',
  克里米亚: 'Crimea',
};

export function getUnsupportedAntigravityRegion(region?: string | null): string {
  if (!region || !region.trim()) return '';
  const cleaned = region.trim().replace(/\s+/g, ' ').toLowerCase();
  if (UNSUPPORTED_ANTIGRAVITY_REGION_MAP[cleaned]) {
    return UNSUPPORTED_ANTIGRAVITY_REGION_MAP[cleaned];
  }
  const head = cleaned.split(/[/\\(,|]/)[0]?.trim() || '';
  return UNSUPPORTED_ANTIGRAVITY_REGION_MAP[head] || '';
}

export function isGcpIssueStatus(status: string): boolean {
  return ['card_failed', 'billing_suspended', 'project_suspended', 'quota_limited', 'region_unsupported', 'other_issue', 'timeout'].includes(status);
}

export function isRegionUnsupportedAccount(
  acc: {
    gcpStatus?: string;
    region?: string;
    gcpNotes?: string;
    issueNotes?: string;
    notes?: string;
  }
): boolean {
  if (acc.gcpStatus === 'region_unsupported') return true;
  if (getUnsupportedAntigravityRegion(acc.region)) return true;
  const combined = `${acc.gcpNotes || ''} ${acc.issueNotes || ''}`;
  return /UNSUPPORTED_LOCATION|REGION_NOT_SUPPORTED|COUNTRY_NOT_SUPPORTED|地区不支持|地区不受支持|归属地[^|]*不支持反重力|location is not supported|country is not supported|not available in your country/i.test(
    combined
  );
}

export function isValidationRequiredAccount(
  acc: {
    gcpStatus?: string;
    gcpNotes?: string;
    accountStatus?: string;
    issueNotes?: string;
    notes?: string;
  }
): boolean {
  const combined = `${acc.gcpNotes || ''} ${acc.issueNotes || ''} ${acc.notes || ''}`;
  if (/VALIDATION_REQUIRED|Verify your account|需验证账号|扫码验证|手机验证|需扫码/i.test(combined)) {
    return true;
  }
  if (
    acc.gcpStatus === 'project_suspended' ||
    acc.gcpStatus === 'billing_suspended' ||
    acc.gcpStatus === 'region_unsupported' ||
    acc.accountStatus === 'banned'
  ) {
    return false;
  }
  return acc.accountStatus === 'risk' && acc.gcpStatus !== 'card_failed';
}

export function isRtExpiredAccount(
  acc: {
    rtStatus?: string;
    gcpNotes?: string;
    issueNotes?: string;
    notes?: string;
  }
): boolean {
  if (acc.rtStatus === 'expired') return true;
  const combined = `${acc.gcpNotes || ''} ${acc.issueNotes || ''} ${acc.notes || ''}`;
  return /invalid_grant|token has been expired or revoked|Token has been expired|RT已失效|RT失效|需重登/i.test(combined);
}

export function needsGcpAppealAction(
  acc: {
    gcpStatus?: string;
    rtStatus?: string;
    accountStatus?: string;
    region?: string;
    gcpNotes?: string;
    issueNotes?: string;
    notes?: string;
  }
): boolean {
  if (isValidationRequiredAccount(acc)) {
    return false;
  }
  if (isRtExpiredAccount(acc) && acc.gcpStatus !== 'billing_suspended') {
    return false;
  }
  if (
    acc.gcpStatus === 'project_suspended' ||
    acc.gcpStatus === 'billing_suspended' ||
    acc.gcpStatus === 'card_failed' ||
    acc.gcpStatus === 'other_issue' ||
    acc.accountStatus === 'banned'
  ) {
    return true;
  }
  if (isRegionUnsupportedAccount(acc)) {
    return false;
  }
  return acc.rtStatus === 'banned';
}

export function getEffectiveGroup(acc: Pick<AccountDto, 'groupName'>): string {
  return (acc.groupName || '').trim();
}

export const SCAN_QR_WARMING_GROUP = '扫码养号';
export const SCAN_QR_WARMING_DAYS = 30;
export const DEFAULT_WARMING_DAYS = 7;

export function isScanQrWarmingGroup(groupName?: string | null): boolean {
  return (groupName ?? '').trim().toLowerCase() === SCAN_QR_WARMING_GROUP;
}

export function getAccountWarmingTargetDays(
  acc: Pick<AccountDto, 'groupName'>
): number {
  return isScanQrWarmingGroup(acc.groupName) ? SCAN_QR_WARMING_DAYS : DEFAULT_WARMING_DAYS;
}

export function isAccountWarmingMature(
  acc: Pick<AccountDto, 'groupName' | 'createdAt'>
): boolean {
  if (!acc.createdAt || !acc.createdAt.trim()) return false;
  const ms = parseAccountTimestampMs(acc.createdAt);
  if (!ms) return false;
  const targetMs = getAccountWarmingTargetDays(acc) * 86400000;
  return Date.now() - ms >= targetMs;
}

export function getStockInAgeDays(createdAt?: string): number {
  if (!createdAt || !createdAt.trim()) return 0;
  const ms = parseAccountTimestampMs(createdAt);
  if (!ms) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / 86400000));
}

export function parseAccountTimestampMs(raw?: string): number {
  if (!raw || !raw.trim()) return 0;
  const cleaned = raw.trim().replace(' ', 'T');
  const ms = Date.parse(cleaned);
  if (!Number.isNaN(ms)) return ms;
  const fallbackMs = Date.parse(raw.trim());
  return Number.isNaN(fallbackMs) ? 0 : fallbackMs;
}

export function getSubscriptionPlanMeta(
  plan?: string | null,
  customPresets?: SubscriptionPlanPreset[]
): SubscriptionPlanPreset | null {
  if (!plan) return null;
  const trimmed = plan.trim();
  if (!trimmed || trimmed === 'none' || trimmed === '无' || trimmed === '无订阅') return null;

  // 1. Look in custom presets first
  if (customPresets && customPresets.length > 0) {
    const customMatch = customPresets.find(
      (c) =>
        c.key.toLowerCase() === trimmed.toLowerCase() ||
        c.label.toLowerCase() === trimmed.toLowerCase() ||
        c.shortLabel.toLowerCase() === trimmed.toLowerCase()
    );
    if (customMatch) return { ...customMatch, isCustom: true };
  }

  // 2. Exact match from built-in key, label or shortLabel
  if (SUBSCRIPTION_PLAN_MAP[trimmed]) return SUBSCRIPTION_PLAN_MAP[trimmed];
  const lower = trimmed.toLowerCase();
  if (SUBSCRIPTION_PLAN_MAP[lower]) return SUBSCRIPTION_PLAN_MAP[lower];

  // 3. Fuzzy match common keywords
  if (lower.includes('pixel') && (lower.includes('6') || lower.includes('半年'))) {
    return SUBSCRIPTION_PLAN_MAP.pixel_6m;
  }
  if (lower.includes('pixel') && (lower.includes('24') || lower.includes('两') || lower.includes('2年'))) {
    return SUBSCRIPTION_PLAN_MAP.pixel_24m;
  }
  if (lower.includes('pixel') && (lower.includes('12') || lower.includes('1年') || lower.includes('一年'))) {
    return SUBSCRIPTION_PLAN_MAP.pixel_12m;
  }
  if (lower.includes('jio') && (lower.includes('18') || lower.includes('1.5'))) {
    return SUBSCRIPTION_PLAN_MAP.jio_18m;
  }
  if (lower.includes('学生') || lower.includes('student')) {
    return SUBSCRIPTION_PLAN_MAP.student_12m;
  }
  if (lower.includes('ultra')) {
    return SUBSCRIPTION_PLAN_MAP.ultra;
  }
  if (lower.includes('one')) {
    return SUBSCRIPTION_PLAN_MAP.google_one;
  }

  // 4. Fallback for custom user subscription text: dynamic badge
  return {
    key: trimmed,
    label: trimmed,
    shortLabel: trimmed.length > 10 ? trimmed.slice(0, 10) + '...' : trimmed,
    badgeClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/35 hover:border-fuchsia-400',
    dotClass: 'bg-fuchsia-400',
    icon: '⭐',
    isCustom: true,
  };
}

export function formatLocalDateTime(dt: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = dt.getFullYear();
  const m = pad(dt.getMonth() + 1);
  const d = pad(dt.getDate());
  const hh = pad(dt.getHours());
  const mm = pad(dt.getMinutes());
  const ss = pad(dt.getSeconds());
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

export function createEmptyAccount(platform: 'google' | 'chatgpt' | 'claude' | 'other' = 'google'): AccountDto {
  return {
    id: 0,
    platform,
    accountTitle: '',
    groupName: '',
    email: '',
    password: '',
    recoveryEmail: '',
    recoveryPassword: '',
    twoFaSecret: '',
    backupCodes: '',
    openaiPlan: 'free',
    openaiAuthType: platform === 'claude' ? 'google_sso' : 'password',
    openaiAccessToken: '',
    openaiApiKey: '',
    openaiPlanExpireAt: '',
    openaiNotes: '',
    subscriptionPlan: '',
    regYear: '',
    region: '',
    phone: '',
    batchTag: '',
    tags: '',
    notes: '',
    securityStatus: 'unmodified',
    secPwdChanged: false,
    secRecoveryChanged: false,
    sec2faReset: false,
    secDevicesCleared: false,
    securityUpdatedAt: '',
    rtStatus: 'none',
    rtTier: '',
    rtJson: '',
    rtToken: '',
    rtEmailMatch: '',
    rtUpdatedAt: '',
    accountStatus: 'normal',
    gameTags: '',
    issueNotes: '',
    gcpStatus: 'none',
    gcpProjectId: '',
    gcpExpiryDate: '',
    gcpNotes: '',
    saleStatus: 'warming',
    saleType: '',
    buyerInfo: '',
    costPrice: null,
    salePrice: null,
    soldAt: '',
    saleNotes: '',
    deliverySnapshot: '',
    browserProxy: '',
    browserLang: '',
    browserLastOpenedAt: '',
    browserOpenCount: 0,
    createdAt: '',
    updatedAt: '',
    currentTotp: '',
    nextTotp: '',
    historyCount: 0,
    browserRunning: false,
    browserProfileExists: false,
    gcpChecking: false,
  };
}

export function formatMoneyShort(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '';
  return Number.isInteger(val) ? `¥${val}` : `¥${Number(val.toFixed(2))}`;
}

export function getUsageDaysText(refDateStr?: string): string {
  if (!refDateStr) return '';
  const ts = Date.parse(refDateStr.replace(' ', 'T'));
  if (Number.isNaN(ts)) return '';
  const days = Math.max(1, Math.floor((Date.now() - ts) / 86400000) + 1);
  return `已用 ${days} 天`;
}

export interface StockInBadgeDisplay {
  tone: 'orange' | 'emerald' | 'amber';
  primaryText: string;
  secondaryText?: string;
}

export function getStockInBadgeDisplay(
  stockInMeta: FormattedStockInTime,
  accountStatus?: string
): StockInBadgeDisplay {
  const isRisk = accountStatus === 'risk';
  const remText = stockInMeta.remainingText || `差${stockInMeta.remainingDays}天`;

  if (stockInMeta.isScanQrWarming) {
    return {
      tone: stockInMeta.isMature ? 'emerald' : 'orange',
      primaryText: stockInMeta.isMature
        ? `✓ 扫码满1月 · ${stockInMeta.ageDays}天`
        : `📱扫码 · ${remText}`,
      secondaryText: stockInMeta.isMature ? undefined : `(已养${stockInMeta.ageDays}天)`,
    };
  }

  if (isRisk) {
    return {
      tone: stockInMeta.isMature ? 'emerald' : 'orange',
      primaryText: stockInMeta.isMature
        ? `重养满7天 · ${stockInMeta.ageDays}天`
        : `🛡️重养 · ${remText}`,
      secondaryText: stockInMeta.isMature ? undefined : `(已养${stockInMeta.ageDays}天)`,
    };
  }

  if (stockInMeta.isMature) {
    return {
      tone: 'emerald',
      primaryText: `✓ 满7天 · ${stockInMeta.ageDays}天`,
      secondaryText: `(${stockInMeta.shortText.split(' ')[0]})`,
    };
  }

  return {
    tone: 'amber',
    primaryText: `⏳ ${remText}`,
    secondaryText: `(已养${stockInMeta.ageDays}天)`,
  };
}

export function formatStockInTime(
  createdAt?: string,
  updatedAt?: string,
  soldAt?: string,
  accountStatus?: string,
  groupName?: string
): FormattedStockInTime {
  const isRisk = accountStatus === 'risk';
  const isScanQrWarming = isScanQrWarmingGroup(groupName);
  const targetDays = isScanQrWarming ? SCAN_QR_WARMING_DAYS : DEFAULT_WARMING_DAYS;
  const targetMs = targetDays * 86400000;

  if (!createdAt || !createdAt.trim()) {
    const emptyBadge = isScanQrWarming
      ? `📱扫码(差${targetDays}天)`
      : isRisk
      ? `🛡️重养(差${targetDays}天)`
      : `差${targetDays}天`;
    return {
      shortText: isScanQrWarming ? '扫码养号起算' : isRisk ? '风控重养起算' : '未记录入库',
      dateOnly: '-',
      ageDays: 0,
      ageBadge: emptyBadge,
      isToday: false,
      targetDays,
      isScanQrWarming,
      isMature: false,
      remainingDays: targetDays,
      remainingHours: targetDays * 24,
      remainingText: `差${targetDays}天`,
      passedHours: 0,
      isMature7d: false,
      remainingTo7d: targetDays,
      fullTitle: isScanQrWarming
        ? `📱 扫码养号账号：已重置为 30 天（1个月）养号观察期（当前 0 天 / 差 ${targetDays} 天）`
        : isRisk
        ? '🛡️ 风控重养账号：养号时间已重新起算（当前 0 天 / 差 7 天）'
        : '未记录入库时间',
    };
  }

  const raw = createdAt.trim();
  const ms = parseAccountTimestampMs(raw);
  if (!ms) {
    const invalidBadge = isScanQrWarming
      ? `📱扫码(差${targetDays}天)`
      : isRisk
      ? `🛡️重养(差${targetDays}天)`
      : `差${targetDays}天`;
    return {
      shortText: raw.slice(0, 16),
      dateOnly: raw.slice(0, 10),
      ageDays: 0,
      ageBadge: invalidBadge,
      isToday: false,
      targetDays,
      isScanQrWarming,
      isMature: false,
      remainingDays: targetDays,
      remainingHours: targetDays * 24,
      remainingText: `差${targetDays}天`,
      passedHours: 0,
      isMature7d: false,
      remainingTo7d: targetDays,
      fullTitle: `🕒 入库时间: ${raw}`,
    };
  }

  const dt = new Date(ms);
  const now = new Date();
  const nowMs = now.getTime();
  const diffMs = Math.max(0, nowMs - ms);

  // 严格精确判断：一小时、一秒都不能提前！只有真实流逝毫秒数 >= 目标毫秒数才算满期！
  const isMature = diffMs >= targetMs;

  const passedTotalHours = Math.floor(diffMs / 3600000);
  const passedDays = Math.floor(passedTotalHours / 24);
  const passedRemHours = passedTotalHours % 24;

  let remainingDays = 0;
  let remainingHours = 0;
  let remainingText = '';

  if (!isMature) {
    const remainMs = targetMs - diffMs;
    // 向上取整计算还差多少小时，只要还差几分钟，也明确算差1小时，绝不提前进位变成养满！
    remainingHours = Math.max(1, Math.ceil(remainMs / 3600000));
    remainingDays = Math.ceil(remainingHours / 24);
    const remDays = Math.floor(remainingHours / 24);
    const remHours = remainingHours % 24;

    if (remDays === 0) {
      // 已经进入第 7 天 / 最后一天（不足 24 小时）：精确显示还差几个小时！
      remainingText = `差${remainingHours}小时`;
    } else if (remHours === 0) {
      remainingText = `差${remDays}天`;
    } else {
      remainingText = `差${remDays}天${remHours}小时`;
    }
  }

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const y = dt.getFullYear();
  const m = pad2(dt.getMonth() + 1);
  const d = pad2(dt.getDate());
  const hh = pad2(dt.getHours());
  const mm = pad2(dt.getMinutes());
  const dateOnly = `${y}-${m}-${d}`;

  let shortText = `${m}-${d} ${hh}:${mm}`;
  const isToday =
    passedTotalHours < 24 &&
    dt.getDate() === now.getDate() &&
    dt.getMonth() === now.getMonth() &&
    y === now.getFullYear();

  if (isToday) {
    shortText = `今天 ${hh}:${mm}`;
  } else if (passedDays === 1) {
    shortText = `昨天 ${hh}:${mm}`;
  } else if (y !== now.getFullYear()) {
    shortText = `${y}-${m}-${d}`;
  }

  const ageBadge = isMature
    ? isScanQrWarming
      ? `扫码满1月(${passedDays}天)`
      : isRisk
      ? `重养满7天(${passedDays}天)`
      : `满7天(${passedDays}天)`
    : remainingText;

  const fullTitle = [
    isScanQrWarming
      ? `📱 扫码养号基准时间: ${raw} (观察期 30天整 / 720小时)`
      : isRisk
      ? `🛡️ 风控重养基准时间: ${raw} (重养观察期 7天整 / 168小时)`
      : `🕒 入库时间: ${raw} (养号观察期 7天整 / 168小时)`,
    isMature
      ? isScanQrWarming
        ? `✅ 扫码养号状态: 已严格满 30 天！(已养 ${passedDays}天${passedRemHours > 0 ? `${passedRemHours}小时` : ''} / 累计 ${passedTotalHours}小时)`
        : isRisk
        ? `✅ 风控重养状态: 已严格满 7 天！(已重养 ${passedDays}天${passedRemHours > 0 ? `${passedRemHours}小时` : ''} / 累计 ${passedTotalHours}小时)`
        : `✅ 养号状态: 已严格满 7 天！(已养 ${passedDays}天${passedRemHours > 0 ? `${passedRemHours}小时` : ''} / 累计 ${passedTotalHours}小时，脱离高危观察期，稳定可出号)`
      : isScanQrWarming
      ? `⏳ 扫码养号状态: 距离满 30 天严格还【${remainingText}】！当前已养 ${passedDays}天${passedRemHours}小时 (${passedTotalHours}小时)，未养满前请勿操作`
      : isRisk
      ? `⏳ 风控重养状态: 距离满 7 天严格还【${remainingText}】！当前已重养 ${passedDays}天${passedRemHours}小时 (${passedTotalHours}小时)，未养满前请勿操作`
      : `⏳ 养号进度: 距离满 7 天严格还【${remainingText}】！当前已养 ${passedDays}天${passedRemHours}小时 (${passedTotalHours}小时)。Google 风控以满 168 小时为准，一小时都不能差，未满前切勿提前出号或登录`,
    updatedAt ? `🔄 最后更新: ${updatedAt}` : '',
    soldAt ? `💰 售出时间: ${soldAt}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    shortText,
    dateOnly,
    ageDays: passedDays,
    ageBadge,
    isToday,
    targetDays,
    isScanQrWarming,
    isMature,
    remainingDays,
    remainingHours,
    remainingText,
    passedHours: passedTotalHours,
    isMature7d: isMature,
    remainingTo7d: remainingDays,
    fullTitle,
  };
}

/**
 * 邮箱脱敏隐藏函数（截图防窥模式）：
 * 遮罩前缀核心信息，保留前 1~2 位与末尾 1~2 位字符及 @ 域名后缀（如 da****08@gmail.com）
 * 方便截图分享给他人时不暴露真实邮箱账号；点击复制仍可复制完整明文。
 */
export function formatMaskedEmail(email?: string): string {
  if (!email || !email.trim()) return '';
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx === -1) {
    if (trimmed.length <= 2) return '••';
    if (trimmed.length <= 4) return `${trimmed.slice(0, 1)}***`;
    return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`;
  }
  const name = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx);
  if (name.length <= 2) {
    return `${name.slice(0, 1)}*${domain}`;
  }
  if (name.length <= 5) {
    return `${name.slice(0, 1)}***${name.slice(-1)}${domain}`;
  }
  return `${name.slice(0, 2)}****${name.slice(-2)}${domain}`;
}

export interface BuyerPlatformPreset {
  id: string;
  name: string;
  icon: string;
  placeholder: string;
  badgeCls: string;
  activeCls: string;
  idleCls: string;
}

export const BUYER_PLATFORM_PRESETS: BuyerPlatformPreset[] = [
  {
    id: 'qq',
    name: 'QQ',
    icon: '🐧',
    placeholder: '输入买家 QQ 号或昵称 (如 12345678)',
    badgeCls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    activeCls: 'bg-sky-500/20 text-sky-200 border-sky-500/50 ring-1 ring-sky-500/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-300 border-slate-700/80 hover:border-sky-500/40 hover:text-sky-300',
  },
  {
    id: 'wechat',
    name: '微信',
    icon: '💬',
    placeholder: '输入买家微信号或微信昵称 (如 wx_buyer)',
    badgeCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    activeCls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50 ring-1 ring-emerald-500/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-300 border-slate-700/80 hover:border-emerald-500/40 hover:text-emerald-300',
  },
  {
    id: 'xianyu',
    name: '闲鱼',
    icon: '🐟',
    placeholder: '输入闲鱼旺旺名 / 买家用户名 / 订单号',
    badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    activeCls: 'bg-amber-500/20 text-amber-200 border-amber-500/50 ring-1 ring-amber-500/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-300 border-slate-700/80 hover:border-amber-500/40 hover:text-amber-300',
  },
  {
    id: 'kawang',
    name: '卡网',
    icon: '💳',
    placeholder: '输入发卡网平台或卡密订单号 (如 自动发卡#8821)',
    badgeCls: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    activeCls: 'bg-purple-500/20 text-purple-200 border-purple-500/50 ring-1 ring-purple-500/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-300 border-slate-700/80 hover:border-purple-500/40 hover:text-purple-300',
  },
  {
    id: 'telegram',
    name: 'TG',
    icon: '✈️',
    placeholder: '输入 Telegram 用户名或 ID (如 @buyer)',
    badgeCls: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    activeCls: 'bg-blue-500/20 text-blue-200 border-blue-500/50 ring-1 ring-blue-500/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-300 border-slate-700/80 hover:border-blue-500/40 hover:text-blue-300',
  },
  {
    id: 'taobao',
    name: '淘宝',
    icon: '🛍️',
    placeholder: '输入淘宝买家旺旺号或订单号',
    badgeCls: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    activeCls: 'bg-orange-500/20 text-orange-200 border-orange-500/50 ring-1 ring-orange-500/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-300 border-slate-700/80 hover:border-orange-500/40 hover:text-orange-300',
  },
  {
    id: 'other',
    name: '其他',
    icon: '🌐',
    placeholder: '输入自定义平台及买家 ID...',
    badgeCls: 'bg-slate-800 text-slate-300 border-slate-700',
    activeCls: 'bg-slate-700 text-slate-100 border-slate-500 ring-1 ring-slate-400/30 font-semibold',
    idleCls: 'bg-slate-900 text-slate-400 border-slate-700/80 hover:border-slate-500 hover:text-slate-200',
  },
];

export function matchBuyerPlatformId(name: string): string | null {
  const s = (name || '').trim().toLowerCase();
  if (s === 'qq' || s === 'qq号') return 'qq';
  if (s === '微信' || s === '微信号' || s === 'wechat' || s === 'wx') return 'wechat';
  if (s === '闲鱼' || s === '咸鱼' || s === 'xianyu' || s === 'xy') return 'xianyu';
  if (s === '卡网' || s === '发卡' || s === '发卡网' || s === '自动发卡' || s === 'kawang') return 'kawang';
  if (s === 'tg' || s === 'telegram' || s === '电报') return 'telegram';
  if (s === '淘宝' || s === 'taobao' || s === 'tb') return 'taobao';
  if (s === '其他' || s === 'other') return 'other';
  return null;
}

export function parseBuyerInfo(raw?: string | null): {
  platformId: string | null;
  platformName: string;
  buyerId: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { platformId: null, platformName: '', buyerId: '' };
  }

  // 1. Bracket format: [QQ] 123456 or 【闲鱼】小张
  const bracketMatch = trimmed.match(/^[\[【]([^\]】]+)[\]】]\s*[:：\s#@\-]*(.*)$/);
  if (bracketMatch) {
    const pName = bracketMatch[1].trim();
    const id = bracketMatch[2].trim();
    const pid = matchBuyerPlatformId(pName);
    const standardName = pid
      ? BUYER_PLATFORM_PRESETS.find((p) => p.id === pid)?.name || pName
      : pName;
    return {
      platformId: pid,
      platformName: standardName,
      buyerId: id,
    };
  }

  // 2. Colon / separator format: "QQ: 123456", "闲鱼: 小张", "微信-123", "TG @buyer"
  const sepMatch = trimmed.match(/^([a-zA-Z\u4e00-\u9fa5]+)\s*[:：#@\-]\s*(.*)$/);
  if (sepMatch) {
    const pName = sepMatch[1].trim();
    const id = sepMatch[2].trim();
    const pid = matchBuyerPlatformId(pName);
    if (pid) {
      const standardName = BUYER_PLATFORM_PRESETS.find((p) => p.id === pid)?.name || pName;
      return {
        platformId: pid,
        platformName: standardName,
        buyerId: id,
      };
    }
    if (pName.length <= 6) {
      return {
        platformId: 'other',
        platformName: pName,
        buyerId: id,
      };
    }
  }

  // 3. Standalone platform name: "QQ", "闲鱼", "卡网", "微信"
  const pid = matchBuyerPlatformId(trimmed);
  if (pid) {
    const standardName = BUYER_PLATFORM_PRESETS.find((p) => p.id === pid)?.name || trimmed;
    return {
      platformId: pid,
      platformName: standardName,
      buyerId: '',
    };
  }

  // 4. Default: pure buyer ID without recognized platform prefix
  return {
    platformId: null,
    platformName: '',
    buyerId: trimmed,
  };
}

export function formatBuyerInfo(platformName: string, buyerId: string): string {
  const p = platformName.trim();
  const id = buyerId.trim();
  if (!p && !id) return '';
  if (!p) return id;
  if (!id) return p;
  return `${p}: ${id}`;
}

export function getBuyerBadgeMeta(buyerInfo?: string | null): {
  platformId: string | null;
  platformName: string;
  buyerId: string;
  icon: string;
  label: string;
  badgeCls: string;
} {
  const parsed = parseBuyerInfo(buyerInfo);
  if (!parsed.platformId && !parsed.buyerId) {
    return {
      platformId: null,
      platformName: '',
      buyerId: '',
      icon: '🏷️',
      label: '',
      badgeCls: 'bg-slate-800 text-slate-400 border-slate-700',
    };
  }

  const preset = parsed.platformId
    ? BUYER_PLATFORM_PRESETS.find((p) => p.id === parsed.platformId)
    : null;

  if (preset) {
    return {
      ...parsed,
      icon: preset.icon,
      label: preset.name,
      badgeCls: preset.badgeCls,
    };
  }

  return {
    ...parsed,
    icon: parsed.platformName ? '🌐' : '🏷️',
    label: parsed.platformName || '买家',
    badgeCls: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
  };
}

// ---------------------------------------------------------------------------
// 烤串导出格式解析、顾客说明与发货卡片生成
// ---------------------------------------------------------------------------

export interface ExportFieldMeta {
  key: string;
  name: string;
  shortName: string;
  customerDesc: string;
  icon: string;
}

export const EXPORT_FIELD_META_MAP: Record<string, ExportFieldMeta> = {
  email: {
    key: 'email',
    name: '账号',
    shortName: '账号',
    customerDesc: '账号',
    icon: '📧',
  },
  password: {
    key: 'password',
    name: '密码',
    shortName: '密码',
    customerDesc: '密码',
    icon: '🔑',
  },
  recoveryemail: {
    key: 'recoveryEmail',
    name: '辅邮',
    shortName: '辅邮',
    customerDesc: '辅邮（验证选确认辅邮填入）',
    icon: '📮',
  },
  recoverypassword: {
    key: 'recoveryPassword',
    name: '辅邮密码',
    shortName: '辅邮密码',
    customerDesc: '辅邮密码',
    icon: '🔐',
  },
  twofasecret: {
    key: 'twoFaSecret',
    name: '2FA秘钥',
    shortName: '2FA秘钥',
    customerDesc: '2FA秘钥（2fa.live 换动态码）',
    icon: '🛡️',
  },
  '2fa': {
    key: '2fa',
    name: '2FA秘钥',
    shortName: '2FA秘钥',
    customerDesc: '2FA秘钥（2fa.live 换动态码）',
    icon: '🛡️',
  },
  totp: {
    key: 'totp',
    name: '动态码',
    shortName: '动态码',
    customerDesc: '当前6位动态码',
    icon: '⏱️',
  },
  regyear: {
    key: 'regYear',
    name: '年份',
    shortName: '年份',
    customerDesc: '注册年份',
    icon: '📅',
  },
  region: {
    key: 'region',
    name: '地区',
    shortName: '地区',
    customerDesc: '注册地区',
    icon: '🌍',
  },
  platform: {
    key: 'platform',
    name: '平台',
    shortName: '平台',
    customerDesc: '平台',
    icon: '🌐',
  },
  rttoken: {
    key: 'rtToken',
    name: 'RT令牌',
    shortName: 'RT令牌',
    customerDesc: 'RT令牌',
    icon: '🎟️',
  },
  agyjson: {
    key: 'agyJson',
    name: 'Magpie/agy JSON',
    shortName: 'Magpie JSON',
    customerDesc: 'agy/Magpie 导入 JSON（直接粘贴到 Magpie 导入框）',
    icon: '📦',
  },
  magpiejson: {
    key: 'magpieJson',
    name: 'Magpie/agy JSON',
    shortName: 'Magpie JSON',
    customerDesc: 'agy/Magpie 导入 JSON（直接粘贴到 Magpie 导入框）',
    icon: '📦',
  },
  openaiplan: {
    key: 'openaiPlan',
    name: '套餐',
    shortName: '套餐',
    customerDesc: '套餐',
    icon: '✨',
  },
  notes: {
    key: 'notes',
    name: '备注',
    shortName: '备注',
    customerDesc: '备注',
    icon: '📝',
  },
};

export interface ExtractedSegment {
  placeholder: string;
  fieldKey: string;
  meta: ExportFieldMeta;
}

export interface TemplatePreset {
  label: string;
  value: string;
}

export const EXPORT_TEMPLATE_PRESETS: TemplatePreset[] = [
  { label: '账号----密码----2FA', value: '{email}----{password}----{twoFaSecret}' },
  {
    label: '出号: 账号----密码----2FA----买家----售价',
    value: '{email}----{password}----{twoFaSecret}----{buyerInfo}----{salePrice}',
  },
  {
    label: '账号----密码----辅助邮箱----2FA',
    value: '{email}----{password}----{recoveryEmail}----{twoFaSecret}',
  },
  {
    label: '账号|密码|辅邮|2FA|年份|地区',
    value: '{email}|{password}|{recoveryEmail}|{twoFaSecret}|{regYear}|{region}',
  },
  {
    label: '账号----密码----2FA----来源----备注',
    value: '{email}----{password}----{twoFaSecret}----{source}----{notes}',
  },
  {
    label: 'Google: 账号----密码----2FA----RT_Token',
    value: '{email}----{password}----{twoFaSecret}----{rtToken}',
  },
  {
    label: 'Magpie / agy 导入 JSON',
    value: '{agyJson}',
  },
  {
    label: 'ChatGPT: 账号----密码----2FA----套餐----API_Key',
    value: '{email}----{password}----{twoFaSecret}----{openaiPlan}----{openaiApiKey}',
  },
  {
    label: 'ChatGPT: 账号----密码----AccessToken',
    value: '{email}----{password}----{openaiAccessToken}',
  },
];

/**
 * 分析导出的模版，提取出各段占位符及其人类可读含义
 */
export function parseExportTemplateSegments(template: string): {
  delimiter: string;
  segments: ExtractedSegment[];
} {
  let delimiter = '----';
  if (template.includes('----')) delimiter = '----';
  else if (template.includes('|')) delimiter = '|';
  else if (template.includes('\t')) delimiter = '\\t';
  else if (template.includes('::')) delimiter = '::';
  else if (template.includes(',')) delimiter = ',';
  else if (template.includes(' ')) delimiter = ' ';

  const matches = Array.from(template.matchAll(/\{([a-zA-Z0-9_]+)\}/g));
  const segments: ExtractedSegment[] = [];

  for (const m of matches) {
    const rawKey = m[1].toLowerCase();
    const meta = EXPORT_FIELD_META_MAP[rawKey] || {
      key: m[1],
      name: m[1],
      shortName: m[1],
      customerDesc: m[1],
      icon: '🔹',
    };
    segments.push({
      placeholder: m[0],
      fieldKey: m[1],
      meta,
    });
  }

  return { delimiter, segments };
}

/**
 * 获取极简单行格式（例如：格式：账号----密码----辅邮----2FA秘钥）
 */
export function getExportTemplateOneLiner(template: string): string {
  const { delimiter, segments } = parseExportTemplateSegments(template);
  if (segments.length === 0) return template;
  return `格式：${segments.map((s) => s.meta.shortName).join(delimiter)}`;
}

/**
 * 生成发给顾客的极简格式说明（绝无废话，一眼看懂每段代表什么）
 */
export function getExportTemplateExplanation(template: string): string {
  const { delimiter, segments } = parseExportTemplateSegments(template);
  if (segments.length === 0) return template;

  const header = `格式：${segments.map((s) => s.meta.shortName).join(delimiter)}`;
  const lines: string[] = [header];

  const nums = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
  segments.forEach((seg, idx) => {
    const prefix = nums[idx] || `${idx + 1}.`;
    lines.push(`${prefix} ${seg.meta.customerDesc}`);
  });

  return lines.join('\n');
}

/**
 * 格式化多账号出号/导出卡密文本：
 * - 单账号保持原样输出
 * - 多账号支持空行、序号+空行、分割线、紧凑模式
 */
export function formatMultiAccountExportLines(
  lines: string[],
  style: MultiAccountSeparatorStyle = 'blank_line'
): string {
  if (!lines || lines.length === 0) return '';
  if (lines.length === 1) return lines[0];

  switch (style) {
    case 'compact':
      return lines.join('\n');
    case 'numbered_blank':
      return lines.map((line, i) => `【账号 ${i + 1}】\n${line}`).join('\n\n');
    case 'divider':
      return lines.join('\n────────────────\n');
    case 'blank_line':
    default:
      return lines.join('\n\n');
  }
}

/**
 * 生成发给买家的交付文本（账号卡密 + 极简格式对照，无废话）
 */
export function generateCustomerDeliveryCard(
  cardText: string,
  template: string
): string {
  const { delimiter, segments } = parseExportTemplateSegments(template);
  const card = cardText.trim();
  if (!card) return '';

  const formatLine = `格式：${segments.map((s) => s.meta.shortName).join(delimiter)}`;

  const tips: string[] = [];
  const lowerTpl = template.toLowerCase();
  if (lowerTpl.includes('recovery')) {
    tips.push('遇验证直接填辅邮');
  }
  if (lowerTpl.includes('2fa')) {
    tips.push('2FA验证码在 2fa.live 粘贴秘钥获取');
  }

  const tipLine = tips.length > 0 ? `（${tips.join('；')}）` : '';
  const isMultiAccount = card.includes('\n');
  const outLines: string[] = [card, ''];
  if (isMultiAccount) {
    outLines.push('────────────────');
  }
  outLines.push(formatLine);
  if (tipLine) {
    outLines.push(tipLine);
  }
  return outLines.join('\n');
}

function findJsonStringRecursive(
  node: unknown,
  orderedKeys: string[],
  predicate?: (val: string) => boolean
): string {
  if (!node || typeof node !== 'object') return '';
  const searchKey = (cur: unknown, keyLower: string): string => {
    if (!cur || typeof cur !== 'object') return '';
    if (Array.isArray(cur)) {
      for (const item of cur) {
        const hit = searchKey(item, keyLower);
        if (hit) return hit;
      }
      return '';
    }
    const rec = cur as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      const val = rec[k];
      if (k.toLowerCase() === keyLower && typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed && (!predicate || predicate(trimmed))) {
          return trimmed;
        }
      }
    }
    for (const k of Object.keys(rec)) {
      const val = rec[k];
      if (val && typeof val === 'object') {
        const hit = searchKey(val, keyLower);
        if (hit) return hit;
      }
    }
    return '';
  };

  for (const key of orderedKeys) {
    const hit = searchKey(node, key.toLowerCase());
    if (hit) return hit;
  }
  return '';
}

export function buildAgyTokenJson(
  rtToken?: string,
  rtJson?: string,
  email?: string,
  pretty = true
): string {
  let token = (rtToken || '').trim();
  let resolvedEmail = (email || '').trim();

  if ((!token || !resolvedEmail) && rtJson && rtJson.trim()) {
    const raw = rtJson.trim();
    if (!raw.startsWith('{') && !raw.startsWith('[')) {
      if (!token && raw.startsWith('1//') && !/\s/.test(raw)) {
        token = raw;
      }
    } else {
      try {
        const parsed = JSON.parse(raw);
        if (!token) {
          token = findJsonStringRecursive(parsed, [
            'refresh_token',
            'refreshtoken',
            'oauth_refresh_token',
            'rt',
            'rt_token',
            'rttoken',
          ]);
        }
        if (!resolvedEmail) {
          resolvedEmail = findJsonStringRecursive(parsed, [
            'id_token_email',
            'idtokenemail',
            'email',
            'google_email',
            'googleemail',
            'gmail',
            'user_email',
            'useremail',
          ]);
        }
      } catch {
        // Ignore malformed rtJson when building agy payload
      }
    }
  }

  if (!token) return '';

  const payload = resolvedEmail
    ? {
        token: {
          refresh_token: token,
        },
        id_token_email: resolvedEmail,
      }
    : {
        token: {
          refresh_token: token,
        },
      };

  return JSON.stringify(payload, null, pretty ? 2 : undefined);
}

export function extractBackupCodesClient(rawText: string): string[] {
  if (!rawText || !rawText.trim()) return [];
  const seen = new Set<string>();
  const codes: string[] = [];
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const usedRegex = /(?:\bUSED\b|已使用|(?<![\u4e00-\u9fff])已用)/i;
  const dateRegex =
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+(?:19|20)\d{2}\b|\b(?:19|20)\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?\b/gi;
  const gluedRegex = /(?<!\d)(\d{4})[ \t]+(\d{4})(\d{4})[ \t]+(\d{4})(?!\d)/g;

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    line = line.replace(dateRegex, ' ');
    for (let pass = 0; pass < 5 && gluedRegex.test(line); pass++) {
      gluedRegex.lastIndex = 0;
      line = line.replace(gluedRegex, '$1 $2 $3 $4');
    }
    gluedRegex.lastIndex = 0;

    let searchPos = 0;
    const codeRegex = /(?<!\d)(\d{4})[ \t-]?(\d{4})(?!\d)/g;
    while (searchPos < line.length) {
      codeRegex.lastIndex = searchPos;
      const match = codeRegex.exec(line);
      if (!match) break;
      const matchIndex = match.index;
      const p1 = match[1];
      const p2 = match[2];
      const compact = p1 + p2;
      const endIdx = matchIndex + match[0].length;
      if (/^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(compact)) {
        searchPos = Math.max(searchPos + 1, matchIndex + p1.length);
        continue;
      }
      const prevChar = matchIndex > 0 ? line[matchIndex - 1] : '';
      const nextChar = endIdx < line.length ? line[endIdx] : '';
      if (prevChar === '-' || prevChar === '+' || nextChar === '-') {
        searchPos = Math.max(searchPos + 1, endIdx);
        continue;
      }
      searchPos = endIdx;
      const nextRegex = /(?<!\d)(\d{4})[ \t-]?(\d{4})(?!\d)/g;
      nextRegex.lastIndex = endIdx;
      const nextMatch = nextRegex.exec(line);
      const sliceEnd = nextMatch ? nextMatch.index : line.length;
      if (usedRegex.test(line.slice(endIdx, sliceEnd))) {
        continue;
      }
      const formatted = `${p1} ${p2}`;
      if (!seen.has(formatted)) {
        seen.add(formatted);
        codes.push(formatted);
      }
    }
  }

  if (codes.length > 10) {
    const parts = codes.map((c) => c.split(' '));
    const filtered = codes.filter((c, i) => {
      const [x, y] = parts[i];
      if (!x || !y) return true;
      let hasLeft = false;
      let hasRight = false;
      for (let j = 0; j < codes.length; j++) {
        if (j === i) continue;
        if (parts[j][1] === x) hasLeft = true;
        if (parts[j][0] === y) hasRight = true;
        if (hasLeft && hasRight) break;
      }
      return !(hasLeft && hasRight);
    });
    if (filtered.length >= 4 && filtered.length < codes.length) {
      return filtered;
    }
  }

  return codes;
}
