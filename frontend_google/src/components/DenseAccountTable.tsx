import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  History,
  MessageSquareText,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Tag,
  X,
  Zap,
  Sparkles,
  Globe,
} from 'lucide-react';
import {
  ACCOUNT_STATUS_MAP,
  AccountDto,
  CLAUDE_AUTH_MAP,
  CLAUDE_PLAN_MAP,
  GCP_STATUS_MAP,
  GROUP_COLOR_STYLES,
  OPENAI_AUTH_MAP,
  OPENAI_PLAN_MAP,
  RT_STATUS_MAP,
  SALE_STATUS_MAP,
  SECURITY_STATUS_MAP,
  buildAgyTokenJson,
  formatMoneyShort,
  formatStockInTime,
  getStockInBadgeDisplay,
  getBuyerBadgeMeta,
  getEffectiveGroup,
  getSubscriptionPlanMeta,
  SubscriptionPlanPreset,
  getUsageDaysText,
  isAccountIssueStatus,
  isGcpIssueStatus,
  isRegionUnsupportedAccount,
  getUnsupportedAntigravityRegion,
  isValidationRequiredAccount,
  isRtExpiredAccount,
  needsGcpAppealAction,
  normalizePlatformClient,
  formatMaskedEmail,
  SortOption,
  extractBackupCodesClient,
  generateCustomerDeliveryCard,
  getExportTemplateExplanation,
} from '../types';
import { copyToClipboard, formatAccountLine } from '../rpc';
import { SORT_OPTION_MAP } from '../services/accountSort';
import { getAccountInventoryBucket } from '../services/accountFilters';
import { TableDensity } from '../hooks/useDesktopView';
import { BrandIcon } from './BrandIcon';
import { DrawerTab } from './AccountDrawer';
import { QuickFocusField } from './QuickCredentialModal';

interface DenseAccountTableProps {
  accounts: AccountDto[];
  selectedIds: Set<number>;
  revealedPwdIds: Set<number>;
  maskSensitiveFields: boolean;
  maskEmail?: boolean;
  revealedEmailIds?: Set<number>;
  onToggleRevealEmail?: (id: number) => void;
  defaultExportTemplate: string;
  totpRemaining: number;
  quickOAuthId: number | null;
  oauthLiveStatus?: { accountId: number; message: string; isWarning?: boolean } | null;
  manualCheckingGcpIds: Set<number>;
  checkingOpenAiIds: Set<number>;
  groupColorMap: Map<string, string>;
  customSubscriptions?: SubscriptionPlanPreset[];
  sortBy?: string;
  density?: TableDensity;
  onChangeSortBy?: (nextSort: string) => void;
  onToggleSelectAll: () => void;
  onToggleSelectOne: (id: number, shiftKey?: boolean) => void;
  onToggleRevealPwd: (id: number) => void;
  onCopyTotp: (acc: AccountDto) => void;
  onOpenQuickCred: (acc: AccountDto, focus?: QuickFocusField) => void;
  onQuickMarkSecured: (acc: AccountDto) => void;
  onQuickChangeSaleStatus: (
    acc: AccountDto,
    nextSaleStatus: 'in_stock' | 'warming' | 'self_use' | 'disabled'
  ) => void;
  onOpenRowStatus: (acc: AccountDto) => void;
  onOpenQuickSubscription?: (acc: AccountDto) => void;
  onOpenAssignGroup: (acc: AccountDto) => void;
  onOpenQuickMeta: (acc: AccountDto) => void;
  onOpenDrawer: (acc: AccountDto, tab?: DrawerTab) => void;
  onOpenSale: (acc: AccountDto) => void;
  onLaunchBrowser: (acc: AccountDto) => void;
  onQuickOAuthLaunch: (acc: AccountDto) => void;
  onOpenEnvConfig: (acc: AccountDto) => void;
  onExtractRtAndCheck: (acc: AccountDto) => void;
  onCancelQuickOAuth: (id: number) => void;
  onCheckSingleGcp: (acc: AccountDto) => void;
  onCheckSingleOpenAi: (acc: AccountDto) => void;
  onOpenAppealModal?: (acc: AccountDto) => void;
  onOpenVerifyUrl?: (acc: AccountDto, url: string) => void;
  fetchingRegionId?: number | null;
  regionLiveStatus?: { accountId: number; message: string; isWarning?: boolean } | null;
  onFetchSingleRegion?: (acc: AccountDto) => void;
  onCancelFetchRegion?: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

export const DenseAccountTable: React.FC<DenseAccountTableProps> = ({
  accounts,
  selectedIds,
  revealedPwdIds,
  maskSensitiveFields,
  maskEmail = false,
  revealedEmailIds,
  onToggleRevealEmail,
  defaultExportTemplate,
  totpRemaining,
  quickOAuthId,
  oauthLiveStatus,
  manualCheckingGcpIds,
  checkingOpenAiIds,
  groupColorMap,
  customSubscriptions = [],
  sortBy = 'newest',
  density = 'comfortable',
  onChangeSortBy,
  onToggleSelectAll,
  onToggleSelectOne,
  onToggleRevealPwd,
  onCopyTotp,
  onOpenQuickCred,
  onQuickMarkSecured,
  onQuickChangeSaleStatus,
  onOpenRowStatus,
  onOpenQuickSubscription,
  onOpenAssignGroup,
  onOpenQuickMeta,
  onOpenDrawer,
  onOpenSale,
  onLaunchBrowser,
  onQuickOAuthLaunch,
  onOpenEnvConfig,
  onExtractRtAndCheck,
  onCancelQuickOAuth,
  onCheckSingleGcp,
  onCheckSingleOpenAi,
  onOpenAppealModal,
  onOpenVerifyUrl,
  fetchingRegionId = null,
  regionLiveStatus,
  onFetchSingleRegion,
  onCancelFetchRegion,
  showToast,
}) => {
  const totpCritical = totpRemaining <= 3;
  const totpWarn = totpRemaining <= 6 && !totpCritical;

  const [openInventoryMenuId, setOpenInventoryMenuId] = useState<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (openInventoryMenuId === null) return;
    const handleOutside = (ev: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(ev.target as Node)) {
        setOpenInventoryMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openInventoryMenuId]);

  const cycleColumnSort = (candidates: SortOption[], toggleBackToDefault = false) => {
    if (!onChangeSortBy) return;
    const idx = candidates.indexOf(sortBy as SortOption);
    if (idx === -1) {
      onChangeSortBy(candidates[0]);
      return;
    }
    if (toggleBackToDefault && idx === candidates.length - 1) {
      onChangeSortBy('newest');
      return;
    }
    onChangeSortBy(candidates[(idx + 1) % candidates.length]);
  };

  const renderSortBadge = (candidates: SortOption[], activeColorClass: string) => {
    const isActive = candidates.includes(sortBy as SortOption);
    if (!isActive) {
      return <span className="text-[11px] text-slate-500/80 font-normal">↕</span>;
    }
    const meta = SORT_OPTION_MAP[sortBy as SortOption];
    return (
      <span className={`text-[10.5px] font-mono font-semibold ${activeColorClass}`}>
        {meta?.tableBadge || '↕'}
      </span>
    );
  };

  const cellPad = density === 'compact' ? 'py-1.5' : 'py-2.5';
  const cellX = 'px-1.5 xl:px-2 2xl:px-2.5';

  return (
    <div className="hidden md:block w-full flex-1 min-h-0 h-full overflow-auto">
    <table className="w-full text-xs text-left border-collapse">
      <thead className="sticky top-0 z-20 bg-[#0d1322]/95 backdrop-blur-md text-slate-400 text-[11px] font-medium border-b border-white/[0.07] select-none shadow-xs">
        <tr>
          <th className="py-2.5 pl-2.5 pr-1 w-8">
            <input
              type="checkbox"
              checked={accounts.length > 0 && accounts.every((a) => selectedIds.has(a.id))}
              onChange={onToggleSelectAll}
              className="rounded border-slate-600 bg-slate-900 text-indigo-500 cursor-pointer"
            />
          </th>
          <th className="py-2.5 px-1 w-7 font-mono text-slate-500">#</th>
          {/* 3. FIRST PRIMARY ACTION COLUMN: 隔离登录 (Right at the front!) */}
          <th className={`py-2.5 ${cellX} w-[11%] min-w-[132px] 2xl:min-w-[146px] whitespace-nowrap text-violet-300/90`}>
            <button
              type="button"
              onClick={() =>
                cycleColumnSort([
                  'recent_open',
                  'least_recent_open',
                  'open_count_desc',
                  'open_count_asc',
                  'running_first',
                ])
              }
              title="点击按养号活跃度排序：最近打开 ↓ → 最久未登 ↑ → 开窗次数多 ↓ → 开窗次数少 ↑ → 运行中置顶"
              className="inline-flex items-center gap-1 hover:text-violet-200 transition cursor-pointer"
            >
              <span>隔离登录 & 环境</span>
              {renderSortBadge(
                ['recent_open', 'least_recent_open', 'open_count_desc', 'open_count_asc', 'running_first'],
                'text-violet-300'
              )}
            </button>
          </th>
          {/* 4. ACCOUNT IDENTITY (EMAIL), GROUP & STOCK-IN TIME */}
          <th className={`py-2.5 ${cellX} w-[20%] min-w-[180px] 2xl:min-w-[210px] whitespace-nowrap`}>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => cycleColumnSort(['email_asc', 'email_desc', 'email_domain_asc'])}
                title="点击按邮箱账号排序：邮箱 A→Z → 邮箱 Z→A → 按 @邮箱域名"
                className="inline-flex items-center gap-0.5 hover:text-cyan-300 transition cursor-pointer"
              >
                <span>账号</span>
                {renderSortBadge(['email_asc', 'email_desc', 'email_domain_asc'], 'text-cyan-300')}
              </button>
              <span className="text-slate-600">·</span>
              <button
                type="button"
                onClick={() => cycleColumnSort(['group_asc', 'region_asc'])}
                title="点击按分组 / 地区归类排序：按分组 → 按地区"
                className="inline-flex items-center gap-0.5 hover:text-violet-300 transition cursor-pointer"
              >
                <span>分组</span>
                {renderSortBadge(['group_asc', 'region_asc'], 'text-violet-300')}
              </button>
              <span className="text-slate-600">·</span>
              <button
                type="button"
                onClick={() =>
                  cycleColumnSort(['newest', 'oldest', 'updated_desc', 'reg_year_asc', 'reg_year_desc'])
                }
                title="点击按时间/号龄排序：最新入库 ↓ → 最早入库 ↑ → 最近更新 ↓ → 老号年份 ↑ → 新年号 ↓"
                className="inline-flex items-center gap-0.5 hover:text-indigo-300 transition cursor-pointer"
              >
                <span>入库</span>
                {renderSortBadge(
                  ['newest', 'oldest', 'updated_desc', 'reg_year_asc', 'reg_year_desc'],
                  'text-indigo-400'
                )}
              </button>
            </div>
          </th>
          {/* 5. SOURCE · PRICE · NOTES (Immediately after Account!) */}
          <th className={`py-2.5 ${cellX} w-[16%] min-w-[136px] 2xl:min-w-[168px] whitespace-nowrap text-amber-200/90`}>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => cycleColumnSort(['batch_asc'], true)}
                title="点击按来源/批次标签归类排序 / 恢复默认"
                className="inline-flex items-center gap-0.5 hover:text-amber-200 transition cursor-pointer"
              >
                <span>来源</span>
                {renderSortBadge(['batch_asc'], 'text-amber-300')}
              </button>
              <span className="text-amber-500/40">·</span>
              <button
                type="button"
                onClick={() =>
                  cycleColumnSort(['cost_desc', 'cost_asc', 'sale_desc', 'sale_asc', 'profit_desc'])
                }
                title="点击按价格/净利排序：进价↓ → 进价↑ → 售价↓ → 售价↑ → 单号净利↓"
                className="inline-flex items-center gap-0.5 hover:text-amber-300 transition cursor-pointer"
              >
                <span>价格</span>
                {renderSortBadge(
                  ['cost_desc', 'cost_asc', 'sale_desc', 'sale_asc', 'profit_desc'],
                  'text-amber-400'
                )}
              </button>
              <span className="text-amber-500/40">·</span>
              <span className="text-slate-400 font-normal">备注</span>
            </div>
          </th>
          {/* 6. PASSWORD & RECOVERY EMAIL */}
          <th className={`py-2.5 ${cellX} w-[14%] min-w-[144px] 2xl:min-w-[160px] whitespace-nowrap`}>
            登录密码 & 辅助邮箱
          </th>
          {/* 7. LIVE 2FA CODE */}
          <th className={`py-2.5 ${cellX} w-[12%] min-w-[136px] 2xl:min-w-[152px] whitespace-nowrap`}>
            <button
              type="button"
              onClick={() => cycleColumnSort(['twofa_first'], true)}
              title="点击切换：有 2FA 密钥的账号优先置顶 / 恢复默认"
              className="inline-flex items-center gap-1 hover:text-emerald-300 transition cursor-pointer"
            >
              <span>2FA 实时动态码</span>
              {renderSortBadge(['twofa_first'], 'text-emerald-400')}
            </button>
          </th>
          {/* 8. AI / RT & GCP */}
          <th className={`py-2.5 ${cellX} w-[14%] min-w-[150px] 2xl:min-w-[168px] whitespace-nowrap text-indigo-300`}>
            <button
              type="button"
              onClick={() => cycleColumnSort(['rt_gcp_tier', 'ai_plan_desc', 'plan_expire_asc'])}
              title="点击切换资产/到期排序：RT&GCP 质量优先 ↓ → AI 订阅等级 ↓ → 临近到期 ↑"
              className="inline-flex items-center gap-1 hover:text-indigo-200 transition cursor-pointer"
            >
              <span>AI 订阅 / RT & GCP</span>
              {renderSortBadge(['rt_gcp_tier', 'ai_plan_desc', 'plan_expire_asc'], 'text-indigo-300')}
            </button>
          </th>
          {/* 9. INVENTORY & SECURITY */}
          <th className={`py-2.5 ${cellX} w-[9%] min-w-[126px] 2xl:min-w-[140px] whitespace-nowrap`}>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  cycleColumnSort(['health_issue_first', 'health_normal_first', 'sold_desc'])
                }
                title="点击按健康/售出排序：异常置顶 → 正常优先 → 最近售出 ↓"
                className="inline-flex items-center gap-0.5 hover:text-rose-300 transition cursor-pointer"
              >
                <span>库存</span>
                {renderSortBadge(
                  ['health_issue_first', 'health_normal_first', 'sold_desc'],
                  'text-rose-300'
                )}
              </button>
              <span className="text-slate-600">&</span>
              <button
                type="button"
                onClick={() => cycleColumnSort(['security_asc', 'security_desc'])}
                title="点击按安全加固进度排序：待改安全 ↑ → 已改安全 ↓"
                className="inline-flex items-center gap-0.5 hover:text-emerald-300 transition cursor-pointer"
              >
                <span>安全</span>
                {renderSortBadge(['security_asc', 'security_desc'], 'text-emerald-300')}
              </button>
            </div>
          </th>
          {/* 10. DELIVERY & ACTIONS (Always sticky on right across all desktop resolutions!) */}
          <th className="py-2.5 pl-2 pr-3 text-right w-[6%] min-w-[112px] whitespace-nowrap sticky right-0 z-30 bg-[#0d1322] shadow-[-8px_0_16px_-8px_rgba(0,0,0,0.7)]">
            交付 / 操作
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-white/[0.04]">
        {accounts.map((acc, idx) => {
          const plat = normalizePlatformClient(acc.platform);
          const groupName = getEffectiveGroup(acc);
          const groupColorKey = groupName ? groupColorMap.get(groupName) || 'violet' : 'violet';
          const groupStyle = GROUP_COLOR_STYLES[groupColorKey] || GROUP_COLOR_STYLES.violet;

          const isSold = acc.saleStatus === 'sold';
          const isSelfUse = acc.saleStatus === 'self_use';
          const isDisabledStock = acc.saleStatus === 'disabled';
          const invBucket = getAccountInventoryBucket(acc);
          const isIssue = isAccountIssueStatus(acc.accountStatus);
          const isBanned = acc.accountStatus === 'banned';
          const isFatalIssue = acc.accountStatus === 'banned' || acc.accountStatus === 'stolen';
          const isStolen = acc.accountStatus === 'stolen';
          const isGameIssue = acc.accountStatus === 'game_issue';

          const acctStatusMeta =
            ACCOUNT_STATUS_MAP[acc.accountStatus || 'normal'] || ACCOUNT_STATUS_MAP.normal;
          const secMeta =
            SECURITY_STATUS_MAP[acc.securityStatus] || SECURITY_STATUS_MAP.unmodified;
          const rtMeta = RT_STATUS_MAP[acc.rtStatus] || RT_STATUS_MAP.none;
          const gcpMeta = GCP_STATUS_MAP[acc.gcpStatus] || GCP_STATUS_MAP.none;
          const isValReq = isValidationRequiredAccount(acc);
          const isRtExp = isRtExpiredAccount(acc);
          const isRegionBad = isRegionUnsupportedAccount(acc);
          const unsupRegionLabel = getUnsupportedAntigravityRegion(acc.region);
          const needsAppeal = needsGcpAppealAction(acc);
          const saleMeta = SALE_STATUS_MAP[acc.saleStatus] || SALE_STATUS_MAP.in_stock;
          const gptPlanMeta =
            plat === 'claude'
              ? CLAUDE_PLAN_MAP[acc.openaiPlan || 'free'] || CLAUDE_PLAN_MAP.free
              : OPENAI_PLAN_MAP[acc.openaiPlan || 'free'] || OPENAI_PLAN_MAP.free;
          const subMeta = getSubscriptionPlanMeta(acc.subscriptionPlan, customSubscriptions);

          const showPlainPwd = !maskSensitiveFields || revealedPwdIds.has(acc.id);
          const isEmailMasked = Boolean(maskEmail && !revealedEmailIds?.has(acc.id));
          const displayEmail = isEmailMasked ? formatMaskedEmail(acc.email) : acc.email;
          const displayRecoveryEmail = isEmailMasked && acc.recoveryEmail
            ? formatMaskedEmail(acc.recoveryEmail)
            : acc.recoveryEmail;
          const cleanAccountTitle = (acc.accountTitle || '')
            .replace(/^\[自建养号\]\s*/i, '')
            .replace(/^自建养号\s*[-:·]?\s*/i, '')
            .trim();
          const isPersonaTitle =
            /\([A-Z]{2}\)$/i.test(cleanAccountTitle) ||
            /^[A-Z][a-z]+\s+[A-Z][a-z]+/i.test(cleanAccountTitle);
          const customAlias =
            !isPersonaTitle &&
            cleanAccountTitle.toLowerCase() !== groupName.toLowerCase()
              ? cleanAccountTitle
              : '';
          const selfUseDays = isSelfUse
            ? getUsageDaysText(acc.browserLastOpenedAt || acc.updatedAt || acc.createdAt)
            : '';

          const costStr = formatMoneyShort(acc.costPrice);
          const saleStr = formatMoneyShort(acc.salePrice);
          const netProfit =
            acc.costPrice !== null &&
            acc.costPrice !== undefined &&
            acc.salePrice !== null &&
            acc.salePrice !== undefined
              ? Number((acc.salePrice - acc.costPrice).toFixed(2))
              : null;
          const rawBatch = (acc.batchTag || '').trim();
          const sourceText =
            rawBatch && rawBatch.toLowerCase() !== groupName.toLowerCase() ? rawBatch : rawBatch;
          const rawNote = (acc.notes || acc.saleNotes || '').trim();
          const noteText =
            rawNote && rawNote.toLowerCase() !== sourceText.toLowerCase() ? rawNote : '';
          const gameTagText =
            acc.gameTags &&
            acc.gameTags.trim().toLowerCase() !== sourceText.toLowerCase() &&
            acc.gameTags.trim().toLowerCase() !== groupName.toLowerCase()
              ? acc.gameTags.trim()
              : '';
          const hasAnyMeta = Boolean(costStr || saleStr || sourceText || noteText);
          const stockInMeta = formatStockInTime(acc.createdAt, acc.updatedAt, acc.soldAt, acc.accountStatus, acc.groupName);
          const stickyBg = selectedIds.has(acc.id)
            ? 'bg-[#161b37] group-hover:bg-[#1b2243]'
            : isBanned
            ? 'bg-[#1f1018] group-hover:bg-[#28131e]'
            : isStolen
            ? 'bg-[#1a1126] group-hover:bg-[#221531]'
            : isGameIssue
            ? 'bg-[#1d160e] group-hover:bg-[#261d12]'
            : isSold
            ? 'bg-[#0b101c] group-hover:bg-[#12192b]'
            : 'bg-[#0d1322] group-hover:bg-[#141c30]';

          return (
            <tr
              key={acc.id}
              className={`group transition-colors duration-150 ${
                selectedIds.has(acc.id)
                  ? 'bg-indigo-500/[0.12] border-l-2 border-l-indigo-500'
                  : isBanned
                  ? 'bg-rose-500/[0.06] border-l-2 border-l-rose-500/80 hover:bg-rose-500/[0.1]'
                  : isStolen
                  ? 'bg-purple-500/[0.06] border-l-2 border-l-purple-500/80 hover:bg-purple-500/[0.1]'
                  : isGameIssue
                  ? 'bg-amber-500/[0.05] border-l-2 border-l-amber-500/80 hover:bg-amber-500/[0.09]'
                  : isSold && openInventoryMenuId !== acc.id
                  ? 'bg-white/[0.01] opacity-65 hover:opacity-100 hover:bg-white/[0.03]'
                  : isSold
                  ? 'bg-[#0e1526]'
                  : 'hover:bg-white/[0.03]'
              }`}
            >
              {/* 1. Checkbox */}
              <td className={`${cellPad} pl-2.5 pr-1 align-middle`}>
                <input
                  type="checkbox"
                  checked={selectedIds.has(acc.id)}
                  onChange={() => {}}
                  onClick={(e) => onToggleSelectOne(acc.id, e.shiftKey)}
                  title="点击勾选；按住 Shift 键点击可连续区间多选"
                  className="rounded border-slate-600 bg-slate-900 text-indigo-500 cursor-pointer"
                />
              </td>

              {/* 2. Row Index */}
              <td className={`${cellPad} px-1 align-middle font-mono text-[11px] text-slate-500 tabular-nums`}>
                {idx + 1}
              </td>

              {/* 3. FIRST FRONT COLUMN: Isolated Browser Login & Proxy */}
              <td className={`${cellPad} ${cellX} align-middle whitespace-nowrap`}>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onLaunchBrowser(acc)}
                    title={`开启 ${acc.email} 的官方纯净隔离浏览器（100% 独立物理沙箱 · 默认中文界面 · 专属代理）`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap transition shadow-xs ${
                      acc.browserRunning
                        ? 'bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-200 border-emerald-500/35'
                        : 'bg-violet-500/15 hover:bg-violet-500/28 text-violet-200 border-violet-500/30'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {acc.browserRunning
                        ? '运行中·唤起'
                        : plat === 'chatgpt'
                        ? '开GPT窗'
                        : plat === 'claude'
                        ? '开Claude窗'
                        : '隔离登录'}
                    </span>
                  </button>

                  {plat !== 'chatgpt' && (
                    <button
                      type="button"
                      onClick={() => onQuickOAuthLaunch(acc)}
                      title="在隔离浏览器打开剪贴板 OAuth / 验证外链，或管理外链自动接管"
                      className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-white/[0.04] hover:bg-indigo-500/20 text-slate-300 hover:text-indigo-200 border border-white/[0.08] text-[10.5px] whitespace-nowrap transition"
                    >
                      <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>OAuth</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 mt-1 text-[10.5px] whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onOpenEnvConfig(acc)}
                    className={`truncate max-w-28 transition ${
                      acc.browserProxy
                        ? 'px-1.5 py-0.2 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20'
                        : 'text-slate-500 hover:text-slate-200'
                    }`}
                    title={
                      acc.browserProxy
                        ? `代理节点: ${acc.browserProxy}（点击配置）`
                        : '当前直连，点击配置独立代理与环境参数'
                    }
                  >
                    {acc.browserProxy ? '● 专属代理' : '直连/配代理'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEnvConfig(acc)}
                    className="text-slate-500 hover:text-violet-300 font-mono text-[10px]"
                    title={`隔离种子 #${acc.fingerprint?.seed || 'FP'} · 已开窗 ${
                      acc.browserOpenCount || 0
                    } 次`}
                  >
                    {acc.browserOpenCount > 0
                      ? `开${acc.browserOpenCount}次`
                      : `#${acc.fingerprint?.seed?.slice(0, 4) || 'FP'}`}
                  </button>
                </div>
              </td>

              {/* 4. Account Identity + Colored Group + Region/Year/Game */}
              <td className={`${cellPad} ${cellX} align-middle max-w-[240px] 2xl:max-w-[290px]`}>
                {/* Primary Row: Brand Vector Icon + Health Dot + Clean Email with Hover Copy */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <BrandIcon platform={acc.platform} size="xs" />

                  <button
                    type="button"
                    onClick={() => onOpenRowStatus(acc)}
                    title={`账号健康: ${acctStatusMeta.label}（点击快速标记封号/被盗/游戏标签）`}
                    className="p-0.5 rounded hover:bg-white/[0.08] shrink-0 transition"
                  >
                    <span
                      className={`block w-2 h-2 rounded-full ${
                        isIssue ? acctStatusMeta.dotClass : 'bg-emerald-400'
                      }`}
                    />
                  </button>

                  {customAlias && (
                    <span
                      className="text-[11px] font-medium text-indigo-300/90 truncate max-w-28 shrink-0"
                      title={`自定义别名: ${customAlias}`}
                    >
                      [{customAlias}]
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      copyToClipboard(acc.email);
                      showToast(
                        isEmailMasked
                          ? `已复制真实账号: ${acc.email} (已复制完整明文)`
                          : `已复制账号: ${acc.email}`
                      );
                    }}
                    title={
                      isEmailMasked
                        ? `点击复制真实完整邮箱: ${acc.email} (当前处于防窥脱敏)`
                        : "点击一键复制完整邮箱"
                    }
                    className="font-mono text-[12.5px] font-medium text-slate-100 hover:text-indigo-300 truncate text-left inline-flex items-center gap-1.5 min-w-0 tracking-[-0.01em]"
                  >
                    <span className="truncate">{displayEmail}</span>
                    <Copy className="w-3 h-3 opacity-0 group-hover:opacity-60 text-slate-400 shrink-0 transition-opacity" />
                  </button>

                  {maskEmail && (
                    <button
                      type="button"
                      onClick={() => onToggleRevealEmail?.(acc.id)}
                      title={isEmailMasked ? '临时显示该行完整邮箱' : '恢复隐藏该行邮箱'}
                      className={`p-0.5 rounded transition shrink-0 ${
                        isEmailMasked
                          ? 'opacity-0 group-hover:opacity-100 hover:bg-white/[0.08] text-slate-400 hover:text-cyan-300'
                          : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                      }`}
                    >
                      {isEmailMasked ? (
                        <Eye className="w-3 h-3" />
                      ) : (
                        <EyeOff className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>

                {/* Secondary Row: Unified Group Pill + Clean Alias + Stock-in Tag + Region/Year + Game */}
                <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10.5px]">
                  {groupName ? (
                    <button
                      type="button"
                      onClick={() => onOpenAssignGroup(acc)}
                      title={`分组: ${groupName}（点击切换或移出分组）`}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md border font-medium truncate whitespace-nowrap transition ${groupStyle.pill}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${groupStyle.dot}`} />
                      <span className="truncate">{groupName}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenAssignGroup(acc)}
                      className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-slate-400 hover:text-indigo-300 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] whitespace-nowrap transition"
                      title="点击归入自定义分组"
                    >
                      <span>+ 分组</span>
                    </button>
                  )}

                  {isIssue && (
                    <button
                      type="button"
                      onClick={() => onOpenRowStatus(acc)}
                      title={acc.issueNotes ? `异常说明: ${acc.issueNotes}` : '点击修改异常标记'}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md border font-medium whitespace-nowrap ${acctStatusMeta.badgeClass}`}
                    >
                      <span>{acctStatusMeta.shortLabel || acctStatusMeta.label}</span>
                    </button>
                  )}

                  {acc.accountStatus === 'normal' && (
                    <button
                      type="button"
                      onClick={() => onOpenRowStatus(acc)}
                      title="点击快速标记状态（如风控需验证、封号、被盗、游戏标签）"
                      className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] text-slate-400 hover:text-orange-300 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition whitespace-nowrap cursor-pointer"
                    >
                      <span>标记状态</span>
                    </button>
                  )}

                  {/* Calmer Stock-in Age / Maturity Tag */}
                  {(() => {
                    const badge = getStockInBadgeDisplay(stockInMeta, acc.accountStatus);
                    const toneCls =
                      badge.tone === 'orange'
                        ? 'bg-orange-500/10 text-orange-300/95 border-orange-500/20 hover:border-orange-400/50'
                        : badge.tone === 'emerald'
                        ? 'bg-emerald-500/[0.07] text-emerald-300/85 border-emerald-500/15 hover:border-emerald-500/35'
                        : 'bg-amber-500/[0.08] text-amber-300/90 border-amber-500/20 hover:border-amber-500/45';
                    return (
                      <span
                        onClick={() => onOpenQuickMeta(acc)}
                        title={`${stockInMeta.fullTitle}\n（点击快速校准入库时间）`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md font-mono border cursor-pointer whitespace-nowrap transition ${toneCls}`}
                      >
                        <span>{badge.primaryText}</span>
                        {badge.secondaryText && (
                          <span className="text-[10px] opacity-80">{badge.secondaryText}</span>
                        )}
                      </span>
                    );
                  })()}

                  {fetchingRegionId === acc.id ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 font-mono text-[9.5px]">
                      <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" />
                      <span
                        title={
                          regionLiveStatus?.accountId === acc.id
                            ? regionLiveStatus.message
                            : '正在后台查询归属地...'
                        }
                      >
                        查地区...
                      </span>
                      {onCancelFetchRegion && (
                        <button
                          type="button"
                          onClick={() => onCancelFetchRegion(acc.id)}
                          title="中断查地区"
                          className="text-rose-300 hover:text-rose-100 ml-0.5 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ) : acc.region ? (
                    unsupRegionLabel ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenVerifyUrl
                            ? onOpenVerifyUrl(acc, 'https://policies.google.com/terms')
                            : onOpenDrawer(acc, 'basic')
                        }
                        title={`⚠️ 账号地区「${unsupRegionLabel}」不在反重力支持范围内；点击在隔离浏览器打开 Google 服务条款查看实际 Terms 归属地`}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-orange-500/15 text-orange-300 border border-orange-500/35 hover:bg-orange-500/25 font-mono text-[9.5px] transition cursor-pointer"
                      >
                        <span>🌍 {acc.region}(不支持)</span>
                      </button>
                    ) : (
                      <span className="px-1 py-0.2 rounded text-slate-400 font-mono text-[9.5px]">
                        {acc.region}
                      </span>
                    )
                  ) : (!acc.platform || acc.platform.toLowerCase() === 'google') && onFetchSingleRegion ? (
                    <button
                      type="button"
                      onClick={() => onFetchSingleRegion(acc)}
                      title="后台无头自动访问 Google 服务条款 (policies.google.com/terms) 提取账号关联国家/地区"
                      className="opacity-0 group-hover:opacity-100 px-1 py-0.2 rounded border border-dashed border-emerald-500/35 text-emerald-300/85 hover:bg-emerald-500/15 font-mono text-[9.5px] transition cursor-pointer"
                    >
                      +查地区
                    </button>
                  ) : null}
                  {acc.regYear && (
                    <span className="px-1 py-0.2 rounded text-slate-500 font-mono text-[9.5px]">
                      {acc.regYear}
                    </span>
                  )}

                  {gameTagText && (
                    <button
                      type="button"
                      onClick={() => onOpenRowStatus(acc)}
                      className="px-1.5 py-0.2 rounded bg-indigo-950/40 text-indigo-300 border border-indigo-800/30 font-medium truncate max-w-28"
                      title={`绑定游戏: ${gameTagText}（点击修改）`}
                    >
                      🎮 {gameTagText}
                    </button>
                  )}

                  {subMeta && (
                    <button
                      type="button"
                      onClick={() => (onOpenQuickSubscription ? onOpenQuickSubscription(acc) : onOpenDrawer(acc, 'basic'))}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer text-[11px] shadow-xs hover:scale-105 active:scale-95 ${subMeta.badgeClass}`}
                      title={`⭐ 账号订阅计划: ${subMeta.label}\n（点击快捷修改或清空订阅）`}
                    >
                      <span>{subMeta.icon || '⭐'}</span>
                      <span>{subMeta.shortLabel}</span>
                    </button>
                  )}
                </div>
              </td>

              {/* 5. DEDICATED LEVEL-1 SOURCE · PRICE · NOTES COLUMN (Fluid width, Clean Typography) */}
              <td className={`${cellPad} ${cellX} align-middle max-w-[210px] 2xl:max-w-[260px]`}>
                {hasAnyMeta ? (
                  <div
                    onClick={() => onOpenQuickMeta(acc)}
                    title={
                      [
                        sourceText ? `来源渠道: ${sourceText}` : '',
                        costStr ? `进价成本: ${costStr}` : '',
                        saleStr ? `标价/售价: ${saleStr}` : '',
                        netProfit !== null
                          ? `单号净利: ${netProfit >= 0 ? `+¥${netProfit}` : `-¥${Math.abs(netProfit)}`}`
                          : '',
                        noteText ? `备注详情: ${noteText}` : '',
                        '（点击快速编辑来源 / 价格 / 备注）',
                      ]
                        .filter(Boolean)
                        .join('\n')
                    }
                    className="group/meta cursor-pointer rounded-lg px-1.5 py-1 -mx-1 hover:bg-white/[0.04] transition min-w-0"
                  >
                    {/* Primary Row: Prices & Source */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {costStr && (
                        <span className="font-mono text-[11px] text-amber-300/90 tabular-nums whitespace-nowrap">
                          进 {costStr}
                        </span>
                      )}
                      {saleStr && (
                        <span className="font-mono text-[11px] font-semibold text-emerald-300/95 tabular-nums whitespace-nowrap">
                          售 {saleStr}
                        </span>
                      )}
                      {netProfit !== null && (
                        <span
                          className={`font-mono text-[10.5px] tabular-nums whitespace-nowrap ${
                            netProfit >= 0 ? 'text-emerald-400/80' : 'text-rose-400/80'
                          }`}
                        >
                          {netProfit >= 0 ? `+¥${netProfit}` : `-¥${Math.abs(netProfit)}`}
                        </span>
                      )}
                      {sourceText && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-white/[0.05] text-slate-300 text-[10.5px] truncate max-w-40">
                          <Package className="w-2.5 h-2.5 text-cyan-400/80 shrink-0" />
                          <span className="truncate">{sourceText}</span>
                        </span>
                      )}
                      <Edit3 className="w-2.5 h-2.5 text-slate-500 opacity-0 group-hover/meta:opacity-100 transition-opacity shrink-0 ml-auto" />
                    </div>

                    {/* Secondary Row: Strict single-line truncated Notes */}
                    {noteText && (
                      <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-1 min-w-0">
                        <MessageSquareText className="w-3 h-3 text-slate-500 shrink-0" />
                        <span className="truncate text-slate-400 flex-1">{noteText}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            copyToClipboard(noteText);
                            showToast('已复制备注内容');
                          }}
                          title="一键复制备注内容"
                          className="opacity-0 group-hover/meta:opacity-100 p-0.5 rounded hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 shrink-0 transition"
                        >
                          <Copy className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenQuickMeta(acc)}
                    className="opacity-45 group-hover:opacity-100 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.02] hover:bg-white/[0.06] text-[10.5px] text-slate-500 hover:text-indigo-300 border border-dashed border-white/[0.08] hover:border-indigo-500/40 whitespace-nowrap transition"
                    title="点击快速填写来源渠道、进价成本、售价或账号备注"
                  >
                    <span>+ 来源 / 价格 / 备注</span>
                  </button>
                )}
              </td>

              {/* 6. Login Password & Recovery Email */}
              <td className={`${cellPad} ${cellX} align-middle`}>
                <div className="flex items-center gap-1 whitespace-nowrap">
                  {acc.password ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(acc.password);
                          showToast(`已复制密码 (${acc.email})`);
                        }}
                        title="点击一键复制登录密码"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 border border-white/[0.07] font-mono text-[11px] transition"
                      >
                        <span className="truncate max-w-24 2xl:max-w-28">
                          {showPlainPwd ? acc.password : '••••••••'}
                        </span>
                        <Copy className="w-2.5 h-2.5 text-slate-400 shrink-0 opacity-0 group-hover:opacity-70 transition-opacity" />
                      </button>

                      {maskSensitiveFields && (
                        <button
                          type="button"
                          onClick={() => onToggleRevealPwd(acc.id)}
                          title={showPlainPwd ? '隐藏本行密码' : '仅显示本行密码明文'}
                          className={`p-1 rounded-md border transition ${
                            showPlainPwd
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                              : 'bg-white/[0.03] hover:bg-white/[0.07] text-slate-400 hover:text-cyan-300 border-white/[0.07]'
                          }`}
                        >
                          {showPlainPwd ? (
                            <EyeOff className="w-3 h-3" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md bg-white/[0.02] text-slate-500 border border-white/[0.06] text-[10.5px]">
                      SSO免密
                    </span>
                  )}

                  {/* Progressive Disclosure: Reveal '改密' on row hover */}
                  <button
                    type="button"
                    onClick={() => onOpenQuickCred(acc, 'password')}
                    title="极速改密码 / 换2FA / 改辅邮"
                    className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/30 text-[11px] transition"
                  >
                    改密
                  </button>

                  {acc.historyCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenDrawer(acc, 'basic')}
                      title={`存有 ${acc.historyCount} 条历史旧密码记录`}
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/25 text-[11px] font-mono"
                    >
                      <History className="w-2.5 h-2.5" />
                      {acc.historyCount}
                    </button>
                  )}
                </div>

                {/* Recovery Email */}
                {acc.recoveryEmail ? (
                  <div className="flex items-center gap-1 mt-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        copyToClipboard(acc.recoveryEmail);
                        showToast(
                          isEmailMasked
                            ? `已复制真实辅助邮箱: ${acc.recoveryEmail} (已复制完整明文)`
                            : `已复制辅助邮箱: ${acc.recoveryEmail}`
                        );
                      }}
                      title={
                        isEmailMasked
                          ? `辅助邮箱: ${acc.recoveryEmail} (点击复制真实明文)`
                          : `辅助邮箱: ${acc.recoveryEmail} (点击复制)`
                      }
                      className="text-[11px] font-mono text-slate-400 hover:text-slate-200 truncate max-w-36 2xl:max-w-44"
                    >
                      辅: {displayRecoveryEmail}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenQuickCred(acc, 'recoveryEmail')}
                      className="opacity-0 group-hover:opacity-100 text-[11px] text-slate-400 hover:text-indigo-300 shrink-0 whitespace-nowrap transition"
                      title="修改辅助邮箱"
                    >
                      改
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenQuickCred(acc, 'recoveryEmail')}
                    className="opacity-0 group-hover:opacity-100 block text-[11px] text-slate-500 hover:text-indigo-400 whitespace-nowrap mt-1 transition"
                  >
                    + 加辅助邮箱
                  </button>
                )}
              </td>

              {/* 7. Live 2FA Code (Strictly Single-Line with Progressive Disclosure for Keys) */}
              <td className={`${cellPad} ${cellX} align-middle whitespace-nowrap`}>
                {acc.currentTotp ? (
                  <div className="space-y-1">
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onCopyTotp(acc)}
                        title="点击复制 6 位动态验证码（剩余 <=2s 自动复制下一轮）"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg font-mono font-bold text-[12.5px] tabular-nums tracking-wider border whitespace-nowrap transition ${
                          totpCritical
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : totpWarn
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                            : 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25 hover:bg-emerald-500/20'
                        }`}
                      >
                        <span className="whitespace-nowrap">
                          {acc.currentTotp.slice(0, 3)} {acc.currentTotp.slice(3)}
                        </span>
                        <Copy className="w-3 h-3 opacity-70 shrink-0" />
                      </button>

                      {/* Progressive Disclosure: Keys & Change buttons reveal on hover */}
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(acc.twoFaSecret);
                          showToast('已复制 2FA 原始密钥');
                        }}
                        title="复制 2FA Base32 密钥原文"
                        className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.08] text-[10.5px] text-slate-400 hover:text-slate-200 border border-white/[0.08] whitespace-nowrap shrink-0 transition"
                      >
                        密钥
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenQuickCred(acc, 'twoFaSecret')}
                        className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/30 text-[10.5px] text-indigo-300 border border-indigo-500/25 whitespace-nowrap shrink-0 transition"
                      >
                        改
                      </button>
                    </div>

                    <div className="w-28 2xl:w-32 h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-700 ${
                          totpCritical
                            ? 'bg-rose-400'
                            : totpWarn
                            ? 'bg-amber-400'
                            : 'bg-emerald-400/90'
                        }`}
                        style={{ width: `${(totpRemaining / 30) * 100}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenQuickCred(acc, 'twoFaSecret')}
                    className="opacity-55 group-hover:opacity-100 px-2 py-0.5 rounded-md bg-white/[0.02] hover:bg-indigo-500/15 text-[10.5px] text-slate-500 hover:text-indigo-300 border border-dashed border-white/[0.08] hover:border-indigo-500/35 whitespace-nowrap transition"
                  >
                    + 录入 2FA
                  </button>
                )}
                {(() => {
                  const bc = extractBackupCodesClient(acc.backupCodes || '');
                  if (bc.length === 0) return null;
                  return (
                    <div className="mt-1 flex items-center gap-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(bc.join('\n'));
                          showToast(`已复制 ${bc.length} 组备用安全码`);
                        }}
                        title={`已存 ${bc.length} 组 8 位备用安全码，点击全部复制`}
                        className="px-1.5 py-0.2 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-[10px] font-mono text-emerald-300 border border-emerald-500/25"
                      >
                        🔐 安全码({bc.length})
                      </button>
                    </div>
                  );
                })()}
              </td>

              {/* 8. Platform-Adaptive AI / Cloud Capability */}
              <td className={`${cellPad} ${cellX} align-middle whitespace-nowrap`}>
                {plat === 'chatgpt' || plat === 'claude' ? (
                  <div className="space-y-1">
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenDrawer(acc, 'openai')}
                        className={`px-1.5 py-0.2 rounded text-[11px] font-semibold whitespace-nowrap ${gptPlanMeta.badgeClass}`}
                      >
                        {gptPlanMeta.shortLabel || gptPlanMeta.label}
                      </button>
                      <span className="text-[11px] text-slate-400">
                        {plat === 'claude'
                          ? CLAUDE_AUTH_MAP[acc.openaiAuthType || 'google_sso'] || 'Google快捷登'
                          : OPENAI_AUTH_MAP[acc.openaiAuthType || 'password'] || '密码直登'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 whitespace-nowrap">
                      {acc.openaiApiKey && (
                        <button
                          type="button"
                          onClick={() => {
                            copyToClipboard(acc.openaiApiKey);
                            showToast(
                              `已复制 ${plat === 'claude' ? 'Claude' : 'OpenAI'} API Key (${acc.email})`
                            );
                          }}
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-indigo-500/15 text-[11px] text-indigo-300 border border-indigo-500/30 transition"
                        >
                          拷Key
                        </button>
                      )}
                      {acc.openaiAccessToken && (
                        <button
                          type="button"
                          onClick={() => {
                            copyToClipboard(acc.openaiAccessToken);
                            showToast(
                              `已复制 ${
                                plat === 'claude' ? 'SessionKey/Token' : 'AccessToken'
                              } (${acc.email})`
                            );
                          }}
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-emerald-500/15 text-[11px] text-emerald-300 border border-emerald-500/30 transition"
                        >
                          {plat === 'claude' ? '拷Session' : '拷Token'}
                        </button>
                      )}
                      {acc.openaiApiKey || acc.openaiAccessToken ? (
                        <button
                          type="button"
                          disabled={checkingOpenAiIds.has(acc.id)}
                          onClick={() => onCheckSingleOpenAi(acc)}
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-slate-800 text-[11px] text-slate-300 hover:text-emerald-200 border border-slate-700 transition"
                        >
                          {checkingOpenAiIds.has(acc.id) ? '测活中...' : '⚡测活'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenDrawer(acc, 'openai')}
                          className="opacity-0 group-hover:opacity-100 text-[11px] text-slate-500 hover:text-emerald-300 transition"
                        >
                          {plat === 'claude' ? '+ 录Session / Key' : '+ 录Token / Key'}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {/* 1. Subscription Plan Quick Badge / Action */}
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      {subMeta ? (
                        <button
                          type="button"
                          onClick={() => (onOpenQuickSubscription ? onOpenQuickSubscription(acc) : onOpenDrawer(acc, 'basic'))}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer text-[11px] shadow-xs hover:scale-105 active:scale-95 ${subMeta.badgeClass}`}
                          title={`⭐ 账号订阅计划: ${subMeta.label}\n（点击快捷修改或清空订阅）`}
                        >
                          <span>{subMeta.icon || '⭐'}</span>
                          <span>{subMeta.shortLabel}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenQuickSubscription?.(acc)}
                          className="opacity-0 group-hover:opacity-90 inline-flex items-center gap-1 px-1.5 py-0.2 rounded border border-dashed border-white/[0.12] hover:border-indigo-500/50 bg-white/[0.03] hover:bg-indigo-500/15 text-slate-400 hover:text-indigo-300 text-[9.5px] font-medium transition-all duration-150 cursor-pointer"
                          title="点击快捷设置该账号的订阅（如 Pixel 6/12/24月、Jio 18月、学生免费12月、Ultra、或自定义订阅）"
                        >
                          <Sparkles className="w-2.5 h-2.5 text-amber-400/80" />
                          <span>+设置订阅</span>
                        </button>
                      )}
                    </div>

                    {/* 2. RT & GCP Status */}
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenDrawer(acc, 'rt')}
                        className={`px-1.5 py-0.2 rounded text-[11px] border whitespace-nowrap ${
                          isValReq
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : rtMeta.badgeClass
                        }`}
                      >
                        {isValReq ? '需验证' : rtMeta.shortLabel || rtMeta.label}
                        {acc.rtTier ? ` · ${acc.rtTier}` : ''}
                      </button>

                      {acc.gcpChecking || manualCheckingGcpIds.has(acc.id) ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[11px] bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 whitespace-nowrap">
                          <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                          <span>测GCP...</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenDrawer(acc, 'gcp')}
                          title={acc.gcpNotes || acc.gcpProjectId || '点击查看 GCP 详情'}
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] border whitespace-nowrap ${
                            isValReq
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                              : isRtExp && acc.gcpStatus === 'project_suspended'
                              ? 'bg-slate-800 text-slate-400 border-slate-700'
                              : gcpMeta.badgeClass
                          }`}
                        >
                          {isGcpIssueStatus(acc.gcpStatus) && !(isRtExp && acc.gcpStatus === 'project_suspended') ? (
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <Cloud className="w-2.5 h-2.5 shrink-0" />
                          )}
                          <span>
                            {isValReq
                              ? '需扫码验证'
                              : isRtExp && acc.gcpStatus === 'project_suspended'
                              ? '未检测'
                              : gcpMeta.shortLabel || gcpMeta.label}
                          </span>
                        </button>
                      )}

                      {unsupRegionLabel && acc.gcpStatus !== 'region_unsupported' && (
                        <button
                          type="button"
                          onClick={() => onOpenDrawer(acc, 'gcp')}
                          title={`账号归属地「${unsupRegionLabel}」不被反重力支持，当前仅为代理节点或非专属检测结果；建议核对 Terms 归属地或申请改区`}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10.5px] bg-orange-500/15 text-orange-300 border border-orange-500/35"
                        >
                          <span>⚠️ 地区不支持</span>
                        </button>
                      )}

                      {isValReq && onOpenVerifyUrl ? (
                        <button
                          type="button"
                          onClick={() => onOpenVerifyUrl(acc, 'https://g.co/verifyaccount')}
                          title="该账号触发 Google 验证（Verify your account / 无需申诉）；点击在独立隔离浏览器直接打开反重力扫码/手机验证页"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border border-amber-500/40 font-medium transition"
                        >
                          <span>📱 去验证</span>
                        </button>
                      ) : isRtExp ? (
                        <button
                          type="button"
                          onClick={() => onExtractRtAndCheck(acc)}
                          title="反重力 RT 已失效或被撤销；点击在独立浏览器重新授权提取最新 RT 并秒测"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border border-cyan-500/35 font-medium transition"
                        >
                          <span>⚡ 提取RT</span>
                        </button>
                      ) : isRegionBad && !needsAppeal && onOpenVerifyUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenVerifyUrl(acc, 'https://policies.google.com/country-association-form')
                          }
                          title="该账号或节点地区不被反重力支持（UNSUPPORTED_LOCATION）；点击在独立浏览器打开 Google 关联国家改区申请表单"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] bg-orange-500/20 hover:bg-orange-500/35 text-orange-300 border border-orange-500/40 font-medium transition"
                        >
                          <span>🌍 去改区</span>
                        </button>
                      ) : needsAppeal && onOpenAppealModal ? (
                        <button
                          type="button"
                          onClick={() => onOpenAppealModal(acc)}
                          title="账号被封或GCP停用？点击直接打开官方人工复核与申诉网页（支持独立浏览器免登打开）"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 border border-rose-500/40 font-medium transition"
                        >
                          <ShieldAlert className="w-2.5 h-2.5 text-rose-400 shrink-0" />
                          <span>申诉</span>
                        </button>
                      ) : !acc.rtToken && !acc.rtJson && plat === 'google' ? (
                        <button
                          type="button"
                          onClick={() => onExtractRtAndCheck(acc)}
                          title="尚未绑定 RT；点击在后台静默登录并提取 RT JSON（不控制鼠标）"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border border-cyan-500/35 font-medium transition"
                        >
                          <span>⚡ 取RT</span>
                        </button>
                      ) : null}
                    </div>

                    {quickOAuthId === acc.id ? (
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <span
                          title={
                            oauthLiveStatus?.accountId === acc.id
                              ? oauthLiveStatus.message
                              : '正在后台静默登录并提取 RT（不控制鼠标）...'
                          }
                          className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[11px] border max-w-44 truncate ${
                            oauthLiveStatus?.accountId === acc.id && oauthLiveStatus.isWarning
                              ? 'bg-amber-500/15 text-amber-200 border-amber-500/35'
                              : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                          }`}
                        >
                          <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" />
                          <span className="truncate">
                            {oauthLiveStatus?.accountId === acc.id
                              ? oauthLiveStatus.message
                              : '自动取RT中'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onCancelQuickOAuth(acc.id)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-rose-600 hover:bg-rose-500 text-[11px] text-white font-medium shrink-0"
                        >
                          <X className="w-2.5 h-2.5" />
                          中断
                        </button>
                      </div>
                    ) : (
                      /* Progressive Disclosure: Secondary action buttons reveal on row hover */
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        {(acc.rtToken || acc.rtJson) && (
                          <button
                            type="button"
                            onClick={() => {
                              const agy = buildAgyTokenJson(
                                acc.rtToken,
                                acc.rtJson,
                                acc.email,
                                true
                              );
                              if (agy) {
                                copyToClipboard(agy);
                                showToast(
                                  `已复制 ${acc.email} 的 agy/Magpie 导入 JSON（可直接粘贴到 Magpie 导入框）`,
                                  'success'
                                );
                              } else {
                                showToast('未检测到有效的 refresh_token', 'warning');
                              }
                            }}
                            title="一键复制 agy/Magpie 导入格式 JSON（直接粘贴到 Magpie 导入框）"
                            className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-[11px] text-emerald-300 border border-emerald-500/35 transition font-medium"
                          >
                            Magpie
                          </button>
                        )}
                        {acc.rtJson && (
                          <button
                            type="button"
                            onClick={() => {
                              copyToClipboard(acc.rtJson);
                              showToast(`已复制 ${acc.email} 的完整 RT JSON`);
                            }}
                            className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700 transition"
                          >
                            JSON
                          </button>
                        )}
                        {acc.rtToken && (
                          <button
                            type="button"
                            onClick={() => {
                              copyToClipboard(acc.rtToken);
                              showToast(`已复制 ${acc.email} 的 refresh_token`);
                            }}
                            className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-indigo-300 border border-slate-700 transition"
                          >
                            拷RT
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onExtractRtAndCheck(acc)}
                          title="在隔离浏览器授权获取最新完整 RT JSON 并实测 200/403"
                          className={`opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] border transition ${
                            !acc.rtJson || acc.rtStatus === 'expired'
                              ? 'bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border-cyan-500/35'
                              : 'bg-slate-800 hover:bg-cyan-600/20 text-cyan-300 border-slate-700'
                          }`}
                        >
                          <Zap className="w-2.5 h-2.5 shrink-0" />
                          <span>{acc.rtJson ? '重取' : '取RT'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onCheckSingleGcp(acc)}
                          title="立即检测 GCP 与 200/403 状态"
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.2 rounded bg-slate-800 hover:bg-cyan-500/20 text-[11px] text-slate-400 hover:text-cyan-300 border border-slate-700/80 transition"
                        >
                          测GCP
                        </button>
                        {onFetchSingleRegion && plat === 'google' && (
                          fetchingRegionId === acc.id ? (
                            <button
                              type="button"
                              onClick={() => onCancelFetchRegion?.(acc.id)}
                              title="正在后台查地区，点击中断"
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-emerald-600/20 text-[11px] text-emerald-300 border border-emerald-500/35 transition"
                            >
                              <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" />
                              <span>中断查区</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onFetchSingleRegion(acc)}
                              title="后台自动访问 policies.google.com/terms 查询并同步账号归属地（未登录时自动登录+2FA）"
                              className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-slate-800 hover:bg-emerald-500/20 text-[11px] text-slate-400 hover:text-emerald-300 border border-slate-700/80 transition"
                            >
                              <Globe className="w-2.5 h-2.5 shrink-0" />
                              <span>查地区</span>
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                )}
              </td>

              {/* 9. Paired Inventory Switcher + Security Hygiene Column */}
              <td className={`${cellPad} ${cellX} align-middle whitespace-nowrap space-y-1`}>
                <div className="flex items-center gap-1.5">
                  <div
                    className="relative inline-block"
                    ref={openInventoryMenuId === acc.id ? menuContainerRef : undefined}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenInventoryMenuId((prev) => (prev === acc.id ? null : acc.id))
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] border font-medium whitespace-nowrap transition ${
                        invBucket === 'off_shelf'
                          ? 'bg-rose-500/12 text-rose-300 border-rose-500/30 hover:bg-rose-500/20'
                          : invBucket === 'self_use'
                          ? 'bg-violet-500/15 text-violet-300 border-violet-500/30 hover:bg-violet-500/25'
                          : invBucket === 'sold'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                          : invBucket === 'warming'
                          ? 'bg-amber-500/18 text-amber-200 border-amber-500/40 hover:bg-amber-500/30'
                          : 'bg-sky-500/15 text-sky-200 border-sky-500/30 hover:bg-sky-500/25'
                      }`}
                      title={
                        invBucket === 'warming'
                          ? '风控养号组（新入库/风控观察期内，满期后自动移入待售库存；点击可快捷修改）'
                          : '点击快速切换库存归属状态'
                      }
                    >
                      <span>
                        {invBucket === 'off_shelf'
                          ? '已下架'
                          : invBucket === 'self_use'
                          ? '自用留存'
                          : invBucket === 'sold'
                          ? '已售出'
                          : invBucket === 'warming'
                          ? '风控养号'
                          : '待售库存'}
                      </span>
                      <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
                    </button>

                    {openInventoryMenuId === acc.id && (
                      <div className="absolute right-0 mt-1 w-44 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1 z-40 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenInventoryMenuId(null);
                            onQuickChangeSaleStatus(acc, 'in_stock');
                          }}
                          className="w-full px-3 py-1.5 text-left text-sky-300 hover:bg-slate-800 flex items-center justify-between"
                        >
                          <span>📦 待售库存 (直接待售)</span>
                          {invBucket === 'in_stock' && (
                            <Check className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenInventoryMenuId(null);
                            onQuickChangeSaleStatus(acc, 'warming');
                          }}
                          className="w-full px-3 py-1.5 text-left text-amber-300 hover:bg-slate-800 flex items-center justify-between"
                        >
                          <span>⏳ 风控养号 (满期自动待售)</span>
                          {invBucket === 'warming' && (
                            <Check className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenInventoryMenuId(null);
                            onQuickChangeSaleStatus(acc, 'self_use');
                          }}
                          className="w-full px-3 py-1.5 text-left text-violet-300 hover:bg-slate-800 flex items-center justify-between"
                        >
                          <span>🏠 自用留存 (不售出)</span>
                          {invBucket === 'self_use' && <Check className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenInventoryMenuId(null);
                            onQuickChangeSaleStatus(acc, 'disabled');
                          }}
                          className="w-full px-3 py-1.5 text-left text-rose-300 hover:bg-slate-800 flex items-center justify-between"
                        >
                          <span>🚫 下架不可售</span>
                          {invBucket === 'off_shelf' && <Check className="w-3 h-3" />}
                        </button>
                        <div className="my-1 border-t border-slate-800" />
                        {!isSold && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenInventoryMenuId(null);
                              onOpenSale(acc);
                            }}
                            className="w-full px-3 py-1.5 text-left text-amber-300 hover:bg-slate-800 flex items-center gap-1.5"
                          >
                            <ShoppingBag className="w-3 h-3" />
                            <span>登记出号交付...</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setOpenInventoryMenuId(null);
                            onOpenDrawer(acc, 'sale');
                          }}
                          className="w-full px-3 py-1.5 text-left text-slate-300 hover:bg-slate-800"
                        >
                          编辑买家 / 交付详情...
                        </button>
                      </div>
                    )}
                  </div>

                  {acc.buyerInfo ? (() => {
                    const bMeta = getBuyerBadgeMeta(acc.buyerInfo);
                    return (
                      <span
                        title={`买家 / 出号渠道: ${acc.buyerInfo}`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono text-[10.5px] border truncate max-w-28 ${bMeta.badgeCls}`}
                      >
                        <span className="shrink-0">{bMeta.icon}</span>
                        <span className="truncate">{acc.buyerInfo}</span>
                      </span>
                    );
                  })() : isSelfUse && selfUseDays ? (
                    <span className="text-[11px] text-emerald-400/80">{selfUseDays}</span>
                  ) : null}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQuickCred(acc, !acc.secPwdChanged ? 'password' : 'twoFaSecret')
                    }
                    className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[11px] border whitespace-nowrap ${secMeta.badgeClass}`}
                    title={`安全状态: ${secMeta.label}（密:${acc.secPwdChanged ? '✓' : '×'} 辅:${
                      acc.secRecoveryChanged ? '✓' : '×'
                    } 2FA:${acc.sec2faReset ? '✓' : '×'}）`}
                  >
                    {acc.securityStatus === 'secured' ? (
                      <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-2.5 h-2.5 shrink-0" />
                    )}
                    <span>{secMeta.shortLabel || secMeta.label}</span>
                  </button>

                  {acc.securityStatus !== 'secured' && (
                    <button
                      type="button"
                      onClick={() => onQuickMarkSecured(acc)}
                      title="一键标记为已改安全"
                      className="p-0.5 rounded bg-slate-800 hover:bg-emerald-600/25 text-slate-400 hover:text-emerald-300 border border-slate-700 opacity-0 group-hover:opacity-100 transition"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </td>

              {/* 10. Quick Row Actions (Always sticky on right across all desktop resolutions!) */}
              <td
                className={`${cellPad} pl-2 pr-3 text-right align-middle whitespace-nowrap sticky right-0 z-10 ${stickyBg} shadow-[-8px_0_16px_-8px_rgba(0,0,0,0.7)]`}
              >
                <div className="inline-flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const line = formatAccountLine(acc, defaultExportTemplate, { emptyPlaceholder: '无', collapseDelimiters: true });
                      copyToClipboard(line);
                      showToast(`已复制单号卡密: ${acc.email}（右键可拷买家完整卡片）`);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const line = formatAccountLine(acc, defaultExportTemplate, { emptyPlaceholder: '无', collapseDelimiters: true });
                      const card = generateCustomerDeliveryCard(line, defaultExportTemplate);
                      copyToClipboard(card);
                      showToast(`已复制【买家完整交付卡片(带格式说明)】: ${acc.email}`, 'success');
                    }}
                    title={`左键：一键复制单号卡密串（缺项补“无”不重叠横杠）\n右键：直接复制买家完整交付卡片（含各段格式说明）`}
                    className="px-2 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/25 text-[11px] font-medium transition cursor-pointer"
                  >
                    拷串
                  </button>

                  {!isSold && !isIssue && !isDisabledStock && (
                    <button
                      type="button"
                      onClick={() => onOpenSale(acc)}
                      title="登记售出并一键复制买家交付串"
                      className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/25 text-[11px] transition"
                    >
                      出号
                    </button>
                  )}

                  {isValReq && onOpenVerifyUrl ? (
                    <button
                      type="button"
                      onClick={() => onOpenVerifyUrl(acc, 'https://g.co/verifyaccount')}
                      title="需完成 Google 扫码/手机验证（无需申诉）；点击在独立浏览器直达验证页"
                      className="px-2 py-1 rounded-lg bg-amber-500/18 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-[11px] font-medium transition"
                    >
                      去验证
                    </button>
                  ) : isRtExp ? (
                    <button
                      type="button"
                      onClick={() => onExtractRtAndCheck(acc)}
                      title="反重力 RT 已失效；点击在独立浏览器重新授权提取新 RT"
                      className="px-2 py-1 rounded-lg bg-cyan-500/18 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 text-[11px] font-medium transition"
                    >
                      重取RT
                    </button>
                  ) : needsAppeal && onOpenAppealModal ? (
                    <button
                      type="button"
                      onClick={() => onOpenAppealModal(acc)}
                      title="打开官方 GCP / 反重力封禁申诉通道（支持独立浏览器免登打开）"
                      className="px-2 py-1 rounded-lg bg-rose-500/18 hover:bg-rose-500/30 text-rose-300 border border-rose-500/25 text-[11px] font-medium transition"
                    >
                      申诉
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() =>
                      onOpenDrawer(acc, plat === 'chatgpt' || plat === 'claude' ? 'openai' : 'basic')
                    }
                    title="编辑详情 / 凭证历史 / OpenAI / Claude / RT / GCP"
                    className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 border border-white/[0.08] transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
};
