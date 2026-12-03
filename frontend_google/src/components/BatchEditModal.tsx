import React, { useMemo, useState } from 'react';
import {
  AccountDto,
  AccountGroupDto,
  AdvancedBatchUpdateRequest,
  COMMON_GAME_PRESETS,
  SUBSCRIPTION_PLAN_PRESETS,
  SubscriptionPlanPreset,
} from '../types';
import { generateStrongPassword } from '../rpc';
import { GroupSelectField } from './GroupSelectField';
import { BuyerSelectField } from './BuyerSelectField';

interface Props {
  selectedAccounts: AccountDto[];
  customGroups: Array<AccountGroupDto & { count?: number }>;
  customSubscriptions?: SubscriptionPlanPreset[];
  recentBatchTags: string[];
  topRecoveryEmails?: string[];
  recentBuyers?: string[];
  onClose: () => void;
  onSubmit: (req: AdvancedBatchUpdateRequest) => Promise<void>;
  onGroupsUpdated?: (nextCustomGroups: AccountGroupDto[], nextAccounts?: AccountDto[]) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

type TabKey = 'commerce' | 'env' | 'status_sec';

const REGION_PRESETS = [
  'United States',
  'Japan',
  'Germany',
  'United Kingdom',
  'Vietnam',
  'Brazil',
  'Canada',
  'Taiwan',
  'Singapore',
];

const YEAR_PRESETS = ['2026', '2025', '2024', '2023', '2022', '2020', '老号'];

function toLocalDatetimeInputValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export const BatchEditModal: React.FC<Props> = ({
  selectedAccounts,
  customGroups,
  customSubscriptions = [],
  recentBatchTags,
  topRecoveryEmails = [],
  recentBuyers = [],
  onClose,
  onSubmit,
  onGroupsUpdated,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('commerce');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Tab 1: 来源 · 价格 · 备注 · 分组 · 入库时间
  const [updateGroupName, setUpdateGroupName] = useState(false);
  const [groupName, setGroupName] = useState('');

  const [updateBatchTag, setUpdateBatchTag] = useState(false);
  const [batchTag, setBatchTag] = useState('');

  const [updateCostPrice, setUpdateCostPrice] = useState(false);
  const [costPriceText, setCostPriceText] = useState('');
  const [clearCostPrice, setClearCostPrice] = useState(false);

  const [updateSalePrice, setUpdateSalePrice] = useState(false);
  const [salePriceText, setSalePriceText] = useState('');
  const [clearSalePrice, setClearSalePrice] = useState(false);

  const [updateNotes, setUpdateNotes] = useState(false);
  const [notesMode, setNotesMode] = useState<'append' | 'overwrite' | 'clear'>('append');
  const [notes, setNotes] = useState('');

  const [updateCreatedAt, setUpdateCreatedAt] = useState(false);
  const [createdAt, setCreatedAt] = useState(() => toLocalDatetimeInputValue());

  // Tab 2: 隔离环境 · 代理分配 · 地区年份
  const [updateProxy, setUpdateProxy] = useState(false);
  const [proxyMode, setProxyMode] = useState<'list_1to1' | 'list_round_robin' | 'uniform' | 'clear'>(
    'list_1to1'
  );
  const [proxyText, setProxyText] = useState('');

  const [updateBrowserLang, setUpdateBrowserLang] = useState(false);
  const [browserLang, setBrowserLang] = useState('match_region');

  const [updateRegion, setUpdateRegion] = useState(false);
  const [region, setRegion] = useState('');

  const [updateRegYear, setUpdateRegYear] = useState(false);
  const [regYear, setRegYear] = useState('');

  // Tab 3: 状态 · 游戏 · 平台 · 批量改密/辅邮
  const [updateSaleStatus, setUpdateSaleStatus] = useState(false);
  const [saleStatus, setSaleStatus] = useState('in_stock');

  const [updateBuyerInfo, setUpdateBuyerInfo] = useState(false);
  const [buyerInfoText, setBuyerInfoText] = useState('');

  const [updateSecurityStatus, setUpdateSecurityStatus] = useState(false);
  const [securityStatus, setSecurityStatus] = useState('secured');

  const [updateAccountStatus, setUpdateAccountStatus] = useState(false);
  const [accountStatus, setAccountStatus] = useState('normal');
  const [issueNotes, setIssueNotes] = useState('');

  const [updateGameTags, setUpdateGameTags] = useState(false);
  const [gameTagsMode, setGameTagsMode] = useState<'append' | 'overwrite' | 'clear'>('append');
  const [gameTags, setGameTags] = useState('');

  const [updatePlatform, setUpdatePlatform] = useState(false);
  const [platform, setPlatform] = useState('google');

  const [updateOpenaiPlan, setUpdateOpenaiPlan] = useState(false);
  const [openaiPlan, setOpenaiPlan] = useState('plus');

  const [updateGcpStatus, setUpdateGcpStatus] = useState(false);
  const [gcpStatus, setGcpStatus] = useState('normal');

  const [updateRtStatus, setUpdateRtStatus] = useState(false);
  const [rtStatus, setRtStatus] = useState('valid');

  const [updateSubscriptionPlan, setUpdateSubscriptionPlan] = useState(false);
  const [subscriptionPlan, setSubscriptionPlan] = useState('pixel_6m');

  const [updatePassword, setUpdatePassword] = useState(false);
  const [password, setPassword] = useState('');

  const [updateRecoveryEmail, setUpdateRecoveryEmail] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');

  const [updateRecoveryPassword, setUpdateRecoveryPassword] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');

  const parsedProxyLines = useMemo(
    () =>
      proxyText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    [proxyText]
  );

  const commerceCount = [
    updateGroupName,
    updateBatchTag,
    updateCostPrice,
    updateSalePrice,
    updateNotes,
    updateCreatedAt,
  ].filter(Boolean).length;

  const envCount = [updateProxy, updateBrowserLang, updateRegion, updateRegYear].filter(
    Boolean
  ).length;

  const statusSecCount = [
    updateSaleStatus,
    updateBuyerInfo,
    updateSecurityStatus,
    updateAccountStatus,
    updateGameTags,
    updatePlatform,
    updateOpenaiPlan,
    updateGcpStatus,
    updateRtStatus,
    updateSubscriptionPlan,
    updatePassword,
    updateRecoveryEmail,
    updateRecoveryPassword,
  ].filter(Boolean).length;

  const totalEnabledCount = commerceCount + envCount + statusSecCount;

  const toggleGamePreset = (game: string) => {
    setUpdateGameTags(true);
    if (gameTagsMode === 'clear') setGameTagsMode('append');
    const list = gameTags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.includes(game)) {
      setGameTags(list.filter((g) => g !== game).join(', '));
    } else {
      setGameTags([...list, game].join(', '));
    }
  };

  const handleConfirm = async () => {
    setErrorMsg('');
    if (totalEnabledCount === 0) {
      setErrorMsg('请至少勾选或填写一项要批量修改的属性');
      return;
    }

    if (
      updateProxy &&
      (proxyMode === 'list_1to1' || proxyMode === 'list_round_robin') &&
      parsedProxyLines.length === 0
    ) {
      setErrorMsg('已开启按列表分配代理，请粘贴至少 1 条代理节点');
      return;
    }

    if (updatePassword && !password.trim()) {
      setErrorMsg('已勾选批量修改登录密码，密码内容不能为空');
      return;
    }

    const parsedCost =
      clearCostPrice || !costPriceText.trim() ? null : Number(costPriceText.trim());
    if (updateCostPrice && parsedCost !== null && Number.isNaN(parsedCost)) {
      setErrorMsg('批量进价格式不正确，请输入有效数字');
      return;
    }

    const parsedSale =
      clearSalePrice || !salePriceText.trim() ? null : Number(salePriceText.trim());
    if (updateSalePrice && parsedSale !== null && Number.isNaN(parsedSale)) {
      setErrorMsg('批量售价格式不正确，请输入有效数字');
      return;
    }

    const req: AdvancedBatchUpdateRequest = {
      ids: selectedAccounts.map((a) => a.id),

      updateGroupName,
      groupName: groupName.trim(),

      updateBatchTag,
      batchTag: batchTag.trim(),

      updateCreatedAt,
      createdAt: createdAt.trim(),

      updateCostPrice,
      costPrice: parsedCost,

      updateSalePrice,
      salePrice: parsedSale,

      updateNotes,
      notesMode,
      notes: notes.trim(),

      updateProxy,
      proxyMode,
      proxyText: proxyText.trim(),

      updateBrowserLang,
      browserLang: browserLang.trim(),

      updateRegion,
      region: region.trim(),

      updateRegYear,
      regYear: regYear.trim(),

      updateSaleStatus,
      saleStatus,

      updateBuyerInfo,
      buyerInfo: buyerInfoText.trim(),

      updateSecurityStatus,
      securityStatus,

      updateAccountStatus,
      accountStatus,
      issueNotes: issueNotes.trim(),

      updateGameTags,
      gameTagsMode,
      gameTags: gameTags.trim(),

      updatePlatform,
      platform,

      updateOpenaiPlan,
      openaiPlan,

      updateGcpStatus,
      gcpStatus,

      updateRtStatus,
      rtStatus,

      updateSubscriptionPlan,
      subscriptionPlan: subscriptionPlan.trim(),

      updatePassword,
      password: password.trim(),

      updateRecoveryEmail,
      recoveryEmail: recoveryEmail.trim(),

      updateRecoveryPassword,
      recoveryPassword: recoveryPassword.trim(),
    };

    setSubmitting(true);
    try {
      await onSubmit(req);
    } catch (e: any) {
      setErrorMsg(e?.message || String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
      <div className="bg-slate-900 border border-slate-700/90 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 font-bold text-sm shrink-0">
              ✏️
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-white">批量修改账号工作台</h3>
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[11px] font-bold">
                  已选 {selectedAccounts.length} 个账号
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                    totalEnabledCount > 0
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  {totalEnabledCount > 0
                    ? `已勾选修改 ${totalEnabledCount} 项属性 · 未勾选项 100% 保持原样`
                    : '直接填写任意字段即可自动勾选生效'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                目标账号：
                {selectedAccounts
                  .slice(0, 3)
                  .map((a) => a.email)
                  .join('、')}
                {selectedAccounts.length > 3 ? ` 等共 ${selectedAccounts.length} 个` : ''}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-slate-800 text-xs transition"
          >
            ✕ 关闭
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 bg-slate-950/40 border-b border-slate-800/80">
          <button
            type="button"
            onClick={() => setActiveTab('commerce')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'commerce'
                ? 'bg-indigo-600 text-white shadow'
                : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span>📦 来源 · 价格 · 备注 · 分组 · 入库时间</span>
            {commerceCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-white text-[11px] font-bold">
                {commerceCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('env')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'env'
                ? 'bg-indigo-600 text-white shadow'
                : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span>🌐 代理分配 · 隔离语言 · 地区年份</span>
            {envCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-white text-[11px] font-bold">
                {envCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('status_sec')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'status_sec'
                ? 'bg-indigo-600 text-white shadow'
                : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span>🔐 状态 · 游戏标签 · 批量改密/辅邮</span>
            {statusSecCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-white text-[11px] font-bold">
                {statusSecCount}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3.5">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-700/60 text-rose-200 text-xs flex items-center justify-between">
              <span>⚠️ {errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg('')}
                className="text-rose-300 hover:text-white text-[11px]"
              >
                关闭
              </button>
            </div>
          )}

          {/* TAB 1: COMMERCE & META */}
          {activeTab === 'commerce' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Group Name */}
              <div
                className={`p-3.5 rounded-xl border transition ${
                  updateGroupName
                    ? 'bg-indigo-950/20 border-indigo-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateGroupName}
                      onChange={(e) => setUpdateGroupName(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-200">📁 批量移动所属分组</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateGroupName(true);
                      setGroupName('');
                    }}
                    className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                  >
                    移回未分组
                  </button>
                </div>
                <GroupSelectField
                  value={groupName}
                  groups={customGroups}
                  onChange={(val) => {
                    setUpdateGroupName(true);
                    setGroupName(val);
                  }}
                  onGroupsMutated={onGroupsUpdated}
                  showToast={showToast}
                  placeholder="未分组 (点击选择或新建分组)"
                />
              </div>

              {/* Source / BatchTag */}
              <div
                className={`p-3.5 rounded-xl border transition ${
                  updateBatchTag
                    ? 'bg-amber-950/15 border-amber-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateBatchTag}
                      onChange={(e) => setUpdateBatchTag(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-amber-500"
                    />
                    <span className="text-xs font-bold text-slate-200">🏷️ 批量设置来源渠道</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateBatchTag(true);
                      setBatchTag('');
                    }}
                    className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                  >
                    清空来源
                  </button>
                </div>
                <input
                  type="text"
                  value={batchTag}
                  onChange={(e) => {
                    setUpdateBatchTag(true);
                    setBatchTag(e.target.value);
                  }}
                  placeholder="如：小胡综合服务站 / 鱼爪网 / 11月老号批"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
                {recentBatchTags.length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap mt-2">
                    <span className="text-[11px] text-slate-500">常用来源:</span>
                    {recentBatchTags.slice(0, 6).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setUpdateBatchTag(true);
                          setBatchTag(tag);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[11px] border transition ${
                          updateBatchTag && batchTag === tag
                            ? 'bg-amber-500/25 border-amber-500/60 text-amber-200'
                            : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Cost Price */}
              <div
                className={`p-3.5 rounded-xl border transition ${
                  updateCostPrice
                    ? 'bg-cyan-950/20 border-cyan-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateCostPrice}
                      onChange={(e) => setUpdateCostPrice(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-cyan-500"
                    />
                    <span className="text-xs font-bold text-slate-200">💰 批量设置单号进价 (¥)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateCostPrice(true);
                      setClearCostPrice(true);
                      setCostPriceText('');
                    }}
                    className={`text-[11px] px-1.5 py-0.5 rounded border transition ${
                      updateCostPrice && clearCostPrice
                        ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                        : 'bg-slate-800 border-transparent hover:bg-slate-700 text-slate-300'
                    }`}
                  >
                    清空进价
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={costPriceText}
                    onChange={(e) => {
                      setUpdateCostPrice(true);
                      setClearCostPrice(false);
                      setCostPriceText(e.target.value);
                    }}
                    placeholder={clearCostPrice ? '将清空所选账号进价' : '输入单号进货成本价，如 9.5'}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono focus:outline-none focus:border-cyan-500"
                  />
                  {updateCostPrice && !clearCostPrice && costPriceText.trim() && !Number.isNaN(Number(costPriceText)) && (
                    <span className="text-[11px] text-cyan-300 font-mono shrink-0">
                      总成本 ¥{(Number(costPriceText) * selectedAccounts.length).toFixed(2)}
                    </span>
                  )}
                </div>
              </div>

              {/* Sale Price */}
              <div
                className={`p-3.5 rounded-xl border transition ${
                  updateSalePrice
                    ? 'bg-emerald-950/20 border-emerald-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateSalePrice}
                      onChange={(e) => setUpdateSalePrice(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-emerald-500"
                    />
                    <span className="text-xs font-bold text-slate-200">🏷️ 批量设置标价/售价 (¥)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateSalePrice(true);
                      setClearSalePrice(true);
                      setSalePriceText('');
                    }}
                    className={`text-[11px] px-1.5 py-0.5 rounded border transition ${
                      updateSalePrice && clearSalePrice
                        ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                        : 'bg-slate-800 border-transparent hover:bg-slate-700 text-slate-300'
                    }`}
                  >
                    清空售价
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={salePriceText}
                    onChange={(e) => {
                      setUpdateSalePrice(true);
                      setClearSalePrice(false);
                      setSalePriceText(e.target.value);
                    }}
                    placeholder={clearSalePrice ? '将清空所选账号售价' : '输入预设售价/成交单价，如 25'}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                  />
                  {updateSalePrice && !clearSalePrice && salePriceText.trim() && !Number.isNaN(Number(salePriceText)) && (
                    <span className="text-[11px] text-emerald-300 font-mono shrink-0">
                      总货值 ¥{(Number(salePriceText) * selectedAccounts.length).toFixed(2)}
                    </span>
                  )}
                </div>
              </div>

              {/* Notes (Full Width) */}
              <div
                className={`md:col-span-2 p-3.5 rounded-xl border transition ${
                  updateNotes
                    ? 'bg-indigo-950/20 border-indigo-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateNotes}
                      onChange={(e) => setUpdateNotes(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-200">📝 批量修改备注说明</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        ['append', '➕ 追加备注 (保留原接码链接/备注)'],
                        ['overwrite', '🔄 覆盖原备注'],
                        ['clear', '🗑️ 清空备注'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setUpdateNotes(true);
                          setNotesMode(m);
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium border transition ${
                          notesMode === m && updateNotes
                            ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {notesMode !== 'clear' ? (
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => {
                      setUpdateNotes(true);
                      setNotes(e.target.value);
                    }}
                    placeholder={
                      notesMode === 'append'
                        ? '输入要追加到所选账号的备注（若原账号已有接码链接或备注，会自动用 | 拼接，绝不丢失原内容）'
                        : '输入新的备注内容（将直接替换所选账号原有备注）'
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                ) : (
                  <div className="text-xs text-rose-300 bg-rose-950/30 border border-rose-800/40 rounded-lg px-3 py-2">
                    已选择「清空备注」：确认后将清除所选 {selectedAccounts.length} 个账号的备注文字。
                  </div>
                )}
              </div>

              {/* Stock-in Time (CreatedAt) */}
              <div
                className={`md:col-span-2 p-3.5 rounded-xl border transition ${
                  updateCreatedAt
                    ? 'bg-sky-950/20 border-sky-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateCreatedAt}
                      onChange={(e) => setUpdateCreatedAt(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-sky-500"
                    />
                    <span className="text-xs font-bold text-slate-200">
                      🕒 批量校准/修改入库时间 (常规7天 / 扫码养号30天)
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateCreatedAt(true);
                        const d = new Date();
                        d.setDate(d.getDate() - 30);
                        setCreatedAt(toLocalDatetimeInputValue(d));
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px] transition"
                    >
                      ✓ 设为扫码满1月 (30天前)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateCreatedAt(true);
                        const d = new Date();
                        d.setDate(d.getDate() - 7);
                        setCreatedAt(toLocalDatetimeInputValue(d));
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-semibold text-[11px] transition"
                    >
                      ✓ 设为满7天 (7天前)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateCreatedAt(true);
                        const d = new Date();
                        d.setDate(d.getDate() - 10);
                        setCreatedAt(toLocalDatetimeInputValue(d));
                      }}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition"
                    >
                      设为10天前
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateCreatedAt(true);
                        setCreatedAt(toLocalDatetimeInputValue(new Date()));
                      }}
                      className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] transition"
                    >
                      ⏳ 设为当前时间 (新入库)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateCreatedAt(true);
                        const d = new Date();
                        d.setDate(d.getDate() - 3);
                        setCreatedAt(toLocalDatetimeInputValue(d));
                      }}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition"
                    >
                      设为3天前
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <input
                    type="datetime-local"
                    value={createdAt}
                    onChange={(e) => {
                      setUpdateCreatedAt(true);
                      setCreatedAt(e.target.value);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono focus:outline-none focus:border-sky-500"
                  />
                  <span className="text-[11px] text-slate-400">
                    可用于补录历史进货批次时间，方便按「入库时间 / 先进先出(FIFO)」精准排序与筛选。
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PROXY, LANG, REGION, YEAR */}
          {activeTab === 'env' && (
            <div className="space-y-3.5">
              {/* Proxy Assignment */}
              <div
                className={`p-3.5 rounded-xl border transition ${
                  updateProxy
                    ? 'bg-indigo-950/20 border-indigo-500/60'
                    : 'bg-slate-950/50 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateProxy}
                      onChange={(e) => setUpdateProxy(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-200">🌐 批量分配独立浏览器代理节点</span>
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        ['list_1to1', '📋 多行代理 1对1按序分配'],
                        ['list_round_robin', '🔁 多行代理循环轮询分配'],
                        ['uniform', '🌐 统一使用同一代理'],
                        ['clear', '🧹 清空代理 (恢复直连)'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setUpdateProxy(true);
                          setProxyMode(m);
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium border transition ${
                          proxyMode === m && updateProxy
                            ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {proxyMode === 'clear' ? (
                  <div className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/40 rounded-lg px-3 py-2">
                    将清空所选 {selectedAccounts.length} 个账号绑定的独立代理，恢复为本地网络直连。
                  </div>
                ) : proxyMode === 'uniform' ? (
                  <input
                    type="text"
                    value={proxyText}
                    onChange={(e) => {
                      setUpdateProxy(true);
                      setProxyText(e.target.value);
                    }}
                    placeholder="如 socks5://user:pass@1.2.3.4:1080 或 http://127.0.0.1:7890"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                ) : (
                  <div>
                    <textarea
                      rows={4}
                      value={proxyText}
                      onChange={(e) => {
                        setUpdateProxy(true);
                        setProxyText(e.target.value);
                      }}
                      placeholder={`每行粘贴一条代理，自动按勾选顺序分配给 ${selectedAccounts.length} 个账号：\nsocks5://user1:pass1@104.21.1.1:1080\nsocks5://user2:pass2@104.21.1.2:1080`}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
                      <span>
                        已识别有效代理：<strong className="text-indigo-300">{parsedProxyLines.length}</strong> 条 / 目标账号：
                        <strong className="text-white">{selectedAccounts.length}</strong> 个
                      </span>
                      <span>
                        {proxyMode === 'list_1to1' && parsedProxyLines.length < selectedAccounts.length && parsedProxyLines.length > 0
                          ? `⚠️ 代理数量少于账号数，仅前 ${parsedProxyLines.length} 个账号会被更新代理`
                          : proxyMode === 'list_round_robin' && parsedProxyLines.length > 0
                          ? `✓ 将使用 ${parsedProxyLines.length} 条代理循环分配给全部 ${selectedAccounts.length} 个账号`
                          : ''}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {/* Browser Lang */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateBrowserLang
                      ? 'bg-indigo-950/20 border-indigo-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <label className="flex items-center gap-2 cursor-pointer select-none mb-2">
                    <input
                      type="checkbox"
                      checked={updateBrowserLang}
                      onChange={(e) => setUpdateBrowserLang(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-200">🈶 隔离浏览器语言</span>
                  </label>
                  <select
                    value={browserLang}
                    onChange={(e) => {
                      setUpdateBrowserLang(true);
                      setBrowserLang(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="match_region">跟随账号地区语言 (默认推荐，减少风控)</option>
                    <option value="en-US">英语 (en-US)</option>
                    <option value="zh-CN">简体中文 (zh-CN)</option>
                    <option value="zh-TW">繁体中文 (zh-TW)</option>
                    <option value="">跟随系统全局设置</option>
                  </select>
                </div>

                {/* Region */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateRegion
                      ? 'bg-indigo-950/20 border-indigo-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={updateRegion}
                        onChange={(e) => setUpdateRegion(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                      />
                      <span className="text-xs font-bold text-slate-200">🌍 注册国家/地区</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateRegion(true);
                        setRegion('');
                      }}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      清空
                    </button>
                  </div>
                  <input
                    type="text"
                    value={region}
                    onChange={(e) => {
                      setUpdateRegion(true);
                      setRegion(e.target.value);
                    }}
                    placeholder="如 United States / Japan"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  />
                  <div className="flex items-center gap-1 flex-wrap mt-2">
                    {REGION_PRESETS.slice(0, 5).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setUpdateRegion(true);
                          setRegion(r);
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Reg Year */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateRegYear
                      ? 'bg-indigo-950/20 border-indigo-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={updateRegYear}
                        onChange={(e) => setUpdateRegYear(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                      />
                      <span className="text-xs font-bold text-slate-200">📅 注册年份标签</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateRegYear(true);
                        setRegYear('');
                      }}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      清空
                    </button>
                  </div>
                  <input
                    type="text"
                    value={regYear}
                    onChange={(e) => {
                      setUpdateRegYear(true);
                      setRegYear(e.target.value);
                    }}
                    placeholder="如 2024 / 2020 / 老号"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  />
                  <div className="flex items-center gap-1 flex-wrap mt-2">
                    {YEAR_PRESETS.map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => {
                          setUpdateRegYear(true);
                          setRegYear(yr);
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        {yr}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: STATUS, GAME TAGS, CREDENTIALS */}
          {activeTab === 'status_sec' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {/* Sale Status */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateSaleStatus
                      ? 'bg-indigo-950/20 border-indigo-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <label className="flex items-center gap-2 cursor-pointer select-none mb-2">
                    <input
                      type="checkbox"
                      checked={updateSaleStatus}
                      onChange={(e) => setUpdateSaleStatus(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-200">📦 库存/售出状态</span>
                  </label>
                  <select
                    value={saleStatus}
                    onChange={(e) => {
                      setUpdateSaleStatus(true);
                      setSaleStatus(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="in_stock">📦 待售库存 (已满期可直接发卡)</option>
                    <option value="warming">⏳ 风控养号 (观察期，满期自动转待售)</option>
                    <option value="self_use">🏠 自用留存 (使用中)</option>
                    <option value="sold">💰 已售出</option>
                    <option value="disabled">🚫 已下架/不可售</option>
                  </select>
                </div>

                {/* Buyer Info */}
                <div
                  className={`p-3.5 rounded-xl border transition md:col-span-2 ${
                    updateBuyerInfo
                      ? 'bg-amber-950/20 border-amber-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <label className="flex items-center gap-2 cursor-pointer select-none mb-2">
                    <input
                      type="checkbox"
                      checked={updateBuyerInfo}
                      onChange={(e) => setUpdateBuyerInfo(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-amber-500"
                    />
                    <span className="text-xs font-bold text-slate-200">
                      🤝 批量设置买家信息 / 出号渠道
                    </span>
                  </label>
                  <BuyerSelectField
                    value={buyerInfoText}
                    onChange={(val) => {
                      setUpdateBuyerInfo(true);
                      setBuyerInfoText(val);
                    }}
                    recentBuyers={recentBuyers}
                    compact
                  />
                </div>

                {/* Security Status */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateSecurityStatus
                      ? 'bg-emerald-950/20 border-emerald-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <label className="flex items-center gap-2 cursor-pointer select-none mb-2">
                    <input
                      type="checkbox"
                      checked={updateSecurityStatus}
                      onChange={(e) => setUpdateSecurityStatus(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-emerald-500"
                    />
                    <span className="text-xs font-bold text-slate-200">🛡️ 安全加固状态</span>
                  </label>
                  <select
                    value={securityStatus}
                    onChange={(e) => {
                      setUpdateSecurityStatus(true);
                      setSecurityStatus(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="secured">🛡️ 已改安全 (点亮全部安全项)</option>
                    <option value="partial">⚡ 部分修改</option>
                    <option value="unmodified">⚠️ 未改安全 (原始状态)</option>
                  </select>
                </div>

                {/* Account Health Status */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateAccountStatus
                      ? 'bg-rose-950/20 border-rose-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <label className="flex items-center gap-2 cursor-pointer select-none mb-2">
                    <input
                      type="checkbox"
                      checked={updateAccountStatus}
                      onChange={(e) => setUpdateAccountStatus(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-rose-500"
                    />
                    <span className="text-xs font-bold text-slate-200">🩺 账号健康状态</span>
                  </label>
                  <select
                    value={accountStatus}
                    onChange={(e) => {
                      setUpdateAccountStatus(true);
                      setAccountStatus(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="normal">✅ 正常可用</option>
                    <option value="risk">⚠️ 风控验证 / 需接码</option>
                    <option value="game_issue">🎮 游戏封禁 / 异常</option>
                    <option value="stolen">🚨 被盗 / 密码被改</option>
                    <option value="banned">⛔ 封号停用 (Disabled)</option>
                  </select>
                  {updateAccountStatus && accountStatus !== 'normal' && (
                    <input
                      type="text"
                      value={issueNotes}
                      onChange={(e) => setIssueNotes(e.target.value)}
                      placeholder="异常原因备注（可选）"
                      className="w-full mt-2 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                    />
                  )}
                </div>
              </div>

              {/* Game Tags & Platform Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* Game Tags */}
                <div
                  className={`p-3.5 rounded-xl border transition ${
                    updateGameTags
                      ? 'bg-indigo-950/20 border-indigo-500/60'
                      : 'bg-slate-950/50 border-slate-800/90'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={updateGameTags}
                        onChange={(e) => setUpdateGameTags(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                      />
                      <span className="text-xs font-bold text-slate-200">🎮 批量关联游戏标签</span>
                    </label>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          ['append', '追加'],
                          ['overwrite', '覆盖'],
                          ['clear', '清空'],
                        ] as const
                      ).map(([m, lbl]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setUpdateGameTags(true);
                            setGameTagsMode(m);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[11px] border ${
                            updateGameTags && gameTagsMode === m
                              ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  {gameTagsMode !== 'clear' && (
                    <>
                      <input
                        type="text"
                        value={gameTags}
                        onChange={(e) => {
                          setUpdateGameTags(true);
                          setGameTags(e.target.value);
                        }}
                        placeholder="多个游戏用逗号分隔，如 COC, 原神"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                      />
                      <div className="flex items-center gap-1 flex-wrap mt-2">
                        {COMMON_GAME_PRESETS.slice(0, 8).map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => toggleGamePreset(g)}
                            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-400 hover:text-slate-200"
                          >
                            + {g}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Platform & AI/GCP Status */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className={`p-3 rounded-xl border transition ${
                      updatePlatform
                        ? 'bg-indigo-950/20 border-indigo-500/60'
                        : 'bg-slate-950/50 border-slate-800/90'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer select-none mb-1.5">
                      <input
                        type="checkbox"
                        checked={updatePlatform}
                        onChange={(e) => setUpdatePlatform(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                      />
                      <span className="text-[11px] font-bold text-slate-200">所属平台</span>
                    </label>
                    <select
                      value={platform}
                      onChange={(e) => {
                        setUpdatePlatform(true);
                        setPlatform(e.target.value);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="google">Google</option>
                      <option value="chatgpt">ChatGPT / OpenAI</option>
                      <option value="claude">Claude / Anthropic</option>
                      <option value="other">其他平台</option>
                    </select>
                  </div>

                  <div
                    className={`p-3 rounded-xl border transition ${
                      updateOpenaiPlan
                        ? 'bg-emerald-950/20 border-emerald-500/60'
                        : 'bg-slate-950/50 border-slate-800/90'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer select-none mb-1.5">
                      <input
                        type="checkbox"
                        checked={updateOpenaiPlan}
                        onChange={(e) => setUpdateOpenaiPlan(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-emerald-500"
                      />
                      <span className="text-[11px] font-bold text-slate-200">AI 套餐 (GPT/Claude)</span>
                    </label>
                    <select
                      value={openaiPlan}
                      onChange={(e) => {
                        setUpdateOpenaiPlan(true);
                        setOpenaiPlan(e.target.value);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="plus">Plus (\$20)</option>
                      <option value="pro">Pro (\$20 / \$200)</option>
                      <option value="max">Claude Max</option>
                      <option value="team">Team</option>
                      <option value="free">Free</option>
                      <option value="api">API 绑卡</option>
                      <option value="banned">已封禁</option>
                    </select>
                  </div>

                  <div
                    className={`p-3 rounded-xl border transition ${
                      updateGcpStatus
                        ? 'bg-indigo-950/20 border-indigo-500/60'
                        : 'bg-slate-950/50 border-slate-800/90'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer select-none mb-1.5">
                      <input
                        type="checkbox"
                        checked={updateGcpStatus}
                        onChange={(e) => setUpdateGcpStatus(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                      />
                      <span className="text-[11px] font-bold text-slate-200">GCP 状态</span>
                    </label>
                    <select
                      value={gcpStatus}
                      onChange={(e) => {
                        setUpdateGcpStatus(true);
                        setGcpStatus(e.target.value);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="normal">正常可用</option>
                      <option value="trial_300">赠金 300 刀</option>
                      <option value="console_only">仅控制台</option>
                      <option value="region_unsupported">地区不支持反重力</option>
                      <option value="billing_suspended">结算停用</option>
                      <option value="none">未检测</option>
                    </select>
                  </div>

                  <div
                    className={`p-3 rounded-xl border transition ${
                      updateRtStatus
                        ? 'bg-indigo-950/20 border-indigo-500/60'
                        : 'bg-slate-950/50 border-slate-800/90'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer select-none mb-1.5">
                      <input
                        type="checkbox"
                        checked={updateRtStatus}
                        onChange={(e) => setUpdateRtStatus(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600"
                      />
                      <span className="text-[11px] font-bold text-slate-200">反重力 RT 状态</span>
                    </label>
                    <select
                      value={rtStatus}
                      onChange={(e) => {
                        setUpdateRtStatus(true);
                        setRtStatus(e.target.value);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="valid">RT 有效</option>
                      <option value="expired">已失效</option>
                      <option value="banned">403 封禁</option>
                      <option value="none">未提取</option>
                    </select>
                  </div>

                  <div
                    className={`p-3 rounded-xl border transition ${
                      updateSubscriptionPlan
                        ? 'bg-purple-950/25 border-purple-500/60'
                        : 'bg-slate-950/50 border-slate-800/90'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer select-none mb-1.5">
                      <input
                        type="checkbox"
                        checked={updateSubscriptionPlan}
                        onChange={(e) => setUpdateSubscriptionPlan(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-purple-600"
                      />
                      <span className="text-[11px] font-bold text-slate-200">⭐ 账号订阅计划</span>
                    </label>
                    <select
                      value={subscriptionPlan}
                      onChange={(e) => {
                        setUpdateSubscriptionPlan(true);
                        setSubscriptionPlan(e.target.value);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 mb-1.5"
                    >
                      <option value="">清空 / 无订阅</option>
                      <optgroup label="预设订阅计划">
                        {SUBSCRIPTION_PLAN_PRESETS.map((p) => (
                          <option key={p.key} value={p.key}>
                            {p.icon} {p.label}
                          </option>
                        ))}
                      </optgroup>
                      {customSubscriptions && customSubscriptions.length > 0 && (
                        <optgroup label="自定义订阅种类 (自建)">
                          {customSubscriptions.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.icon || '⭐'} {c.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <input
                      type="text"
                      value={subscriptionPlan}
                      onChange={(e) => {
                        setUpdateSubscriptionPlan(true);
                        setSubscriptionPlan(e.target.value);
                      }}
                      placeholder="或输入自定义订阅（如6个月pixel、18个月jio）"
                      className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-200 focus:outline-none focus:border-purple-500 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Batch Credentials Sync */}
              <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-950/10 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-amber-300">
                    🔑 批量同步安全凭证（自动将旧密码/旧辅邮加密归档至历史记录）
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Password */}
                  <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={updatePassword}
                          onChange={(e) => setUpdatePassword(e.target.checked)}
                          className="rounded bg-slate-900 border-slate-700 text-amber-500"
                        />
                        <span className="text-[11px] font-semibold text-slate-200">统一登录密码</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setUpdatePassword(true);
                          setPassword(generateStrongPassword(14));
                        }}
                        className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-600/30 text-indigo-300 hover:bg-indigo-600/50"
                      >
                        🎲 随机强密
                      </button>
                    </div>
                    <input
                      type="text"
                      value={password}
                      onChange={(e) => {
                        setUpdatePassword(true);
                        setPassword(e.target.value);
                      }}
                      placeholder="输入新登录密码"
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono"
                    />
                  </div>

                  {/* Recovery Email */}
                  <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={updateRecoveryEmail}
                          onChange={(e) => setUpdateRecoveryEmail(e.target.checked)}
                          className="rounded bg-slate-900 border-slate-700 text-amber-500"
                        />
                        <span className="text-[11px] font-semibold text-slate-200">统一辅助邮箱</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={recoveryEmail}
                      onChange={(e) => {
                        setUpdateRecoveryEmail(true);
                        setRecoveryEmail(e.target.value);
                      }}
                      placeholder="输入主控辅助邮箱"
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono"
                    />
                    {topRecoveryEmails.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap mt-1.5">
                        {topRecoveryEmails.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => {
                              setUpdateRecoveryEmail(true);
                              setRecoveryEmail(em);
                            }}
                            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-400 hover:text-slate-200 truncate max-w-full"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recovery Password */}
                  <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={updateRecoveryPassword}
                          onChange={(e) => setUpdateRecoveryPassword(e.target.checked)}
                          className="rounded bg-slate-900 border-slate-700 text-amber-500"
                        />
                        <span className="text-[11px] font-semibold text-slate-200">统一辅邮密码</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={recoveryPassword}
                      onChange={(e) => {
                        setUpdateRecoveryPassword(true);
                        setRecoveryPassword(e.target.value);
                      }}
                      placeholder="输入辅邮密码或授权码"
                      className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-slate-950/80">
          <div className="text-xs text-slate-400">
            {totalEnabledCount > 0 ? (
              <span>
                将对 <strong className="text-white">{selectedAccounts.length}</strong> 个账号同步更新{' '}
                <strong className="text-emerald-400">{totalEnabledCount}</strong> 项属性（超过 5 个账号自动生成修改前安全快照）
              </span>
            ) : (
              <span>提示：在上方任意输入框输入内容或选择选项，会自动勾选对应修改项</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting || totalEnabledCount === 0}
              onClick={handleConfirm}
              className="px-5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-bold shadow-lg shadow-indigo-950/50 transition"
            >
              {submitting
                ? '正在批量写入...'
                : `确认批量修改 (${selectedAccounts.length} 个账号 · ${totalEnabledCount} 项)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
