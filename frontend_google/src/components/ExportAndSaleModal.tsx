import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Download,
  Copy,
  ShoppingBag,
  FileJson,
  FileSpreadsheet,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import {
  AccountDto,
  QuickSaleResult,
  MultiAccountSeparatorStyle,
  buildAgyTokenJson,
  isAccountIssueStatus,
  isAccountWarmingMature,
  ACCOUNT_STATUS_MAP,
  getExportTemplateExplanation,
  generateCustomerDeliveryCard,
  getExportTemplateOneLiner,
  formatMultiAccountExportLines,
} from '../types';
import { callRpc, copyToClipboard, formatAccountLine } from '../rpc';
import { BuyerSelectField } from './BuyerSelectField';

interface ExportAndSaleModalProps {
  isOpen: boolean;
  mode: 'sale' | 'export';
  accounts: AccountDto[];
  allAccounts?: AccountDto[];
  recentBuyers?: string[];
  defaultTemplate: string;
  onClose: () => void;
  onSaleCompleted: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const TEMPLATE_PRESETS = [
  { label: '账号----密码----2FA', value: '{email}----{password}----{twoFaSecret}' },
  {
    label: '出号交付: 账号----密码----2FA----买家----售价',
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

const MULTI_ACCOUNT_STYLE_OPTIONS: Array<{
  value: MultiAccountSeparatorStyle;
  label: string;
}> = [
  { value: 'blank_line', label: '空行隔开（推荐）' },
  { value: 'numbered_blank', label: '序号 + 空行' },
  { value: 'divider', label: '分割线隔开' },
  { value: 'compact', label: '紧凑单行' },
];

const MULTI_ACCOUNT_STYLE_STORAGE_KEY = 'am_multi_account_export_style';

export const ExportAndSaleModal: React.FC<ExportAndSaleModalProps> = ({
  isOpen,
  mode,
  accounts,
  allAccounts,
  recentBuyers,
  defaultTemplate,
  onClose,
  onSaleCompleted,
  showToast,
}) => {
  const [template, setTemplate] = useState(defaultTemplate);
  const [excludeSold, setExcludeSold] = useState(true);
  const [fillEmptyPlaceholder, setFillEmptyPlaceholder] = useState(true);
  const [multiAccountStyle, setMultiAccountStyle] = useState<MultiAccountSeparatorStyle>(() => {
    try {
      const saved = localStorage.getItem(MULTI_ACCOUNT_STYLE_STORAGE_KEY);
      if (saved === 'blank_line' || saved === 'numbered_blank' || saved === 'divider' || saved === 'compact') {
        return saved;
      }
    } catch {
      // Ignore storage fallback
    }
    return 'blank_line';
  });

  // Sale fields
  const [saleType, setSaleType] = useState('full');
  const [buyerInfo, setBuyerInfo] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [saleNotes, setSaleNotes] = useState('');
  const [markAsSold, setMarkAsSold] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const effectiveRecentBuyers = useMemo(() => {
    if (recentBuyers && recentBuyers.length > 0) return recentBuyers;
    const pool = allAccounts || accounts;
    const freq = new Map<string, number>();
    for (const a of pool) {
      const b = (a.buyerInfo || '').trim();
      if (!b) continue;
      freq.set(b, (freq.get(b) || 0) + 1);
    }
    return Array.from(freq.entries())
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8)
      .map(([k]) => k);
  }, [recentBuyers, allAccounts, accounts]);

  useEffect(() => {
    if (!isOpen) return;
    setTemplate(defaultTemplate || '{email}----{password}----{twoFaSecret}');
    setExcludeSold(mode === 'export');
    setFillEmptyPlaceholder(true);
    setSaleType('full');
    setBuyerInfo('');
    const presetPrices = Array.from(
      new Set(
        accounts
          .map((a) => a.salePrice)
          .filter((p): p is number => p !== null && p !== undefined && p > 0)
      )
    );
    setSalePrice(presetPrices.length === 1 ? String(presetPrices[0]) : '');
    setSaleNotes('');
    setMarkAsSold(true);
  }, [isOpen, mode, defaultTemplate, accounts]);

  const effectiveAccounts = useMemo(() => {
    return accounts.filter((a) => {
      if (excludeSold && (a.saleStatus === 'sold' || a.saleStatus === 'disabled')) return false;
      // 谷歌邮箱被盗或者其他异常就不属于待售状态，出号时自动严格剔除
      if (mode === 'sale' && (isAccountIssueStatus(a.accountStatus) || a.saleStatus === 'disabled')) {
        return false;
      }
      return true;
    });
  }, [accounts, excludeSold, mode]);

  const issueAccountsFilteredOut = useMemo(() => {
    if (mode !== 'sale') return 0;
    return accounts.filter(
      (a) => isAccountIssueStatus(a.accountStatus) || a.saleStatus === 'disabled'
    ).length;
  }, [accounts, mode]);

  const warmingAccountsCount = useMemo(() => {
    if (mode !== 'sale') return 0;
    return effectiveAccounts.filter((a) => !isAccountWarmingMature(a)).length;
  }, [effectiveAccounts, mode]);

  const previewText = useMemo(() => {
    const lines = effectiveAccounts.map((acc) =>
      formatAccountLine(acc, template, {
        emptyPlaceholder: fillEmptyPlaceholder ? '无' : '',
        collapseDelimiters: true,
      })
    );
    return formatMultiAccountExportLines(lines, multiAccountStyle);
  }, [effectiveAccounts, template, fillEmptyPlaceholder, multiAccountStyle]);

  const formatExplanation = useMemo(() => {
    return getExportTemplateExplanation(template);
  }, [template]);

  const customerDeliveryCard = useMemo(() => {
    return generateCustomerDeliveryCard(previewText, template);
  }, [previewText, template]);

  if (!isOpen) return null;

  const alreadySoldCount = accounts.filter((a) => a.saleStatus === 'sold').length;

  const handleConfirmSale = async (copyMode: 'pure_card' | 'with_explanation' = 'with_explanation') => {
    if (effectiveAccounts.length === 0) {
      showToast('没有可出号的账号', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const priceNum = salePrice.trim() ? parseFloat(salePrice) : null;
      const res = await callRpc<QuickSaleResult>('executeQuickSale', {
        accountIds: effectiveAccounts.map((a) => a.id),
        saleType,
        buyerInfo: buyerInfo.trim(),
        salePrice: priceNum !== null && !Number.isNaN(priceNum) ? priceNum : null,
        saleNotes: saleNotes.trim(),
        exportTemplate: template,
        markAsSold,
        emptyPlaceholder: fillEmptyPlaceholder ? '无' : '',
        collapseDelimiters: true,
        multiAccountStyle,
      });

      if (copyMode === 'with_explanation') {
        const fullCard = generateCustomerDeliveryCard(res.exportText, template);
        await copyToClipboard(fullCard);
        showToast(
          markAsSold
            ? `已标记 ${res.updatedCount} 个账号「已售出」，已复制【买家完整交付卡片(含说明)】！`
            : '已复制【买家完整交付卡片(含说明)】到剪贴板！',
          'success'
        );
      } else {
        await copyToClipboard(res.exportText);
        showToast(
          markAsSold
            ? `已标记 ${res.updatedCount} 个账号「已售出」，已复制【卡密文本】到剪贴板！`
            : '已复制【卡密文本】到剪贴板！',
          'success'
        );
      }

      onSaleCompleted();
      onClose();
    } catch (err: any) {
      showToast(err.message || '出号操作失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTxt = async () => {
    if (!previewText) {
      showToast('导出内容为空', 'warning');
      return;
    }
    try {
      const res = await callRpc<{ saved: boolean; filePath: string }>('saveTextToFile', {
        defaultFileName: `google_accounts_${effectiveAccounts.length}.txt`,
        filter: '文本文件 (*.txt)|*.txt|所有文件 (*.*)|*.*',
        content: previewText,
      });
      if (res.saved) {
        showToast(`已成功导出文件: ${res.filePath}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '导出文件失败', 'error');
    }
  };

  const handleExportCsv = async () => {
    if (effectiveAccounts.length === 0) {
      showToast('没有可导出的账号', 'warning');
      return;
    }
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };

    const header = [
      '所属平台',
      '所属分组',
      '账号别名',
      '邮箱账号',
      '当前密码',
      '辅助邮箱',
      '辅邮密码',
      '2FA密钥',
      '注册年份',
      '国家地区',
      '来源批次',
      '账号订阅计划',
      '安全状态',
      '账号业务状态',
      '绑定游戏',
      '异常详细说明',
      'ChatGPT套餐',
      'ChatGPT到期日',
      'OpenAI_API_Key',
      '反重力RT状态',
      'RT套餐等级',
      'Refresh_Token',
      'GCP状态',
      'GCP项目ID',
      'GCP备注',
      '销售状态',
      '买家信息',
      '进价',
      '售价',
      '售出时间',
      '入库时间',
      '最后更新时间',
      '独立代理节点',
      '通用备注',
    ].join(',');

    const rows = effectiveAccounts.map((a) =>
      [
        a.platform || 'google',
        a.groupName || '',
        a.accountTitle || '',
        a.email,
        a.password,
        a.recoveryEmail,
        a.recoveryPassword,
        a.twoFaSecret,
        a.regYear,
        a.region,
        a.batchTag,
        a.subscriptionPlan || '',
        a.securityStatus,
        ACCOUNT_STATUS_MAP[a.accountStatus || 'normal']?.label || a.accountStatus || '正常可用',
        a.gameTags || '',
        a.issueNotes || '',
        a.openaiPlan || '',
        a.openaiPlanExpireAt || '',
        a.openaiApiKey || '',
        a.rtStatus,
        a.rtTier,
        a.rtToken,
        a.gcpStatus,
        a.gcpProjectId,
        a.gcpNotes,
        a.saleStatus,
        a.buyerInfo,
        a.costPrice ?? '',
        a.salePrice ?? '',
        a.soldAt,
        a.createdAt || '',
        a.updatedAt || '',
        a.browserProxy || '',
        a.notes,
      ]
        .map(esc)
        .join(',')
    );

    const csv = [header, ...rows].join('\r\n');
    try {
      const res = await callRpc<{ saved: boolean; filePath: string }>('saveTextToFile', {
        defaultFileName: `账号台账报表_${effectiveAccounts.length}条.csv`,
        filter: 'CSV 表格文件 (*.csv)|*.csv',
        content: csv,
      });
      if (res.saved) {
        showToast(`已导出 Excel 可直接打开的 CSV 台账: ${res.filePath}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '导出 CSV 失败', 'error');
    }
  };

  const handleCopyAllAgyJson = async () => {
    const agyList = effectiveAccounts
      .map((a) => buildAgyTokenJson(a.rtToken, a.rtJson, a.email, true))
      .filter(Boolean);
    if (agyList.length === 0) {
      showToast('所选账号中没有包含有效 Refresh Token 的记录', 'warning');
      return;
    }
    if (agyList.length === 1) {
      await copyToClipboard(agyList[0]);
      showToast('已复制 agy/Magpie 导入 JSON（可直接粘贴到 Magpie 导入框）', 'success');
    } else {
      await copyToClipboard(agyList.join('\n\n'));
      showToast(`已复制 ${agyList.length} 个账号的 agy/Magpie 导入 JSON`, 'success');
    }
  };

  const handleExportRtJson = async (rtMode: 'merged' | 'individual' | 'agy_individual' | 'agy_merged') => {
    try {
      const res = await callRpc<{ saved: boolean; count: number; path: string }>(
        'exportRtJsonFiles',
        {
          accountIds: effectiveAccounts.map((a) => a.id),
          mode: rtMode,
        }
      );
      if (res.saved) {
        showToast(`成功导出 ${res.count} 个账号的 RT JSON 至 ${res.path}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '导出 RT JSON 失败', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-3xl max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3 border-b border-slate-800 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                mode === 'sale'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-indigo-500/15 text-indigo-400'
              }`}
            >
              {mode === 'sale' ? (
                <ShoppingBag className="w-5 h-5" />
              ) : (
                <Download className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
                {mode === 'sale'
                  ? `一键出号登记（选 ${accounts.length} 号）`
                  : `账号与 RT 导出中心（选 ${accounts.length} 号）`}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 line-clamp-1">
                {mode === 'sale'
                  ? '生成买家交付串复制到剪贴板，并存档交付快照'
                  : '支持导出 TXT、CSV 全字段台账与反重力 RT JSON'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
          {mode === 'sale' && issueAccountsFilteredOut > 0 && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                安全拦截：已自动剔除 <strong>{issueAccountsFilteredOut}</strong> 个「被盗 / 已封号 / 异常」账号，杜绝交付不可用账号！
              </span>
            </div>
          )}

          {mode === 'sale' && warmingAccountsCount > 0 && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200">
              <Clock className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                风控期提醒：当前待售账号中有 <strong>{warmingAccountsCount}</strong> 个仍在「风控养号组」观察期内（未满 7 天/扫码 30 天）；建议等满期自动转入待售库存后再出号，以防买家异地首登风控！
              </span>
            </div>
          )}

          {alreadySoldCount > 0 && (
            <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  注意：所选账号中包含 <strong>{alreadySoldCount}</strong> 个「已售出」账号！
                </span>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={excludeSold}
                  onChange={(e) => setExcludeSold(e.target.checked)}
                  className="rounded border-amber-500/50 bg-slate-950 text-indigo-500"
                />
                自动排除已售与封禁账号
              </label>
            </div>
          )}

          {alreadySoldCount === 0 && mode === 'export' && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeSold}
                onChange={(e) => setExcludeSold(e.target.checked)}
                className="rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
              自动过滤已售出与封号账号（防重卖保护）
            </label>
          )}

          {mode === 'sale' && (
            <div className="space-y-3.5 p-3.5 sm:p-4 rounded-xl bg-slate-950/80 border border-slate-800">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">出号类型</label>
                  <select
                    value={saleType}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSaleType(val);
                      if (val === 'rt_only') setMarkAsSold(false);
                      else setMarkAsSold(true);
                    }}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="full">整号售出</option>
                    <option value="bundle">整号 + RT + GCP 打包</option>
                    <option value="rt_only">仅售反重力 RT（保留主号）</option>
                    <option value="gcp_only">仅售 GCP</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">单号售价（元，选填）</label>
                  <input
                    type="number"
                    step="0.01"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    placeholder="例如：35"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>

                <div className="flex items-center pt-5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={markAsSold}
                      onChange={(e) => setMarkAsSold(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-950 text-emerald-500"
                    />
                    同时将状态标为「已售出」
                  </label>
                </div>
              </div>

              {/* Dedicated Buyer Platform Quick Selector & Buyer ID */}
              <div className="pt-0.5">
                <BuyerSelectField
                  value={buyerInfo}
                  onChange={setBuyerInfo}
                  recentBuyers={effectiveRecentBuyers}
                  label="出号联系平台与买家 ID"
                />
              </div>

              <div>
                <input
                  type="text"
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="售后质保约定 / 出号备注（选填，如：首登包活24小时，买家自备纯净住宅IP）"
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {/* Format Template Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              导出格式模板（点击预设快速切换，或自由编辑占位符）：
            </label>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setTemplate(p.value)}
                  className={`px-2.5 py-1 rounded-md text-xs border transition ${
                    template === p.value
                      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                      : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-indigo-200 focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[11px] text-slate-500">
              可用变量：{'{platform}'} {'{group}'} {'{source}'} {'{title}'} {'{email}'}{' '}
              {'{password}'} {'{recoveryEmail}'} {'{twoFaSecret}'} {'{totp}'} {'{regYear}'}{' '}
              {'{region}'} {'{costPrice}'} {'{salePrice}'} {'{notes}'} {'{createdAt}'} {'{proxy}'}{' '}
              {'{rtToken}'} {'{agyJson}'} {'{subscriptionPlan}'} {'{openaiPlan}'} {'{openaiApiKey}'}{' '}
              {'{openaiAccessToken}'}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={fillEmptyPlaceholder}
                  onChange={(e) => setFillEmptyPlaceholder(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span className="font-medium text-amber-300/90">
                  🛡️ 缺失字段自动填充“无”（杜绝多横杠 -------- 错位，确保字段槽位 1:1 对齐）
                </span>
              </label>
            </div>

            {effectiveAccounts.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/60">
                <span className="text-[11px] font-medium text-emerald-300">
                  ✨ 多号分隔间隔（已选 {effectiveAccounts.length} 个号，微信/QQ发送更清晰）：
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {MULTI_ACCOUNT_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setMultiAccountStyle(opt.value);
                        try {
                          localStorage.setItem(MULTI_ACCOUNT_STYLE_STORAGE_KEY, opt.value);
                        } catch {
                          // Ignore storage fallback
                        }
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition ${
                        multiAccountStyle === opt.value
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 font-medium'
                          : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Customer Explanation Card (No fluff, direct to customer) */}
          <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-500/25 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-indigo-200">
                📖 顾客格式对照（无废话·直发买家）：
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const oneLiner = getExportTemplateOneLiner(template);
                    copyToClipboard(oneLiner);
                    showToast(`已复制单行格式: ${oneLiner}`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 border border-slate-700 transition"
                  title="仅复制一句话格式，如：格式：账号----密码----辅邮----2FA秘钥"
                >
                  <Copy className="w-3 h-3" />
                  复制单行格式
                </button>
                <button
                  type="button"
                  onClick={() => {
                    copyToClipboard(formatExplanation);
                    showToast('已复制分段格式说明！', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600/30 hover:bg-indigo-600/50 text-[11px] font-medium text-indigo-200 border border-indigo-500/40 transition"
                >
                  <Copy className="w-3 h-3" />
                  复制分段说明
                </button>
                <button
                  type="button"
                  onClick={() => {
                    copyToClipboard(customerDeliveryCard);
                    showToast('已复制【卡密+格式说明】！', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600/30 hover:bg-emerald-600/50 text-[11px] font-medium text-emerald-200 border border-emerald-500/40 transition"
                >
                  <ShoppingBag className="w-3 h-3" />
                  复制卡密+格式
                </button>
              </div>
            </div>
            <pre className="text-[11px] font-mono text-indigo-200/90 whitespace-pre-wrap bg-slate-950/70 p-2.5 rounded-lg border border-indigo-500/15 leading-relaxed select-all">
              {formatExplanation}
            </pre>
          </div>

          {/* Live Export Preview */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-slate-300">
                实时导出预览（实际输出 {effectiveAccounts.length} 条）：
              </span>
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(previewText);
                  showToast(`已复制 ${effectiveAccounts.length} 条账号文本`);
                }}
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
              >
                <Copy className="w-3.5 h-3.5" />
                仅复制预览文本
              </button>
            </div>
            <textarea
              readOnly
              rows={effectiveAccounts.length > 1 ? 7 : 4}
              value={previewText}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-xs font-mono text-slate-200 focus:outline-none"
            />
          </div>

          {mode === 'export' && (
            <div className="space-y-2.5 pt-1">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyAllAgyJson}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-xs font-medium text-emerald-200 transition"
                  title="自动将 refresh_token 与邮箱包装成新版 agy/Magpie 导入 JSON 并复制"
                >
                  <Copy className="w-4 h-4 text-emerald-300" />
                  复制 agy/Magpie JSON
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRtJson('agy_individual')}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-emerald-950/50 hover:bg-emerald-900/50 border border-emerald-500/35 text-xs font-medium text-emerald-200 transition"
                  title="为每个账号生成独立的「邮箱.json」，内容为新版 agy/Magpie 导入格式"
                >
                  <FileJson className="w-4 h-4 text-emerald-400" />
                  导出 agy/Magpie 文件 (邮箱.json)
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  导出 CSV 全字段台账
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRtJson('merged')}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
                >
                  <FileJson className="w-4 h-4 text-indigo-400" />
                  导出合并 RT JSON 数组
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRtJson('individual')}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
                >
                  <FileJson className="w-4 h-4 text-cyan-400" />
                  按「邮箱.json」导出到文件夹
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/80">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 whitespace-nowrap"
          >
            关闭
          </button>

          {mode === 'sale' ? (
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(formatExplanation);
                  showToast('已复制格式说明！', 'success');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-indigo-300 bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-700/50 transition whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                复制格式说明
              </button>
              <button
                type="button"
                disabled={submitting || effectiveAccounts.length === 0}
                onClick={() => handleConfirmSale('pure_card')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-40 transition whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                确认出号·仅拷卡密
              </button>
              <button
                type="button"
                disabled={submitting || effectiveAccounts.length === 0}
                onClick={() => handleConfirmSale('with_explanation')}
                className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 transition shadow-lg shadow-emerald-600/25 whitespace-nowrap"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                {submitting ? '处理中...' : '确认出号·拷卡密+格式说明'}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(formatExplanation);
                  showToast('已复制格式说明！', 'success');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-indigo-300 bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-700/50 transition whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                复制格式说明
              </button>
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(customerDeliveryCard);
                  showToast('已复制【卡密+格式说明】！', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-700/50 whitespace-nowrap"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                复制卡密+格式
              </button>
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(previewText);
                  showToast(`已复制 ${effectiveAccounts.length} 条账号文本`);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                复制卡密文本
              </button>
              <button
                type="button"
                onClick={handleSaveTxt}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 shadow-lg shadow-indigo-600/20 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                导出 TXT
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
