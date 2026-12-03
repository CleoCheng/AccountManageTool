import {
  AccountDto,
  SortOption,
  SubscriptionPlanPreset,
  getEffectiveGroup,
  getSubscriptionPlanMeta,
  isGcpIssueStatus,
  parseAccountTimestampMs,
} from '../types';

export interface SortOptionMeta {
  id: SortOption;
  label: string;
  shortLabel: string;
  tableBadge: string;
  description: string;
  reverseId?: SortOption;
}

export interface SortCategoryGroup {
  id: string;
  title: string;
  icon: string;
  options: SortOptionMeta[];
}

export const SORT_CATEGORIES: SortCategoryGroup[] = [
  {
    id: 'email_time',
    title: '邮箱账号与时间',
    icon: '📧',
    options: [
      {
        id: 'newest',
        label: '最新入库 ↓',
        shortLabel: '最新入库↓',
        tableBadge: '↓最新',
        description: '按入库时间从新到旧排序（默认）',
        reverseId: 'oldest',
      },
      {
        id: 'oldest',
        label: '最早入库 ↑',
        shortLabel: '最早入库↑',
        tableBadge: '↑最早',
        description: '按入库时间从早到晚排序（先进先出）',
        reverseId: 'newest',
      },
      {
        id: 'email_asc',
        label: '邮箱账号 A→Z',
        shortLabel: '邮箱A→Z',
        tableBadge: 'A→Z',
        description: '按邮箱账号字母正序排列（0-9, A→Z）',
        reverseId: 'email_desc',
      },
      {
        id: 'email_desc',
        label: '邮箱账号 Z→A',
        shortLabel: '邮箱Z→A',
        tableBadge: 'Z→A',
        description: '按邮箱账号字母倒序排列（Z→A）',
        reverseId: 'email_asc',
      },
      {
        id: 'email_domain_asc',
        label: '邮箱域名后缀 @',
        shortLabel: '按邮箱域名',
        tableBadge: '@域名',
        description: '按邮箱域名（@gmail / @outlook / 自定义域名）聚集排序',
      },
      {
        id: 'updated_desc',
        label: '最近更新 ↓',
        shortLabel: '最近更新↓',
        tableBadge: '↓更新',
        description: '按最近一次修改资料、测活或变更状态时间排序',
      },
    ],
  },
  {
    id: 'age_group',
    title: '号龄与分组归类',
    icon: '📁',
    options: [
      {
        id: 'reg_year_asc',
        label: '注册最早 ↑(老号)',
        shortLabel: '老号优先↑',
        tableBadge: '↑老号',
        description: '按注册年份从早到晚（2015→2026），无年份置底',
        reverseId: 'reg_year_desc',
      },
      {
        id: 'reg_year_desc',
        label: '注册最新 ↓(新号)',
        shortLabel: '新年号↓',
        tableBadge: '↓新年号',
        description: '按注册年份从新到旧（2026→2015），无年份置底',
        reverseId: 'reg_year_asc',
      },
      {
        id: 'sold_desc',
        label: '最近售出时间 ↓',
        shortLabel: '最近售出↓',
        tableBadge: '↓售出',
        description: '已登记售出时间的账号优先按售出时间倒序排列',
      },
      {
        id: 'group_asc',
        label: '按分组名称归类',
        shortLabel: '按分组',
        tableBadge: '分组',
        description: '按分组名称聚集归类排列，未分组置底',
      },
      {
        id: 'batch_asc',
        label: '按来源 / 批次',
        shortLabel: '按来源',
        tableBadge: '来源',
        description: '按来源渠道或批次标签聚集归类，空值置底',
      },
      {
        id: 'region_asc',
        label: '按国家 / 地区',
        shortLabel: '按地区',
        tableBadge: '地区',
        description: '按注册地区（US/JP/UK 等）归类排列，未填置底',
      },
    ],
  },
  {
    id: 'warmup',
    title: '养号与浏览器活跃',
    icon: '🌐',
    options: [
      {
        id: 'running_first',
        label: '运行中窗口置顶',
        shortLabel: '运行中置顶',
        tableBadge: '●运行中',
        description: '当前已启动隔离指纹浏览器的账号排在最前',
      },
      {
        id: 'recent_open',
        label: '最近打开窗口 ↓',
        shortLabel: '最近打开↓',
        tableBadge: '↓打开',
        description: '按最后启动隔离浏览器时间从近到远排列',
        reverseId: 'least_recent_open',
      },
      {
        id: 'least_recent_open',
        label: '最久未登 ↑(防掉活)',
        shortLabel: '最久未登↑',
        tableBadge: '↑未登',
        description: '优先找出最久没开窗养号的账号（按上次打开/入库时间从远到近）',
        reverseId: 'recent_open',
      },
      {
        id: 'open_count_desc',
        label: '开窗次数最多 ↓',
        shortLabel: '开窗最多↓',
        tableBadge: '↓次数',
        description: '按隔离浏览器累计打开次数从多到少排列',
        reverseId: 'open_count_asc',
      },
      {
        id: 'open_count_asc',
        label: '开窗次数最少 ↑',
        shortLabel: '开窗最少↑',
        tableBadge: '↑次数',
        description: '按隔离浏览器累计打开次数从少到多排列，方便关照新号',
        reverseId: 'open_count_desc',
      },
    ],
  },
  {
    id: 'finance',
    title: '价格与利润',
    icon: '💰',
    options: [
      {
        id: 'cost_desc',
        label: '进价高到低 ↓',
        shortLabel: '进价↓',
        tableBadge: '进价↓',
        description: '按采购成本从高到低排列，未填进价置底',
        reverseId: 'cost_asc',
      },
      {
        id: 'cost_asc',
        label: '进价低到高 ↑',
        shortLabel: '进价↑',
        tableBadge: '进价↑',
        description: '按采购成本从低到高排列，未填进价置底',
        reverseId: 'cost_desc',
      },
      {
        id: 'sale_desc',
        label: '售价高到低 ↓',
        shortLabel: '售价↓',
        tableBadge: '售价↓',
        description: '按标价/成交售价从高到低排列，未填售价置底',
        reverseId: 'sale_asc',
      },
      {
        id: 'sale_asc',
        label: '售价低到高 ↑',
        shortLabel: '售价↑',
        tableBadge: '售价↑',
        description: '按标价/成交售价从低到高排列，未填售价置底',
        reverseId: 'sale_desc',
      },
      {
        id: 'profit_desc',
        label: '单号净利高到低 ↓',
        shortLabel: '净利↓',
        tableBadge: '净利↓',
        description: '按（售价 − 进价）单号毛利从高到低排列，缺价置底',
      },
    ],
  },
  {
    id: 'asset_security',
    title: 'AI 权益 / 健康 / 安全',
    icon: '⚡',
    options: [
      {
        id: 'rt_gcp_tier',
        label: 'RT & GCP 质量 ↓',
        shortLabel: 'RT/GCP↓',
        tableBadge: '↓质量',
        description: 'RT有效+$300试用 > RT有效+正常 > 待测 > 未测 > 403/受限',
      },
      {
        id: 'ai_plan_desc',
        label: 'AI 订阅等级 ↓',
        shortLabel: 'AI等级↓',
        tableBadge: '↓套餐',
        description: '按 Ultra / Claude Max / Pro / Team / Plus / Pixel / Free 等级排序',
      },
      {
        id: 'plan_expire_asc',
        label: '临近到期优先 ↑',
        shortLabel: '临近到期↑',
        tableBadge: '↑到期',
        description: '按 AI 套餐或 GCP 试用期到期日从近到远排序，方便续费清仓',
      },
      {
        id: 'twofa_first',
        label: '有 2FA 密钥优先',
        shortLabel: '2FA优先',
        tableBadge: '★有2FA',
        description: '已绑定 2FA 动态验证密钥的账号排在最前',
      },
      {
        id: 'health_issue_first',
        label: '风控异常置顶 ⚠️',
        shortLabel: '异常置顶',
        tableBadge: '⚠异常',
        description: '风控需验证、游戏异常、被盗、封号及 403 账号排最前优先处理',
        reverseId: 'health_normal_first',
      },
      {
        id: 'health_normal_first',
        label: '正常可用优先 ✅',
        shortLabel: '正常优先',
        tableBadge: '✓正常',
        description: '健康正常的账号排在最前，异常与封号账号置后',
        reverseId: 'health_issue_first',
      },
      {
        id: 'security_asc',
        label: '待改安全优先 ↑',
        shortLabel: '待改安全↑',
        tableBadge: '🔓待改',
        description: '未改安全 → 部分加固 → 已全改安全，方便批量安全加固',
        reverseId: 'security_desc',
      },
      {
        id: 'security_desc',
        label: '已改安全优先 ↓',
        shortLabel: '已改安全↓',
        tableBadge: '🛡已改',
        description: '已完成改密/改辅邮/清设备的安全账号排在最前',
        reverseId: 'security_asc',
      },
    ],
  },
];

export const SORT_OPTION_MAP: Record<SortOption, SortOptionMeta> = SORT_CATEGORIES.reduce(
  (acc, group) => {
    for (const opt of group.options) {
      acc[opt.id] = opt;
    }
    return acc;
  },
  {} as Record<SortOption, SortOptionMeta>
);

export function isValidSortOption(value: string | null | undefined): value is SortOption {
  return Boolean(value && Object.prototype.hasOwnProperty.call(SORT_OPTION_MAP, value));
}

function defaultTieBreak(a: AccountDto, b: AccountDto): number {
  return (
    parseAccountTimestampMs(b.createdAt) - parseAccountTimestampMs(a.createdAt) || b.id - a.id
  );
}

function parseFlexibleDateMs(raw?: string): number {
  if (!raw || !raw.trim()) return 0;
  const direct = parseAccountTimestampMs(raw);
  if (direct > 0) return direct;
  const normalized = raw.trim().replace(/[./]/g, '-');
  return parseAccountTimestampMs(normalized);
}

function parseRegYearNum(raw?: string): number | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const m = s.match(/(?:19|20)\d{2}/);
  if (m) return Number(m[0]);
  if (s.includes('老')) return 2000;
  return null;
}

function getEmailDomain(email?: string): string {
  const s = (email || '').trim().toLowerCase();
  const at = s.indexOf('@');
  return at >= 0 && at < s.length - 1 ? s.slice(at + 1) : '';
}

function compareNullableNumbers(
  valA: number | null | undefined,
  valB: number | null | undefined,
  dir: 'asc' | 'desc',
  a: AccountDto,
  b: AccountDto
): number {
  const hasA = valA !== null && valA !== undefined && Number.isFinite(valA);
  const hasB = valB !== null && valB !== undefined && Number.isFinite(valB);
  if (hasA !== hasB) return hasA ? -1 : 1;
  if (!hasA && !hasB) return defaultTieBreak(a, b);
  const diff = dir === 'desc' ? (valB as number) - (valA as number) : (valA as number) - (valB as number);
  return diff !== 0 ? diff : defaultTieBreak(a, b);
}

function compareNullablePositiveTimestamps(
  msA: number,
  msB: number,
  dir: 'asc' | 'desc',
  a: AccountDto,
  b: AccountDto
): number {
  const hasA = msA > 0;
  const hasB = msB > 0;
  if (hasA !== hasB) return hasA ? -1 : 1;
  if (!hasA && !hasB) return defaultTieBreak(a, b);
  const diff = dir === 'desc' ? msB - msA : msA - msB;
  return diff !== 0 ? diff : defaultTieBreak(a, b);
}

function compareNonEmptyStrings(
  strA: string,
  strB: string,
  dir: 'asc' | 'desc',
  a: AccountDto,
  b: AccountDto
): number {
  const hasA = strA.length > 0;
  const hasB = strB.length > 0;
  if (hasA !== hasB) return hasA ? -1 : 1;
  if (!hasA && !hasB) return defaultTieBreak(a, b);
  const cmp =
    dir === 'asc'
      ? strA.localeCompare(strB, 'zh-CN', { numeric: true, sensitivity: 'base' })
      : strB.localeCompare(strA, 'zh-CN', { numeric: true, sensitivity: 'base' });
  return cmp !== 0 ? cmp : defaultTieBreak(a, b);
}

function getAiPlanScore(
  acc: AccountDto,
  customSubscriptions?: SubscriptionPlanPreset[]
): number {
  let score = 15;
  const plan = (acc.openaiPlan || '').trim().toLowerCase();
  const subRaw = (acc.subscriptionPlan || '').trim().toLowerCase();
  const subMeta = getSubscriptionPlanMeta(acc.subscriptionPlan, customSubscriptions);
  const subKey = (subMeta?.key || subRaw).toLowerCase();

  if (subKey === 'ultra' || plan === 'ultra') score = 100;
  else if (plan === 'max') score = 95;
  else if (plan === 'pro') score = 85;
  else if (plan === 'team') score = 75;
  else if (plan === 'plus') score = 65;
  else if (plan === 'api') score = 55;
  else if (subMeta) {
    if (subKey === 'pixel_24m') score = 52;
    else if (subKey === 'pixel_12m') score = 48;
    else if (subKey === 'jio_18m') score = 46;
    else if (subKey === 'pixel_6m') score = 44;
    else if (subKey === 'student_12m') score = 42;
    else score = 40;
  } else if (acc.rtStatus === 'valid') {
    score = 35;
  } else if (plan === 'free') {
    score = 20;
  } else if (plan === 'banned' || acc.accountStatus === 'banned') {
    score = 5;
  }

  if (acc.openaiApiKey?.trim()) score += 3;
  if (acc.openaiAccessToken?.trim()) score += 2;
  if (acc.rtJson?.trim() || acc.rtToken?.trim()) score += 1;
  return score;
}

function getRtGcpScore(
  acc: AccountDto,
  customSubscriptions?: SubscriptionPlanPreset[]
): number {
  let base = 400;
  const rt = (acc.rtStatus || 'none').toLowerCase();
  const gcp = (acc.gcpStatus || 'none').toLowerCase();

  if (rt === 'valid' && gcp === 'trial_300') base = 950;
  else if (rt === 'valid' && gcp === 'normal') base = 900;
  else if (rt === 'valid' && !isGcpIssueStatus(gcp)) base = 850;
  else if (gcp === 'trial_300') base = 750;
  else if (gcp === 'normal') base = 700;
  else if (gcp === 'console_only') base = 600;
  else if (rt === 'valid' && isGcpIssueStatus(gcp)) base = 500;
  else if (rt === 'none' && gcp === 'none') base = 400;
  else if (rt === 'expired' || gcp === 'timeout' || gcp === 'quota_limited') base = 250;
  else if (gcp === 'region_unsupported') base = 150;
  else if (rt === 'banned' || isGcpIssueStatus(gcp)) base = 100;

  const tier = (acc.rtTier || '').toLowerCase();
  if (tier.includes('ultra')) base += 30;
  else if (tier.includes('pro')) base += 20;
  else if (tier.includes('team')) base += 15;
  else if (tier) base += 5;

  return base * 100 + getAiPlanScore(acc, customSubscriptions);
}

function getHealthRiskScore(acc: AccountDto): number {
  switch (acc.accountStatus) {
    case 'risk':
      return 50;
    case 'game_issue':
      return 40;
    case 'stolen':
      return 30;
    case 'banned':
      return 20;
    case 'normal':
    default:
      if (acc.rtStatus === 'banned' || isGcpIssueStatus(acc.gcpStatus) || acc.openaiPlan === 'banned') {
        return 10;
      }
      return 0;
  }
}

function getSecurityScore(acc: AccountDto): number {
  let base = 0;
  if (acc.securityStatus === 'secured') base = 20;
  else if (acc.securityStatus === 'partial') base = 10;
  const checks =
    (acc.secPwdChanged ? 1 : 0) +
    (acc.secRecoveryChanged ? 1 : 0) +
    (acc.sec2faReset ? 1 : 0) +
    (acc.secDevicesCleared ? 1 : 0);
  return base + checks;
}

function getEarliestExpiryMs(acc: AccountDto): number {
  const candidates = [
    parseFlexibleDateMs(acc.openaiPlanExpireAt),
    parseFlexibleDateMs(acc.gcpExpiryDate),
  ].filter((ms) => ms > 0);
  return candidates.length > 0 ? Math.min(...candidates) : 0;
}

export function sortAccounts(
  accounts: AccountDto[],
  sortBy: SortOption,
  customSubscriptions?: SubscriptionPlanPreset[]
): AccountDto[] {
  const copy = [...accounts];

  copy.sort((a, b) => {
    switch (sortBy) {
      case 'newest':
        return defaultTieBreak(a, b);

      case 'oldest':
        return (
          (parseAccountTimestampMs(a.createdAt) || Number.MAX_SAFE_INTEGER) -
            (parseAccountTimestampMs(b.createdAt) || Number.MAX_SAFE_INTEGER) || a.id - b.id
        );

      case 'updated_desc': {
        const msA = parseAccountTimestampMs(a.updatedAt) || parseAccountTimestampMs(a.createdAt);
        const msB = parseAccountTimestampMs(b.updatedAt) || parseAccountTimestampMs(b.createdAt);
        return compareNullablePositiveTimestamps(msA, msB, 'desc', a, b);
      }

      case 'sold_desc': {
        const msA = parseAccountTimestampMs(a.soldAt);
        const msB = parseAccountTimestampMs(b.soldAt);
        return compareNullablePositiveTimestamps(msA, msB, 'desc', a, b);
      }

      case 'reg_year_asc':
        return compareNullableNumbers(parseRegYearNum(a.regYear), parseRegYearNum(b.regYear), 'asc', a, b);

      case 'reg_year_desc':
        return compareNullableNumbers(parseRegYearNum(a.regYear), parseRegYearNum(b.regYear), 'desc', a, b);

      case 'running_first': {
        if (Boolean(a.browserRunning) !== Boolean(b.browserRunning)) {
          return a.browserRunning ? -1 : 1;
        }
        return (
          parseAccountTimestampMs(b.browserLastOpenedAt) -
            parseAccountTimestampMs(a.browserLastOpenedAt) || defaultTieBreak(a, b)
        );
      }

      case 'recent_open': {
        const msA = parseAccountTimestampMs(a.browserLastOpenedAt);
        const msB = parseAccountTimestampMs(b.browserLastOpenedAt);
        return compareNullablePositiveTimestamps(msA, msB, 'desc', a, b);
      }

      case 'least_recent_open': {
        // Accounts never opened fall back to createdAt so untouched old stock also surfaces cleanly
        const refA =
          parseAccountTimestampMs(a.browserLastOpenedAt) || parseAccountTimestampMs(a.createdAt);
        const refB =
          parseAccountTimestampMs(b.browserLastOpenedAt) || parseAccountTimestampMs(b.createdAt);
        return compareNullablePositiveTimestamps(refA, refB, 'asc', a, b);
      }

      case 'open_count_desc':
        return (b.browserOpenCount ?? 0) - (a.browserOpenCount ?? 0) || defaultTieBreak(a, b);

      case 'open_count_asc':
        return (a.browserOpenCount ?? 0) - (b.browserOpenCount ?? 0) || a.id - b.id;

      case 'cost_desc':
        return compareNullableNumbers(a.costPrice, b.costPrice, 'desc', a, b);

      case 'cost_asc':
        return compareNullableNumbers(a.costPrice, b.costPrice, 'asc', a, b);

      case 'sale_desc':
        return compareNullableNumbers(a.salePrice, b.salePrice, 'desc', a, b);

      case 'sale_asc':
        return compareNullableNumbers(a.salePrice, b.salePrice, 'asc', a, b);

      case 'profit_desc': {
        const profitA =
          a.salePrice !== null && a.salePrice !== undefined && a.costPrice !== null && a.costPrice !== undefined
            ? a.salePrice - a.costPrice
            : null;
        const profitB =
          b.salePrice !== null && b.salePrice !== undefined && b.costPrice !== null && b.costPrice !== undefined
            ? b.salePrice - b.costPrice
            : null;
        return compareNullableNumbers(profitA, profitB, 'desc', a, b);
      }

      case 'rt_gcp_tier':
        return (
          getRtGcpScore(b, customSubscriptions) - getRtGcpScore(a, customSubscriptions) ||
          defaultTieBreak(a, b)
        );

      case 'ai_plan_desc':
        return (
          getAiPlanScore(b, customSubscriptions) - getAiPlanScore(a, customSubscriptions) ||
          defaultTieBreak(a, b)
        );

      case 'plan_expire_asc':
        return compareNullablePositiveTimestamps(
          getEarliestExpiryMs(a),
          getEarliestExpiryMs(b),
          'asc',
          a,
          b
        );

      case 'twofa_first': {
        const hasA = Boolean(a.twoFaSecret?.trim());
        const hasB = Boolean(b.twoFaSecret?.trim());
        if (hasA !== hasB) return hasA ? -1 : 1;
        return defaultTieBreak(a, b);
      }

      case 'health_issue_first':
        return getHealthRiskScore(b) - getHealthRiskScore(a) || defaultTieBreak(a, b);

      case 'health_normal_first':
        return getHealthRiskScore(a) - getHealthRiskScore(b) || defaultTieBreak(a, b);

      case 'security_asc':
        return getSecurityScore(a) - getSecurityScore(b) || defaultTieBreak(a, b);

      case 'security_desc':
        return getSecurityScore(b) - getSecurityScore(a) || defaultTieBreak(a, b);

      case 'group_asc':
        return compareNonEmptyStrings(getEffectiveGroup(a), getEffectiveGroup(b), 'asc', a, b);

      case 'batch_asc':
        return compareNonEmptyStrings((a.batchTag || '').trim(), (b.batchTag || '').trim(), 'asc', a, b);

      case 'region_asc':
        return compareNonEmptyStrings((a.region || '').trim(), (b.region || '').trim(), 'asc', a, b);

      case 'email_asc':
        return (
          a.email.localeCompare(b.email, undefined, { numeric: true, sensitivity: 'base' }) ||
          defaultTieBreak(a, b)
        );

      case 'email_desc':
        return (
          b.email.localeCompare(a.email, undefined, { numeric: true, sensitivity: 'base' }) ||
          defaultTieBreak(a, b)
        );

      case 'email_domain_asc': {
        const domA = getEmailDomain(a.email);
        const domB = getEmailDomain(b.email);
        const hasA = domA.length > 0;
        const hasB = domB.length > 0;
        if (hasA !== hasB) return hasA ? -1 : 1;
        const domCmp = domA.localeCompare(domB, undefined, { numeric: true, sensitivity: 'base' });
        if (domCmp !== 0) return domCmp;
        return (
          a.email.localeCompare(b.email, undefined, { numeric: true, sensitivity: 'base' }) ||
          defaultTieBreak(a, b)
        );
      }

      default:
        return defaultTieBreak(a, b);
    }
  });

  return copy;
}
