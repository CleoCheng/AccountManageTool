import type { StatusMeta, GpuPresetItem, SubscriptionPlanPreset, GroupColorStyle } from './account';

export const PINNED_RECOVERY_EMAIL = '2725253995@qq.com';
export const PINNED_PHONE = '13321473005';

export const SECURITY_STATUS_MAP: Record<string, StatusMeta> = {
  unmodified: {
    label: '未改安全 (高危)',
    shortLabel: '未改安全',
    badgeClass: 'bg-rose-500/10 text-rose-300/90 border-rose-500/20',
    dotClass: 'bg-rose-400',
  },
  partial: {
    label: '部分加固',
    shortLabel: '部分加固',
    badgeClass: 'bg-amber-500/10 text-amber-300/90 border-amber-500/20',
    dotClass: 'bg-amber-400',
  },
  secured: {
    label: '已改安全',
    shortLabel: '已改安全',
    badgeClass: 'bg-emerald-500/10 text-emerald-300/90 border-emerald-500/20',
    dotClass: 'bg-emerald-400',
  },
};

export const RT_STATUS_MAP: Record<string, StatusMeta> = {
  none: {
    label: '未提取 RT',
    shortLabel: '未提取',
    badgeClass: 'bg-white/[0.03] text-slate-500 border-white/[0.07]',
    dotClass: 'bg-slate-600',
  },
  valid: {
    label: 'RT 有效',
    shortLabel: 'RT有效',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
    dotClass: 'bg-indigo-400',
  },
  expired: {
    label: 'RT 失效/需重登',
    shortLabel: 'RT失效',
    badgeClass: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  banned: {
    label: '反重力 403/受限',
    shortLabel: '403受限',
    badgeClass: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
};

export const GCP_STATUS_MAP: Record<string, StatusMeta> = {
  none: {
    label: '未检测',
    shortLabel: '未检测',
    badgeClass: 'bg-white/[0.03] text-slate-500 border-white/[0.07]',
    dotClass: 'bg-slate-600',
  },
  console_only: {
    label: '控制台可进 · 待提取RT测403',
    shortLabel: '待RT测403',
    badgeClass: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  normal: {
    label: '正常可用',
    shortLabel: '正常可用',
    badgeClass: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25',
    dotClass: 'bg-emerald-400',
  },
  trial_300: {
    label: '$300 赠金试用',
    shortLabel: '$300试用',
    badgeClass: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/25',
    dotClass: 'bg-cyan-400',
  },
  card_failed: {
    label: '绑卡失败',
    badgeClass: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  billing_suspended: {
    label: '结算风控暂停',
    shortLabel: '结算风控',
    badgeClass: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
  project_suspended: {
    label: 'GCP被封 / 403',
    shortLabel: 'GCP被封(403)',
    badgeClass: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
  quota_limited: {
    label: '配额/API受限',
    shortLabel: '配额受限',
    badgeClass: 'bg-orange-500/12 text-orange-300 border-orange-500/25',
    dotClass: 'bg-orange-400',
  },
  region_unsupported: {
    label: '地区不支持反重力',
    shortLabel: '地区不支持',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
    dotClass: 'bg-orange-400',
  },
  other_issue: {
    label: '受限/需验证',
    shortLabel: '受限/需验证',
    badgeClass: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
  timeout: {
    label: '检测超时',
    shortLabel: '检测超时',
    badgeClass: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
};

export const SALE_STATUS_MAP: Record<string, StatusMeta> = {
  in_stock: {
    label: '库存待售',
    shortLabel: '待售',
    badgeClass: 'bg-sky-500/10 text-sky-300/95 border-sky-500/20',
    dotClass: 'bg-sky-400',
  },
  warming: {
    label: '风控养号',
    shortLabel: '养号中',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    dotClass: 'bg-amber-400',
  },
  self_use: {
    label: '自用留存',
    shortLabel: '自用',
    badgeClass: 'bg-violet-500/12 text-violet-300 border-violet-500/22',
    dotClass: 'bg-violet-400',
  },
  sold: {
    label: '已售出',
    shortLabel: '已售',
    badgeClass: 'bg-emerald-500/10 text-emerald-400/85 border-emerald-500/20',
    dotClass: 'bg-emerald-400',
  },
  disabled: {
    label: '不可售 / 封号报废',
    shortLabel: '下架',
    badgeClass: 'bg-rose-500/10 text-rose-300/90 border-rose-500/20',
    dotClass: 'bg-rose-500',
  },
};

export const ACCOUNT_STATUS_MAP: Record<string, StatusMeta> = {
  normal: {
    label: '正常可用',
    shortLabel: '正常',
    badgeClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20 hover:bg-emerald-500/20',
    dotClass: 'bg-emerald-400',
  },
  banned: {
    label: '已封号 / 封禁',
    shortLabel: '已封号',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/25 hover:bg-rose-500/25',
    dotClass: 'bg-rose-500',
  },
  stolen: {
    label: '被盗 / 被找回',
    shortLabel: '被盗/找回',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/25 hover:bg-purple-500/25',
    dotClass: 'bg-purple-400',
  },
  game_issue: {
    label: '游戏异常 / 有问题',
    shortLabel: '游戏异常',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/25 hover:bg-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  risk: {
    label: '风控 / 需手机验证',
    shortLabel: '风控需验证',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/25 hover:bg-orange-500/25',
    dotClass: 'bg-orange-400',
  },
};

export const COMMON_GAME_PRESETS = [
  '部落冲突(COC)',
  '皇室战争',
  '荒野乱斗',
  '原神',
  'Steam',
  'PUBG Mobile',
  'Roblox',
  'Epic Games',
  'EA Sports FC',
  '无畏契约'
];

export const SALE_TYPE_LABELS: Record<string, string> = {
  full: '整号售出',
  rt_only: '仅售反重力 RT',
  gcp_only: '仅售 GCP',
  bundle: '整号+RT+GCP打包',
};

export const PLATFORM_MAP: Record<string, StatusMeta> = {
  google: {
    label: 'Google',
    shortLabel: 'Google',
    badgeClass: 'bg-blue-500/10 text-blue-300 border-blue-500/20',
    dotClass: 'bg-blue-400',
  },
  chatgpt: {
    label: 'ChatGPT',
    shortLabel: 'ChatGPT',
    badgeClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
    dotClass: 'bg-emerald-400',
  },
  claude: {
    label: 'Claude',
    shortLabel: 'Claude',
    badgeClass: 'bg-orange-500/10 text-orange-300 border-orange-500/20',
    dotClass: 'bg-orange-400',
  },
  other: {
    label: '其它平台',
    shortLabel: '其它',
    badgeClass: 'bg-violet-500/10 text-violet-300 border-violet-500/20',
    dotClass: 'bg-violet-400',
  },
};

export const OPENAI_PLAN_MAP: Record<string, StatusMeta> = {
  free: {
    label: 'Free 免费版',
    shortLabel: 'Free',
    badgeClass: 'bg-white/[0.03] text-slate-400 border-white/[0.07]',
    dotClass: 'bg-slate-500',
  },
  plus: {
    label: 'Plus ($20/月)',
    shortLabel: 'Plus',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    dotClass: 'bg-emerald-400',
  },
  pro: {
    label: 'Pro ($200/月)',
    shortLabel: 'Pro $200',
    badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  max: {
    label: 'Claude Max ($100/$200)',
    shortLabel: 'Max',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/25',
    dotClass: 'bg-orange-400',
  },
  team: {
    label: 'Team 团队版',
    shortLabel: 'Team',
    badgeClass: 'bg-cyan-500/15 text-cyan-200 border-cyan-500/25',
    dotClass: 'bg-cyan-400',
  },
  api: {
    label: 'API 开发者号',
    shortLabel: 'API号',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
    dotClass: 'bg-indigo-400',
  },
  banned: {
    label: '已封禁 / 停用',
    shortLabel: '已封禁',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
};

export const CLAUDE_PLAN_MAP: Record<string, StatusMeta> = {
  free: {
    label: 'Free 免费版',
    shortLabel: 'Free',
    badgeClass: 'bg-white/[0.03] text-slate-400 border-white/[0.07]',
    dotClass: 'bg-slate-500',
  },
  pro: {
    label: 'Claude Pro ($20/月)',
    shortLabel: 'Claude Pro',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/25',
    dotClass: 'bg-orange-400',
  },
  max: {
    label: 'Claude Max (5x/20x)',
    shortLabel: 'Claude Max',
    badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  team: {
    label: 'Claude Team 团队版',
    shortLabel: 'Team',
    badgeClass: 'bg-cyan-500/15 text-cyan-200 border-cyan-500/25',
    dotClass: 'bg-cyan-400',
  },
  api: {
    label: 'Anthropic Console API',
    shortLabel: 'API号',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
    dotClass: 'bg-indigo-400',
  },
  banned: {
    label: '已封禁 / 停用',
    shortLabel: '已封禁',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
};

export const OPENAI_AUTH_MAP: Record<string, string> = {
  password: '密码直登',
  google_sso: 'Google快捷登',
  microsoft_sso: '微软快捷登',
  apple_sso: 'Apple登录',
  email_magic: '邮箱验证/MagicLink',
  session_key: 'SessionKey免密',
};

export const CLAUDE_AUTH_MAP: Record<string, string> = {
  google_sso: 'Google快捷登',
  email_magic: '邮箱验证码',
  password: '密码直登',
  session_key: 'SessionKey免密',
};

export const SUBSCRIPTION_COLOR_PALETTE: Record<
  string,
  { label: string; badgeClass: string; dotClass: string; pill: string }
> = {
  purple: {
    label: '梦幻紫',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/35 hover:border-purple-400',
    dotClass: 'bg-purple-400',
    pill: 'bg-purple-500/15 text-purple-200 border-purple-500/35 hover:bg-purple-500/25',
  },
  blue: {
    label: '科技蓝',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/35 hover:border-blue-400',
    dotClass: 'bg-blue-400',
    pill: 'bg-blue-500/15 text-blue-200 border-blue-500/35 hover:bg-blue-500/25',
  },
  indigo: {
    label: '经典靛青',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35 hover:border-indigo-400',
    dotClass: 'bg-indigo-400',
    pill: 'bg-indigo-500/15 text-indigo-200 border-indigo-500/35 hover:bg-indigo-500/25',
  },
  cyan: {
    label: '极光青',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35 hover:border-cyan-400',
    dotClass: 'bg-cyan-400',
    pill: 'bg-cyan-500/15 text-cyan-200 border-cyan-500/35 hover:bg-cyan-500/25',
  },
  emerald: {
    label: '翡翠绿',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:border-emerald-400',
    dotClass: 'bg-emerald-400',
    pill: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35 hover:bg-emerald-500/25',
  },
  amber: {
    label: '尊贵金',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:border-amber-400',
    dotClass: 'bg-amber-400',
    pill: 'bg-amber-500/15 text-amber-200 border-amber-500/35 hover:bg-amber-500/25',
  },
  rose: {
    label: '玫瑰红',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35 hover:border-rose-400',
    dotClass: 'bg-rose-400',
    pill: 'bg-rose-500/15 text-rose-200 border-rose-500/35 hover:bg-rose-500/25',
  },
  sky: {
    label: '天空蓝',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35 hover:border-sky-400',
    dotClass: 'bg-sky-400',
    pill: 'bg-sky-500/15 text-sky-200 border-sky-500/35 hover:bg-sky-500/25',
  },
  fuchsia: {
    label: '霓虹洋红',
    badgeClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/35 hover:border-fuchsia-400',
    dotClass: 'bg-fuchsia-400',
    pill: 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-500/35 hover:bg-fuchsia-500/25',
  },
  teal: {
    label: '松石青',
    badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/35 hover:border-teal-400',
    dotClass: 'bg-teal-400',
    pill: 'bg-teal-500/15 text-teal-200 border-teal-500/35 hover:bg-teal-500/25',
  },
};

export const SUBSCRIPTION_PLAN_PRESETS: SubscriptionPlanPreset[] = [
  {
    key: 'pixel_6m',
    label: '6个月 Pixel 订阅',
    shortLabel: 'Pixel 6月',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/35 hover:border-blue-400',
    dotClass: 'bg-blue-400',
    icon: '📱',
    color: 'blue',
  },
  {
    key: 'pixel_12m',
    label: '12个月 Pixel 订阅',
    shortLabel: 'Pixel 12月',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35 hover:border-indigo-400',
    dotClass: 'bg-indigo-400',
    icon: '📱',
    color: 'indigo',
  },
  {
    key: 'pixel_24m',
    label: '24个月 Pixel 订阅',
    shortLabel: 'Pixel 24月',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/35 hover:border-purple-400',
    dotClass: 'bg-purple-400',
    icon: '📱',
    color: 'purple',
  },
  {
    key: 'jio_18m',
    label: '18个月 Jio 订阅',
    shortLabel: 'Jio 18月',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35 hover:border-cyan-400',
    dotClass: 'bg-cyan-400',
    icon: '🇮🇳',
    color: 'cyan',
  },
  {
    key: 'student_12m',
    label: '学生免费12个月订阅',
    shortLabel: '学生 12月',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:border-emerald-400',
    dotClass: 'bg-emerald-400',
    icon: '🎓',
    color: 'emerald',
  },
  {
    key: 'ultra',
    label: 'Ultra 订阅',
    shortLabel: 'Ultra',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:border-amber-400',
    dotClass: 'bg-amber-400',
    icon: '👑',
    color: 'amber',
  },
  {
    key: 'google_one',
    label: 'Google One 订阅',
    shortLabel: 'Google One',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35 hover:border-sky-400',
    dotClass: 'bg-sky-400',
    icon: '☁️',
    color: 'sky',
  },
];

export const SUBSCRIPTION_PLAN_MAP: Record<string, SubscriptionPlanPreset> = {
  ...SUBSCRIPTION_PLAN_PRESETS.reduce((acc, cur) => {
    acc[cur.key] = cur;
    acc[cur.label] = cur;
    acc[cur.shortLabel] = cur;
    return acc;
  }, {} as Record<string, SubscriptionPlanPreset>),
};

export const GPU_PRESETS: GpuPresetItem[] = [
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RTX 3060',
  },
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RTX 4060',
  },
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RTX 3070',
  },
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RTX 4070',
  },
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'GTX 1660S',
  },
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RTX 2060',
  },
  {
    vendor: 'Google Inc. (NVIDIA)',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RTX 3060Ti',
  },
  {
    vendor: 'Google Inc. (Intel)',
    renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'Iris Xe',
  },
  {
    vendor: 'Google Inc. (Intel)',
    renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'UHD 770',
  },
  {
    vendor: 'Google Inc. (Intel)',
    renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'UHD 630',
  },
  {
    vendor: 'Google Inc. (AMD)',
    renderer: 'ANGLE (AMD, AMD Radeon RX 6600 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RX 6600XT',
  },
  {
    vendor: 'Google Inc. (AMD)',
    renderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
    shortLabel: 'RX 6700XT',
  },
];

export const GROUP_COLOR_STYLES: Record<string, GroupColorStyle> = {
  violet: {
    label: '紫罗兰',
    pill: 'bg-violet-500/12 text-violet-300 border-violet-500/30 hover:bg-violet-500/20',
    active: 'bg-violet-500/25 text-violet-100 border-violet-400 ring-1 ring-violet-400/40',
    dot: 'bg-violet-400',
  },
  blue: {
    label: '海洋蓝',
    pill: 'bg-blue-500/12 text-blue-300 border-blue-500/30 hover:bg-blue-500/20',
    active: 'bg-blue-500/25 text-blue-100 border-blue-400 ring-1 ring-blue-400/40',
    dot: 'bg-blue-400',
  },
  emerald: {
    label: '翡翠绿',
    pill: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20',
    active: 'bg-emerald-500/25 text-emerald-100 border-emerald-400 ring-1 ring-emerald-400/40',
    dot: 'bg-emerald-400',
  },
  amber: {
    label: '琥珀金',
    pill: 'bg-amber-500/12 text-amber-300 border-amber-500/30 hover:bg-amber-500/20',
    active: 'bg-amber-500/25 text-amber-100 border-amber-400 ring-1 ring-amber-400/40',
    dot: 'bg-amber-400',
  },
  rose: {
    label: '珊瑚红',
    pill: 'bg-rose-500/12 text-rose-300 border-rose-500/30 hover:bg-rose-500/20',
    active: 'bg-rose-500/25 text-rose-100 border-rose-400 ring-1 ring-rose-400/40',
    dot: 'bg-rose-400',
  },
  cyan: {
    label: '极光青',
    pill: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20',
    active: 'bg-cyan-500/25 text-cyan-100 border-cyan-400 ring-1 ring-cyan-400/40',
    dot: 'bg-cyan-400',
  },
  indigo: {
    label: '深空靛',
    pill: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/20',
    active: 'bg-indigo-500/25 text-indigo-100 border-indigo-400 ring-1 ring-indigo-400/40',
    dot: 'bg-indigo-400',
  },
  sky: {
    label: '天际蓝',
    pill: 'bg-sky-500/12 text-sky-300 border-sky-500/30 hover:bg-sky-500/20',
    active: 'bg-sky-500/25 text-sky-100 border-sky-400 ring-1 ring-sky-400/40',
    dot: 'bg-sky-400',
  },
};
