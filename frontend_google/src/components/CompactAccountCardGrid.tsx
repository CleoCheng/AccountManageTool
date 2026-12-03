import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  MessageSquareText,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Zap,
  Cloud,
  AlertTriangle,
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
  PLATFORM_MAP,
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
  generateCustomerDeliveryCard,
  getExportTemplateExplanation,
} from '../types';
import { copyToClipboard, formatAccountLine, isMobileEnvironment } from '../rpc';
import { getAccountInventoryBucket } from '../services/accountFilters';
import { BrandIcon } from './BrandIcon';
import { DrawerTab } from './AccountDrawer';
import { QuickFocusField } from './QuickCredentialModal';

interface CompactAccountCardGridProps {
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
  onToggleSelect: (id: number, shiftKey?: boolean) => void;
  onToggleRevealPwd: (id: number) => void;
  onCopyTotp: (acc: AccountDto) => void;
  onOpenQuickCred: (acc: AccountDto, focus?: QuickFocusField) => void;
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

export const CompactAccountCardGrid: React.FC<CompactAccountCardGridProps> = ({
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
  onToggleSelect,
  onToggleRevealPwd,
  onCopyTotp,
  onOpenQuickCred,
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

  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (openMenuId === null) return;
    const onDown = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openMenuId]);

  return (
    <div className="p-2.5 md:p-3.5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 md:gap-3 overflow-x-hidden">
      {accounts.map((acc, idx) => {
        const plat = normalizePlatformClient(acc.platform);
        const platMeta = PLATFORM_MAP[plat] || PLATFORM_MAP.google;
        const groupName = getEffectiveGroup(acc);
        const groupColorKey = groupName ? groupColorMap.get(groupName) || 'violet' : 'violet';
        const groupStyle = GROUP_COLOR_STYLES[groupColorKey] || GROUP_COLOR_STYLES.violet;

        const isIssue = isAccountIssueStatus(acc.accountStatus);
        const isBanned = acc.accountStatus === 'banned';
        const isStolen = acc.accountStatus === 'stolen';
        const isFatalIssue = acc.accountStatus === 'banned' || acc.accountStatus === 'stolen';
        const isSold = acc.saleStatus === 'sold';
        const isSelfUse = acc.saleStatus === 'self_use';
        const invBucket = getAccountInventoryBucket(acc);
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
        const rawBatch = (acc.batchTag || '').trim();
        const sourceText = rawBatch;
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

        return (
          <div
            key={acc.id}
            className={`relative rounded-2xl border p-3 flex flex-col justify-between gap-2 transition ${
              openMenuId === acc.id ? 'z-30 ' : ''
            }${
              selectedIds.has(acc.id)
                ? 'bg-indigo-500/[0.1] border-indigo-500/45 ring-1 ring-indigo-500/25'
                : isBanned
                ? 'bg-rose-500/[0.06] border-rose-500/25'
                : isStolen
                ? 'bg-purple-500/[0.06] border-purple-500/25'
                : isIssue
                ? 'bg-amber-500/[0.05] border-amber-500/25'
                : isSold && openMenuId !== acc.id
                ? 'bg-white/[0.015] border-white/[0.05] opacity-75 hover:opacity-100'
                : isSold
                ? 'bg-[#101727] border-white/[0.12]'
                : 'bg-[#101727]/85 border-white/[0.07] hover:border-white/[0.14]'
            }`}
          >
            {/* Top Bar: Checkbox + #Index + Platform + Group + Inventory */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <input
                  type="checkbox"
                  checked={selectedIds.has(acc.id)}
                  onChange={() => {}}
                  onClick={(e) => onToggleSelect(acc.id, e.shiftKey)}
                  title="点击勾选；按住 Shift 键点击可连续区间多选"
                  className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500 shrink-0 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-slate-500">#{idx + 1}</span>

                {!isMobileEnvironment && (
                  <button
                    type="button"
                    onClick={() => onLaunchBrowser(acc)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border transition ${
                      acc.browserRunning
                        ? 'bg-emerald-500/18 text-emerald-200 border-emerald-500/35'
                        : 'bg-violet-500/15 hover:bg-violet-500/28 text-violet-200 border-violet-500/30'
                    }`}
                  >
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    <span>
                      {acc.browserRunning
                        ? '运行中'
                        : plat === 'chatgpt'
                        ? '开GPT窗'
                        : plat === 'claude'
                        ? '开Claude窗'
                        : '隔离登录'}
                    </span>
                  </button>
                )}

                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold border ${platMeta.badgeClass}`}
                >
                  <BrandIcon platform={acc.platform} size="xs" withContainer={false} />
                  <span>
                    {plat === 'chatgpt'
                      ? 'GPT'
                      : plat === 'claude'
                      ? 'Claude'
                      : plat === 'other'
                      ? '其它'
                      : 'Google'}
                  </span>
                </span>

                {groupName ? (
                  <button
                    type="button"
                    onClick={() => onOpenAssignGroup(acc)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] border font-medium truncate max-w-28 ${groupStyle.pill}`}
                    title={`分组: ${groupName}（点击修改）`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${groupStyle.dot}`} />
                    <span className="truncate">{groupName}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenAssignGroup(acc)}
                    className="px-1.5 py-0.5 rounded-md text-[10.5px] text-slate-500 hover:text-indigo-300 bg-white/[0.03] border border-white/[0.07] hover:border-indigo-500/30 transition"
                  >
                    + 分组
                  </button>
                )}
              </div>

              {/* Dedicated Inventory Classification Pill */}
              <div
                className="relative shrink-0"
                ref={openMenuId === acc.id ? menuRef : undefined}
              >
                <button
                  type="button"
                  onClick={() => setOpenMenuId((prev) => (prev === acc.id ? null : acc.id))}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border font-medium whitespace-nowrap ${
                    invBucket === 'off_shelf'
                      ? 'bg-rose-500/12 text-rose-300 border-rose-500/30'
                      : invBucket === 'self_use'
                      ? 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                      : invBucket === 'sold'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : invBucket === 'warming'
                      ? 'bg-amber-500/18 text-amber-200 border-amber-500/40'
                      : 'bg-sky-500/15 text-sky-200 border-sky-500/30'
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
                      ? `自用中${selfUseDays ? ` · ${selfUseDays}` : ''}`
                      : invBucket === 'sold'
                      ? acc.buyerInfo
                        ? `已售 · ${acc.buyerInfo}`
                        : '已售出'
                      : invBucket === 'warming'
                      ? '风控养号'
                      : '待售库存'}
                  </span>
                  <ChevronDown className="w-3 h-3 opacity-70" />
                </button>

                {openMenuId === acc.id && (
                  <div className="absolute right-0 mt-1 w-44 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1 z-40 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        onQuickChangeSaleStatus(acc, 'in_stock');
                      }}
                      className="w-full px-3 py-1.5 text-left text-sky-300 hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>📦 待售库存 (直接待售)</span>
                      {invBucket === 'in_stock' && <Check className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        onQuickChangeSaleStatus(acc, 'warming');
                      }}
                      className="w-full px-3 py-1.5 text-left text-amber-300 hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>⏳ 风控养号 (满期自动待售)</span>
                      {invBucket === 'warming' && <Check className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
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
                        setOpenMenuId(null);
                        onQuickChangeSaleStatus(acc, 'disabled');
                      }}
                      className="w-full px-3 py-1.5 text-left text-rose-300 hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>🚫 下架不可售</span>
                      {invBucket === 'off_shelf' && <Check className="w-3 h-3" />}
                    </button>
                    {!isSold && (
                      <>
                        <div className="my-1 border-t border-slate-800" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onOpenSale(acc);
                          }}
                          className="w-full px-3 py-1.5 text-left text-amber-300 hover:bg-slate-800 flex items-center gap-1.5"
                        >
                          <ShoppingBag className="w-3 h-3" />
                          <span>登记出号交付...</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Identity Row: Optional Alias + Full Unmasked Email + Region/Year/Security */}
            <div>
              {customAlias && (
                <div className="text-xs font-semibold text-indigo-200 truncate mb-0.5">
                  [{customAlias}]
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    copyToClipboard(acc.email);
                    showToast(
                      isEmailMasked
                        ? `已复制真实账号: ${acc.email} (明文)`
                        : `已复制账号: ${acc.email}`
                    );
                  }}
                  className="font-mono text-[12.5px] font-semibold text-slate-100 hover:text-indigo-300 text-left break-all leading-snug flex items-center gap-1.5"
                  title={
                    isEmailMasked
                      ? `点击复制真实完整邮箱: ${acc.email} (当前处于防窥脱敏)`
                      : "点击复制完整邮箱"
                  }
                >
                  <span>{displayEmail}</span>
                  <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                </button>

                {maskEmail && (
                  <button
                    type="button"
                    onClick={() => onToggleRevealEmail?.(acc.id)}
                    title={isEmailMasked ? '临时显示该卡片完整邮箱' : '恢复隐藏该卡片邮箱'}
                    className={`p-1 rounded-md transition shrink-0 ${
                      isEmailMasked
                        ? 'text-slate-400 hover:text-cyan-300 hover:bg-white/[0.08]'
                        : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    }`}
                  >
                    {isEmailMasked ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <button
                  type="button"
                  onClick={() => onOpenRowStatus(acc)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] border transition ${
                    isIssue
                      ? acctStatusMeta.badgeClass
                      : 'bg-white/[0.03] text-emerald-300/85 border-white/[0.06] hover:border-emerald-500/30'
                  }`}
                  title="点击标记封号/被盗/绑定游戏"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isIssue ? acctStatusMeta.dotClass : 'bg-emerald-400'
                    }`}
                  />
                  <span>{isIssue ? acctStatusMeta.shortLabel || acctStatusMeta.label : '正常'}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenQuickCred(acc, !acc.secPwdChanged ? 'password' : 'twoFaSecret')
                  }
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] border ${secMeta.badgeClass}`}
                >
                  {acc.securityStatus === 'secured' ? (
                    <ShieldCheck className="w-2.5 h-2.5" />
                  ) : (
                    <ShieldAlert className="w-2.5 h-2.5" />
                  )}
                  <span>{secMeta.shortLabel || secMeta.label}</span>
                </button>

                {acc.region && (
                  unsupRegionLabel ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenVerifyUrl
                          ? onOpenVerifyUrl(acc, 'https://policies.google.com/terms')
                          : onOpenDrawer(acc, 'basic')
                      }
                      title={`⚠️ 账号地区「${unsupRegionLabel}」不被反重力支持；点击查看 Google Terms 归属地`}
                      className="px-1.5 py-0.5 rounded-md bg-orange-500/15 text-orange-300 border border-orange-500/35 text-[10.5px] cursor-pointer"
                    >
                      🌍 {acc.region}(不支持)
                    </button>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[10.5px]">
                      {acc.region}
                    </span>
                  )
                )}
                {acc.regYear && (
                  <span className="text-slate-400 text-[10.5px] font-mono">
                    {acc.regYear}
                  </span>
                )}
                {subMeta ? (
                  <button
                    type="button"
                    onClick={() => (onOpenQuickSubscription ? onOpenQuickSubscription(acc) : onOpenDrawer(acc, 'basic'))}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold border whitespace-nowrap cursor-pointer transition ${subMeta.badgeClass}`}
                    title={`账号订阅计划: ${subMeta.label}（点击快捷修改或清空订阅）`}
                  >
                    <span>{subMeta.icon || '⭐'}</span>
                    <span>{subMeta.shortLabel}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenQuickSubscription?.(acc)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-medium border border-dashed border-white/[0.1] hover:border-indigo-500/50 bg-transparent hover:bg-indigo-500/10 text-slate-500 hover:text-indigo-300 transition cursor-pointer"
                    title="点击快捷设置该账号的订阅（如 Pixel 6/12/24月、Jio 18月、学生免费12月、Ultra 等）"
                  >
                    <Sparkles className="w-2.5 h-2.5 text-amber-400/70" />
                    <span>+订阅</span>
                  </button>
                )}
                {(() => {
                  const badge = getStockInBadgeDisplay(stockInMeta, acc.accountStatus);
                  const toneCls =
                    badge.tone === 'orange'
                      ? 'bg-orange-500/10 text-orange-300 border-orange-500/20'
                      : badge.tone === 'emerald'
                      ? 'bg-emerald-500/[0.07] text-emerald-300/85 border-emerald-500/15'
                      : 'bg-amber-500/[0.08] text-amber-300/90 border-amber-500/20';
                  return (
                    <span
                      onClick={() => onOpenQuickMeta(acc)}
                      title={`${stockInMeta.fullTitle}\n（点击快速校准入库时间）`}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-mono border cursor-pointer ${toneCls}`}
                    >
                      <span>
                        {badge.primaryText}
                        {badge.secondaryText ? ` ${badge.secondaryText}` : ''}
                      </span>
                    </span>
                  );
                })()}
                {gameTagText && (
                  <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/12 text-indigo-300 border border-indigo-500/20 text-[10.5px] truncate max-w-36">
                    {gameTagText}
                  </span>
                )}
              </div>
              {acc.issueNotes && (
                <div className="mt-1.5 px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-300 truncate">
                  ⚠ {acc.issueNotes}
                </div>
              )}
            </div>

            {/* Borderless Sleek Source · Price · Notes Strip */}
            <div
              onClick={() => onOpenQuickMeta(acc)}
              className="rounded-lg hover:bg-white/[0.04] px-1.5 py-1 -mx-0.5 cursor-pointer transition flex flex-wrap items-center justify-between gap-1.5 text-[11px]"
              title="点击快速编辑来源渠道、进销价格与备注"
            >
              {hasAnyMeta ? (
                <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                  {costStr && (
                    <span className="font-mono text-[11px] text-amber-300/95">
                      进 {costStr}
                    </span>
                  )}
                  {saleStr && (
                    <span className="font-mono text-[11px] font-semibold text-emerald-300/95">
                      售 {saleStr}
                    </span>
                  )}
                  {acc.buyerInfo && (() => {
                    const bMeta = getBuyerBadgeMeta(acc.buyerInfo);
                    return (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono text-[10.5px] border truncate max-w-36 ${bMeta.badgeCls}`}
                        title={`买家 / 出号渠道: ${acc.buyerInfo}`}
                      >
                        <span className="shrink-0">{bMeta.icon}</span>
                        <span className="truncate">{acc.buyerInfo}</span>
                      </span>
                    );
                  })()}
                  {sourceText && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-white/[0.05] text-slate-300 text-[10.5px] max-w-36 truncate">
                      <Package className="w-2.5 h-2.5 text-cyan-400/80 shrink-0" />
                      <span className="truncate">{sourceText}</span>
                    </span>
                  )}
                  {noteText && (
                    <span className="inline-flex items-center gap-1 text-slate-400 truncate max-w-full">
                      <MessageSquareText className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className="truncate">{noteText}</span>
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[10.5px] text-slate-500">+ 补录来源渠道 / 进价 / 备注</span>
              )}
              <Edit3 className="w-3 h-3 text-slate-500 shrink-0" />
            </div>

            {/* Unified Frosted Credentials + Live 2FA Row (No overlap on narrow screens!) */}
            <div className="flex items-center justify-between gap-2 bg-white/[0.03] rounded-xl p-2.5 border border-white/[0.05]">
              <div className="min-w-0 flex-1 space-y-1 overflow-hidden">
                <div className="flex flex-wrap items-center gap-1 min-w-0">
                  <span className="font-mono text-xs text-slate-200 truncate max-w-[104px] sm:max-w-28">
                    {acc.password
                      ? showPlainPwd
                        ? acc.password
                        : '••••••••'
                      : '未设密码(SSO)'}
                  </span>
                  {acc.password && maskSensitiveFields && (
                    <button
                      type="button"
                      onClick={() => onToggleRevealPwd(acc.id)}
                      className="p-0.5 rounded text-slate-400 hover:text-indigo-300 shrink-0"
                      title={showPlainPwd ? '隐藏本行密码' : '仅显示本行密码'}
                    >
                      {showPlainPwd ? (
                        <EyeOff className="w-3 h-3" />
                      ) : (
                        <Eye className="w-3 h-3" />
                      )}
                    </button>
                  )}
                  {acc.password && (
                    <button
                      type="button"
                      onClick={() => {
                        copyToClipboard(acc.password);
                        showToast(`已复制密码 (${acc.email})`);
                      }}
                      className="px-1.5 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-indigo-300 border border-white/[0.08] shrink-0 whitespace-nowrap"
                    >
                      复制
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenQuickCred(acc, 'password')}
                    className="px-1.5 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] text-[10.5px] text-slate-300 border border-white/[0.07] shrink-0 whitespace-nowrap"
                  >
                    改密
                  </button>
                </div>

                {acc.recoveryEmail ? (
                  <button
                    type="button"
                    onClick={() => {
                      copyToClipboard(acc.recoveryEmail);
                      showToast(
                        isEmailMasked
                          ? `已复制真实辅助邮箱: ${acc.recoveryEmail} (明文)`
                          : `已复制辅助邮箱: ${acc.recoveryEmail}`
                      );
                    }}
                    title={
                      isEmailMasked
                        ? `辅助邮箱: ${acc.recoveryEmail} (点击复制真实明文)`
                        : `辅助邮箱: ${acc.recoveryEmail}`
                    }
                    className="text-[11px] font-mono text-slate-400 hover:text-slate-200 truncate block max-w-full"
                  >
                    辅: {displayRecoveryEmail}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenQuickCred(acc, 'recoveryEmail')}
                    className="text-[11px] text-slate-500 hover:text-indigo-400"
                  >
                    + 辅助邮箱
                  </button>
                )}
              </div>

              {/* Live 2FA Capsule */}
              <div className="shrink-0">
                {acc.currentTotp ? (
                  <button
                    type="button"
                    onClick={() => onCopyTotp(acc)}
                    className={`flex flex-col items-end px-2.5 py-1 rounded-lg border transition ${
                      totpCritical
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                        : totpWarn
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-mono font-bold text-sm whitespace-nowrap">
                      <span>
                        {acc.currentTotp.slice(0, 3)} {acc.currentTotp.slice(3)}
                      </span>
                      <Copy className="w-3 h-3 opacity-80" />
                    </div>
                    <div className="w-full h-1 rounded-full bg-slate-900 overflow-hidden mt-0.5">
                      <div
                        className={`h-full transition-all duration-700 ${
                          totpCritical
                            ? 'bg-rose-400'
                            : totpWarn
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        }`}
                        style={{ width: `${(totpRemaining / 30) * 100}%` }}
                      />
                    </div>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenQuickCred(acc, 'twoFaSecret')}
                    className="px-2 py-1 rounded-lg bg-transparent text-[11px] text-slate-500 hover:text-indigo-300 border border-dashed border-white/[0.1] hover:border-indigo-500/40"
                  >
                    + 2FA
                  </button>
                )}
              </div>
            </div>

            {/* Platform-Adaptive AI Capability Strip */}
            {plat === 'chatgpt' || plat === 'claude' ? (
              <div className="flex items-center justify-between gap-1.5 flex-wrap text-[11px]">
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onOpenDrawer(acc, 'openai')}
                    className={`px-2 py-0.5 rounded-md border font-semibold ${gptPlanMeta.badgeClass}`}
                  >
                    {gptPlanMeta.label}
                  </button>
                  <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 text-[11px]">
                    {plat === 'claude'
                      ? CLAUDE_AUTH_MAP[acc.openaiAuthType || 'google_sso'] || 'Google快捷登'
                      : OPENAI_AUTH_MAP[acc.openaiAuthType || 'password'] || '密码直登'}
                  </span>
                  {acc.openaiPlanExpireAt && (
                    <span className="text-[11px] font-mono text-slate-400">
                      至 {acc.openaiPlanExpireAt.slice(0, 10)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {acc.openaiApiKey && (
                    <button
                      type="button"
                      onClick={() => {
                        copyToClipboard(acc.openaiApiKey);
                        showToast(
                          `已复制 ${plat === 'claude' ? 'Claude' : 'OpenAI'} API Key (${acc.email})`
                        );
                      }}
                      className="px-1.5 py-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/30 text-[11px]"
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
                            plat === 'claude' ? 'Claude SessionKey' : 'ChatGPT AccessToken'
                          } (${acc.email})`
                        );
                      }}
                      className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-[11px]"
                    >
                      {plat === 'claude' ? '拷Session' : '拷Token'}
                    </button>
                  )}
                  {acc.openaiApiKey || acc.openaiAccessToken ? (
                    <button
                      type="button"
                      disabled={checkingOpenAiIds.has(acc.id)}
                      onClick={() => onCheckSingleOpenAi(acc)}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-emerald-600/25 text-slate-300 hover:text-emerald-200 border border-slate-700 text-[11px]"
                    >
                      {checkingOpenAiIds.has(acc.id) ? '测活中...' : '测活'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenDrawer(acc, 'openai')}
                      className="text-[11px] text-slate-500 hover:text-emerald-300"
                    >
                      {plat === 'claude' ? '+录Session/Key' : '+录Token/Key'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1.5 flex-wrap text-[11px]">
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onOpenDrawer(acc, 'rt')}
                    className={`px-1.5 py-0.5 rounded border text-[11px] ${
                      isValReq
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : rtMeta.badgeClass
                    }`}
                  >
                    {isValReq ? '需验证' : rtMeta.shortLabel || rtMeta.label}
                    {acc.rtTier ? `·${acc.rtTier}` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDrawer(acc, 'gcp')}
                    title={acc.gcpNotes || acc.gcpProjectId || '点击查看 GCP 详情'}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[11px] ${
                      isValReq
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : isRtExp && acc.gcpStatus === 'project_suspended'
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : gcpMeta.badgeClass
                    }`}
                  >
                    {isGcpIssueStatus(acc.gcpStatus) && !(isRtExp && acc.gcpStatus === 'project_suspended') ? (
                      <AlertTriangle className="w-2.5 h-2.5" />
                    ) : (
                      <Cloud className="w-2.5 h-2.5" />
                    )}
                    <span>
                      {isValReq
                        ? '需扫码验证'
                        : isRtExp && acc.gcpStatus === 'project_suspended'
                        ? '未检测'
                        : gcpMeta.shortLabel || gcpMeta.label}
                    </span>
                  </button>

                  {unsupRegionLabel && acc.gcpStatus !== 'region_unsupported' && (
                    <button
                      type="button"
                      onClick={() => onOpenDrawer(acc, 'gcp')}
                      title={`账号地区「${unsupRegionLabel}」不被反重力支持`}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-orange-500/35 bg-orange-500/15 text-orange-300 text-[10.5px]"
                    >
                      <span>⚠️ 地区不支持</span>
                    </button>
                  )}

                  {!isMobileEnvironment && isValReq && onOpenVerifyUrl ? (
                    <button
                      type="button"
                      onClick={() => onOpenVerifyUrl(acc, 'https://g.co/verifyaccount')}
                      title="该账号需完成扫码/手机验证（无需申诉）；点击在独立浏览器直达实时验证页"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/28 text-amber-300 text-[11px] font-medium transition"
                    >
                      <span>📱 去验证</span>
                    </button>
                  ) : !isMobileEnvironment && isRtExp ? (
                    <button
                      type="button"
                      onClick={() => onExtractRtAndCheck(acc)}
                      title="反重力 RT 已失效或被撤销；点击在独立浏览器重新授权提取最新 RT 并秒测"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-cyan-500/30 bg-cyan-500/15 hover:bg-cyan-500/28 text-cyan-300 text-[11px] font-medium transition"
                    >
                      <span>⚡ 提取RT</span>
                    </button>
                  ) : !isMobileEnvironment && isRegionBad && !needsAppeal && onOpenVerifyUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenVerifyUrl(acc, 'https://policies.google.com/country-association-form')
                      }
                      title="该账号地区不被反重力支持；点击打开 Google 关联国家改区申请表单"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-orange-500/30 bg-orange-500/15 hover:bg-orange-500/28 text-orange-300 text-[11px] font-medium transition"
                    >
                      <span>🌍 去改区</span>
                    </button>
                  ) : needsAppeal && onOpenAppealModal ? (
                    <button
                      type="button"
                      onClick={() => onOpenAppealModal(acc)}
                      title="账号被封或GCP停用？点击直接打开官方人工复核与申诉网页"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/28 text-rose-300 text-[11px] font-medium transition"
                    >
                      <ShieldAlert className="w-2.5 h-2.5 text-rose-400" />
                      <span>申诉</span>
                    </button>
                  ) : !isMobileEnvironment && !acc.rtToken && !acc.rtJson && plat === 'google' ? (
                    <button
                      type="button"
                      onClick={() => onExtractRtAndCheck(acc)}
                      title="尚未绑定 RT；点击在后台静默登录并提取最新 RT（不控制鼠标）"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-cyan-500/30 bg-cyan-500/15 hover:bg-cyan-500/28 text-cyan-300 text-[11px] font-medium transition"
                    >
                      <span>⚡ 取RT</span>
                    </button>
                  ) : null}
                </div>

                <div className="flex items-center gap-1 min-w-0">
                  {quickOAuthId === acc.id ? (
                    <div className="flex items-center gap-1">
                      <span
                        title={
                          oauthLiveStatus?.accountId === acc.id
                            ? oauthLiveStatus.message
                            : '后台取RT中'
                        }
                        className={`px-1.5 py-0.5 rounded text-[11px] border max-w-36 truncate ${
                          oauthLiveStatus?.accountId === acc.id && oauthLiveStatus.isWarning
                            ? 'bg-amber-500/15 text-amber-200 border-amber-500/35'
                            : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                        }`}
                      >
                        {oauthLiveStatus?.accountId === acc.id
                          ? oauthLiveStatus.message
                          : '自动取RT中'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCancelQuickOAuth(acc.id)}
                        className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[11px] shrink-0"
                      >
                        中断
                      </button>
                    </div>
                  ) : (
                    <>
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
                          className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/35 text-[11px] font-medium"
                        >
                          Magpie
                        </button>
                      )}
                      {acc.rtJson && (
                        <button
                          type="button"
                          onClick={() => {
                            copyToClipboard(acc.rtJson);
                            showToast('已复制完整 RT JSON');
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                        >
                          JSON
                        </button>
                      )}
                      {!isMobileEnvironment && (
                        <button
                          type="button"
                          onClick={() => onExtractRtAndCheck(acc)}
                          className="px-1.5 py-0.5 rounded bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border border-cyan-500/30 text-[11px]"
                        >
                          {acc.rtJson ? '重取RT' : '取RT'}
                        </button>
                      )}
                      {!isMobileEnvironment && (
                        <button
                          type="button"
                          disabled={manualCheckingGcpIds.has(acc.id)}
                          onClick={() => onCheckSingleGcp(acc)}
                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-cyan-600/25 text-slate-300 border border-slate-700 text-[11px]"
                        >
                          {manualCheckingGcpIds.has(acc.id) ? (
                            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            '测GCP'
                          )}
                        </button>
                      )}
                      {!isMobileEnvironment && plat === 'google' && onFetchSingleRegion && (
                        fetchingRegionId === acc.id ? (
                          <button
                            type="button"
                            onClick={() => onCancelFetchRegion?.(acc.id)}
                            title={
                              regionLiveStatus?.accountId === acc.id
                                ? `${regionLiveStatus.message}（点击中断）`
                                : '正在后台查地区，点击中断'
                            }
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600/20 text-emerald-300 border border-emerald-500/35 text-[11px]"
                          >
                            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                            <span>中断查区</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onFetchSingleRegion(acc)}
                            title="后台自动访问 policies.google.com/terms 查询并保存账号关联国家/地区"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-emerald-600/25 text-emerald-300 border border-slate-700 text-[11px]"
                          >
                            <Globe className="w-2.5 h-2.5" />
                            <span>查地区</span>
                          </button>
                        )
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Action Footer */}
            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                {!isMobileEnvironment && (
                  <>
                    <button
                      type="button"
                      onClick={() => onLaunchBrowser(acc)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        acc.browserRunning
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/45'
                          : 'bg-violet-600/25 hover:bg-violet-600/40 text-violet-100 border-violet-500/45'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3 shrink-0" />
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
                        className="p-1 rounded-lg bg-slate-800 hover:bg-indigo-600/30 text-amber-300 border border-slate-700"
                        title="打开 OAuth 授权链接 / 外链接管"
                      >
                        <Zap className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenEnvConfig(acc)}
                      className={`px-1.5 py-1 rounded-lg text-[11px] border truncate max-w-24 ${
                        acc.browserProxy
                          ? 'bg-cyan-950/50 text-cyan-300 border-cyan-800/50'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                      title={acc.browserProxy ? `代理: ${acc.browserProxy}` : '配置专属代理与环境'}
                    >
                      {acc.browserProxy ? '●代理' : '直连'}
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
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
                  className="px-2 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 text-[11px] font-medium cursor-pointer"
                >
                  拷串
                </button>

                {!isSold && (
                  <button
                    type="button"
                    onClick={() => onOpenSale(acc)}
                    className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium"
                  >
                    出号
                  </button>
                )}

                {!isMobileEnvironment && isValReq && onOpenVerifyUrl ? (
                  <button
                    type="button"
                    onClick={() => onOpenVerifyUrl(acc, 'https://g.co/verifyaccount')}
                    title="需完成 Google 扫码/手机验证（无需申诉）；点击在独立浏览器直达实时验证页"
                    className="px-2 py-1 rounded-lg bg-amber-500/18 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-[11px] font-medium transition"
                  >
                    去验证
                  </button>
                ) : !isMobileEnvironment && isRtExp ? (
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
                    title="打开官方 GCP / 反重力封禁申诉通道"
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
                  className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 border border-white/[0.08]"
                  title="编辑详情"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
