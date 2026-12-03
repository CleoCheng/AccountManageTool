import {
  AccountDto,
  ChatGptCapFilter,
  ChatGptCapFilterValue,
  GoogleCapFilter,
  GoogleCapFilterValue,
  GroupFilter,
  HealthFilter,
  HealthFilterValue,
  InventoryBucket,
  InventoryFilter,
  SecurityFilter,
  SecurityFilterValue,
  SubscriptionFilter,
  SubscriptionPlanPreset,
} from '../types';
import {
  getEffectiveGroup,
  getSubscriptionPlanMeta,
  isAccountIssueStatus,
  isAccountWarmingMature,
  isGcpIssueStatus,
  isRegionUnsupportedAccount,
  isValidationRequiredAccount,
  normalizePlatformClient,
} from '../types/helpers';

export interface FilterChipOption<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
}

export const SECURITY_FILTER_OPTIONS: FilterChipOption<SecurityFilterValue>[] = [
  { id: 'unmodified', label: '未改安全', shortLabel: '未改密保' },
  { id: 'partial', label: '部分改密', shortLabel: '部分改密' },
  { id: 'secured', label: '已全改安全', shortLabel: '已全改安全' },
];

export const HEALTH_FILTER_OPTIONS: FilterChipOption<HealthFilterValue>[] = [
  { id: 'normal', label: '正常无异常', shortLabel: '账号正常' },
  { id: 'any_issue', label: '存在异常(任意)', shortLabel: '存在异常' },
  { id: 'risk', label: '🛡️ 风控需验证', shortLabel: '🛡️ 风控验证' },
  { id: 'banned', label: '已封号', shortLabel: '已封号' },
  { id: 'stolen', label: '被盗/需找回', shortLabel: '被盗找回' },
  { id: 'game_issue', label: '游戏封号/异常', shortLabel: '游戏异常' },
];

export const GOOGLE_CAP_FILTER_OPTIONS: FilterChipOption<GoogleCapFilterValue>[] = [
  { id: 'rt_valid_200', label: 'RT有效 + GCP正常/试用', shortLabel: 'RT+GCP可用' },
  { id: 'gcp_trial_300', label: '$300 赠金试用号', shortLabel: '$300试用' },
  { id: 'rt_valid', label: '已提取有效 RT', shortLabel: 'RT有效' },
  { id: 'pending_403_test', label: '待提取 RT 测 403', shortLabel: '待测403' },
  { id: 'validation_required', label: '📱 需扫码/手机验证', shortLabel: '📱 扫码验证' },
  { id: 'region_unsupported', label: '🌍 地区不支持反重力', shortLabel: '🌍 地区不支持' },
  { id: 'restricted_403', label: '403受限 / GCP异常', shortLabel: '403/GCP异常' },
  { id: 'timeout', label: '检测超时 / 需复测', shortLabel: '超时需复测' },
  { id: 'no_rt', label: '未提取 RT', shortLabel: '未提RT' },
];

export const CHATGPT_CAP_FILTER_OPTIONS: FilterChipOption<ChatGptCapFilterValue>[] = [
  { id: 'has_token', label: '已录入 Token / SessionKey', shortLabel: '有Token' },
  { id: 'has_apikey', label: '已录入 sk- / sk-ant- Key', shortLabel: '有API Key' },
  { id: 'plus', label: 'ChatGPT Plus', shortLabel: 'Plus' },
  { id: 'pro', label: 'ChatGPT Pro / Claude Pro', shortLabel: 'Pro' },
  { id: 'max', label: 'Claude Max (5x/20x)', shortLabel: 'Max' },
  { id: 'team', label: 'Team 团队套餐', shortLabel: 'Team' },
  { id: 'free', label: 'Free 免费账号', shortLabel: 'Free' },
  { id: 'banned', label: '已封号 / 停用', shortLabel: 'AI封号' },
];

export interface SubscriptionCountsSummary {
  totalWithSub: number;
  pixelCount: number;
  jioCount: number;
  studentCount: number;
  ultraCount: number;
  googleOneCount: number;
  noSubCount: number;
}

export interface CustomSubscriptionSummaryOption {
  key: string;
  label: string;
  shortLabel: string;
  icon?: string;
  count: number;
}

export function buildSubscriptionFilterOptions(
  subscriptionCounts?: SubscriptionCountsSummary,
  customSubscriptionOptions?: CustomSubscriptionSummaryOption[]
): Array<{ id: string; label: string; count?: number }> {
  const builtIn: Array<{ id: string; label: string; count?: number }> = [
    { id: 'has_sub', label: '⭐ 全部有订阅', count: subscriptionCounts?.totalWithSub ?? 0 },
    { id: 'no_sub', label: '📭 无订阅', count: subscriptionCounts?.noSubCount ?? 0 },
    { id: 'pixel_any', label: '📱 Pixel 任意', count: subscriptionCounts?.pixelCount ?? 0 },
    { id: 'pixel_6m', label: '📱 Pixel 6月' },
    { id: 'pixel_12m', label: '📱 Pixel 12月' },
    { id: 'pixel_24m', label: '📱 Pixel 24月' },
    { id: 'jio_18m', label: '🇮🇳 Jio 18月', count: subscriptionCounts?.jioCount ?? 0 },
    { id: 'student_12m', label: '🎓 学生 12月', count: subscriptionCounts?.studentCount ?? 0 },
    { id: 'ultra', label: '👑 Ultra', count: subscriptionCounts?.ultraCount ?? 0 },
    { id: 'google_one', label: '☁️ Google One', count: subscriptionCounts?.googleOneCount ?? 0 },
  ];

  const custom = (customSubscriptionOptions || []).map((opt) => ({
    id: opt.key,
    label: `${opt.icon || '⭐'} ${opt.label}`,
    count: opt.count,
  }));

  return [...builtIn, ...custom];
}

/**
 * Toggle a single option value in a multi-select filter array.
 */
export function toggleFilterValue<T>(current: readonly T[], value: T): T[] {
  return current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
}

/**
 * Classify an account into its mutually exclusive inventory bucket.
 * Accounts under the risk-control warming observation period (un-mature)
 * automatically belong to 'warming' (风控养号组), and once the warming
 * period has passed, automatically graduate into 'in_stock' (待售库存组)!
 */
export function getAccountInventoryBucket(
  acc: Pick<AccountDto, 'saleStatus' | 'accountStatus' | 'createdAt' | 'groupName'>
): InventoryBucket {
  const isFatal = acc.accountStatus === 'banned' || acc.accountStatus === 'stolen';
  if (acc.saleStatus === 'sold') return 'sold';
  if (acc.saleStatus === 'disabled' || isFatal) return 'off_shelf';
  if (acc.saleStatus === 'self_use') return 'self_use';

  // If the account has not yet passed its risk-control warming observation period
  // (under 7 days for regular accounts, or under 30 days for 扫码养号):
  // It automatically belongs to 'warming' (风控养号组).
  // As soon as the risk period passes (isAccountWarmingMature is true),
  // it automatically graduates into 'in_stock' (待售库存组)!
  if (!isAccountWarmingMature(acc)) {
    return 'warming';
  }

  return 'in_stock';
}

export function matchesInventoryFilter(
  acc: Pick<AccountDto, 'saleStatus' | 'accountStatus' | 'createdAt' | 'groupName'>,
  inventoryFilter: InventoryFilter
): boolean {
  if (inventoryFilter.length === 0) return true;
  return inventoryFilter.includes(getAccountInventoryBucket(acc));
}

export function matchesGroupFilter(
  acc: Pick<AccountDto, 'groupName'>,
  groupFilter: GroupFilter
): boolean {
  if (groupFilter.length === 0) return true;
  const g = getEffectiveGroup(acc);
  return groupFilter.some((target) => {
    if (target === '_ungrouped' || target === '__ungrouped__') return !g;
    return g === target;
  });
}

export function matchesSecurityFilter(
  acc: Pick<AccountDto, 'securityStatus' | 'saleStatus'>,
  securityFilter: SecurityFilter
): boolean {
  if (securityFilter.length === 0) return true;
  return securityFilter.some((sec) => {
    if (sec === 'unmodified') return acc.securityStatus === 'unmodified' && acc.saleStatus !== 'sold';
    return acc.securityStatus === sec;
  });
}

export function matchesHealthFilter(
  acc: Pick<AccountDto, 'accountStatus'>,
  healthFilter: HealthFilter
): boolean {
  if (healthFilter.length === 0) return true;
  const hasIssue = isAccountIssueStatus(acc.accountStatus);
  return healthFilter.some((h) => {
    if (h === 'normal') return !hasIssue;
    if (h === 'any_issue' || (h as string) === 'issue') return hasIssue;
    return acc.accountStatus === h;
  });
}

export function matchesGoogleCapFilter(
  acc: AccountDto,
  googleCapFilter: GoogleCapFilter
): boolean {
  if (googleCapFilter.length === 0) return true;
  const normP = normalizePlatformClient(acc.platform);
  if (normP === 'chatgpt' || normP === 'claude') return false;
  return googleCapFilter.some((cap) => {
    switch (cap) {
      case 'rt_valid_200':
        return acc.rtStatus === 'valid' && (acc.gcpStatus === 'normal' || acc.gcpStatus === 'trial_300');
      case 'gcp_trial_300':
        return acc.gcpStatus === 'trial_300';
      case 'rt_valid':
        return acc.rtStatus === 'valid';
      case 'pending_403_test':
        return acc.gcpStatus === 'console_only';
      case 'validation_required':
        return isValidationRequiredAccount(acc);
      case 'region_unsupported':
        return isRegionUnsupportedAccount(acc);
      case 'restricted_403':
        return acc.rtStatus === 'banned' || isGcpIssueStatus(acc.gcpStatus);
      case 'timeout':
        return acc.gcpStatus === 'timeout';
      case 'no_rt':
        return !acc.rtToken && !acc.rtJson && acc.rtStatus === 'none';
      default:
        return false;
    }
  });
}

export function matchesChatGptCapFilter(
  acc: AccountDto,
  chatGptCapFilter: ChatGptCapFilter
): boolean {
  if (chatGptCapFilter.length === 0) return true;
  const normP = normalizePlatformClient(acc.platform);
  if (normP !== 'chatgpt' && normP !== 'claude') return false;
  return chatGptCapFilter.some((cap) => {
    switch (cap) {
      case 'plus':
      case 'pro':
      case 'max':
      case 'team':
        return acc.openaiPlan === cap;
      case 'free':
        return (acc.openaiPlan || 'free') === 'free';
      case 'banned':
        return acc.openaiPlan === 'banned' || acc.accountStatus === 'banned';
      case 'has_apikey':
        return Boolean(acc.openaiApiKey);
      case 'has_token':
        return Boolean(acc.openaiAccessToken);
      default:
        return false;
    }
  });
}

export function matchesSubscriptionFilter(
  acc: Pick<AccountDto, 'subscriptionPlan'>,
  subscriptionFilter: SubscriptionFilter,
  mergedCustomSubscriptions: SubscriptionPlanPreset[]
): boolean {
  if (subscriptionFilter.length === 0) return true;
  const plan = (acc.subscriptionPlan || '').trim();
  const isEmptyPlan = !plan || plan === 'none' || plan === '无' || plan === '无订阅';
  const meta = isEmptyPlan ? null : getSubscriptionPlanMeta(plan, mergedCustomSubscriptions);

  return subscriptionFilter.some((target) => {
    if (target === 'has_sub') return !isEmptyPlan;
    if (target === 'no_sub') return isEmptyPlan;
    if (target === 'pixel_any') {
      return Boolean(meta?.key.startsWith('pixel_') || plan.toLowerCase().includes('pixel'));
    }
    const targetLower = target.toLowerCase();
    return Boolean(
      (meta && meta.key.toLowerCase() === targetLower) ||
      (meta && meta.label.toLowerCase() === targetLower) ||
      plan.toLowerCase() === targetLower
    );
  });
}
