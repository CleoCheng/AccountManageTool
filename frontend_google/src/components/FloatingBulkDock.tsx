import React from 'react';
import {
  Edit3,
  Copy,
  FolderOpen,
  ShoppingBag,
  Download,
  Trash2,
  Check,
  Ban,
  ShieldCheck,
  ShieldAlert,
  X,
  Zap,
  Globe,
} from 'lucide-react';
import { AccountDto } from '../types';

interface FloatingBulkDockProps {
  selectedCount: number;
  totalFilteredCount: number;
  financialStats: {
    totalCost: number;
    totalSale: number;
  };
  onSelectAllVisible: () => void;
  onInvertSelection: () => void;
  onSelectFirstN: (n: number) => void;
  onClearSelection: () => void;
  onOpenBatchEdit: () => void;
  onBatchCopyStrings: () => void;
  onOpenBatchAssignGroup: () => void;
  onOpenBatchSale: () => void;
  onOpenBatchExport: () => void;
  onBatchSetAccountStatus: (status: string) => void;
  onBatchUpdateSaleStatus: (saleStatus: string) => void;
  onBatchMarkSecured: () => void;
  onBatchDelete: () => void;
  onBatchAutoExtractRt?: () => void;
  batchOAuthRunning?: boolean;
  onBatchFetchRegion?: () => void;
  batchRegionRunning?: boolean;
  selectedAccounts: AccountDto[];
}

export const FloatingBulkDock: React.FC<FloatingBulkDockProps> = ({
  selectedCount,
  totalFilteredCount,
  financialStats,
  onSelectAllVisible,
  onInvertSelection,
  onSelectFirstN,
  onClearSelection,
  onOpenBatchEdit,
  onBatchCopyStrings,
  onOpenBatchAssignGroup,
  onOpenBatchSale,
  onOpenBatchExport,
  onBatchSetAccountStatus,
  onBatchUpdateSaleStatus,
  onBatchMarkSecured,
  onBatchDelete,
  onBatchAutoExtractRt,
  batchOAuthRunning = false,
  onBatchFetchRegion,
  batchRegionRunning = false,
  selectedAccounts,
}) => {
  if (selectedCount === 0) return null;

  const selectedGoogleCount = selectedAccounts.filter(
    (a) => !a.platform || a.platform.toLowerCase() === 'google'
  ).length;

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[96vw] bg-[#101727]/95 backdrop-blur-xl border border-indigo-400/30 shadow-2xl shadow-black/60 rounded-2xl px-4 py-2.5 flex items-center gap-3 overflow-x-auto no-scrollbar animate-in fade-in slide-in-from-bottom-4 duration-200">
      {/* 1. Selected Badge + Financials */}
      <div className="flex items-center gap-2 shrink-0">
        <span className="px-2.5 py-1 rounded-xl bg-indigo-600/30 border border-indigo-500/50 text-indigo-100 font-semibold text-xs whitespace-nowrap">
          已选 {selectedCount} 项
        </span>

        {(financialStats.totalCost > 0 || financialStats.totalSale > 0) && (
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-amber-200 whitespace-nowrap">
            {financialStats.totalCost > 0 ? `成本 ¥${financialStats.totalCost}` : ''}
            {financialStats.totalCost > 0 && financialStats.totalSale > 0 ? ' · ' : ''}
            {financialStats.totalSale > 0 ? `货值 ¥${financialStats.totalSale}` : ''}
          </span>
        )}
      </div>

      {/* 2. Selection Shortcuts */}
      <div className="hidden md:flex items-center gap-1 shrink-0 text-slate-300">
        <button
          type="button"
          onClick={onSelectAllVisible}
          className="px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] border border-slate-700/70 whitespace-nowrap"
        >
          全选({totalFilteredCount})
        </button>
        <button
          type="button"
          onClick={onInvertSelection}
          className="px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] border border-slate-700/70 whitespace-nowrap"
        >
          反选
        </button>
        {[10, 20].map((n) =>
          totalFilteredCount >= n ? (
            <button
              key={n}
              type="button"
              onClick={() => onSelectFirstN(n)}
              className="px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] border border-slate-700/70 whitespace-nowrap"
            >
              前{n}
            </button>
          ) : null
        )}
        <button
          type="button"
          onClick={onClearSelection}
          className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          title="取消选择"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="w-px h-5 bg-slate-800 shrink-0" />

      {/* 3. Primary Workbench Button */}
      <button
        type="button"
        onClick={onOpenBatchEdit}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-bold text-xs shadow-md shadow-indigo-600/30 whitespace-nowrap shrink-0 transition"
      >
        <Edit3 className="w-3.5 h-3.5" />
        <span>批量修改工作台</span>
      </button>

      {/* 4. Action Buttons */}
      <div className="flex items-center gap-1.5 shrink-0 text-xs">
        <button
          type="button"
          onClick={onBatchCopyStrings}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-200 border border-indigo-500/30 font-medium whitespace-nowrap transition"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>拷串</span>
        </button>

        <button
          type="button"
          onClick={onOpenBatchAssignGroup}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-violet-200 border border-violet-500/30 font-medium whitespace-nowrap transition"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>分组</span>
        </button>

        <button
          type="button"
          onClick={onOpenBatchSale}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/40 font-medium whitespace-nowrap transition"
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>出号</span>
        </button>

        {onBatchAutoExtractRt && selectedGoogleCount > 0 && (
          <button
            type="button"
            disabled={batchOAuthRunning}
            onClick={onBatchAutoExtractRt}
            title="按顺序在后台静默无头登录勾选的 Google 账号、过 2FA、勾选权限并提取保存最新 RT（全程不控制鼠标）"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-500/40 font-medium whitespace-nowrap transition disabled:opacity-50"
          >
            <Zap className="w-3.5 h-3.5 text-cyan-300" />
            <span>
              {batchOAuthRunning ? '后台批量取RT中...' : `批量后台取RT(${selectedGoogleCount})`}
            </span>
          </button>
        )}

        {onBatchFetchRegion && selectedGoogleCount > 0 && (
          <button
            type="button"
            disabled={batchRegionRunning}
            onClick={onBatchFetchRegion}
            title="按顺序在后台无头浏览器自动访问 policies.google.com/terms（未登录时自动登录+过2FA）获取账号关联国家/地区"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/40 font-medium whitespace-nowrap transition disabled:opacity-50"
          >
            <Globe className="w-3.5 h-3.5 text-emerald-300" />
            <span>
              {batchRegionRunning ? '批量查地区中...' : `批量查地区(${selectedGoogleCount})`}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenBatchExport}
          className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>导出</span>
        </button>

        <button
          type="button"
          onClick={onBatchMarkSecured}
          title="一键标记已改密并加固"
          className="hidden md:inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 whitespace-nowrap transition"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>已改安全</span>
        </button>

        <button
          type="button"
          onClick={() => onBatchUpdateSaleStatus('in_stock')}
          className="hidden lg:inline-flex items-center px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 whitespace-nowrap transition"
        >
          标待售
        </button>

        <button
          type="button"
          onClick={() => onBatchUpdateSaleStatus('warming')}
          title="将选中的账号放入「风控养号组」"
          className="hidden xl:inline-flex items-center px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 whitespace-nowrap transition"
        >
          标养号
        </button>

        <button
          type="button"
          onClick={() => onBatchSetAccountStatus('risk')}
          title="将选中的账号标记为风控需验证，入库养号时间将全部重新起算（常规7天 / 扫码养号30天观察期）"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-orange-500/20 hover:bg-orange-500/35 text-orange-200 border border-orange-500/40 whitespace-nowrap transition shadow-xs cursor-pointer"
        >
          <ShieldAlert className="w-3.5 h-3.5 text-orange-300" />
          <span>标风控(重算)</span>
        </button>

        <button
          type="button"
          onClick={() => onBatchSetAccountStatus('banned')}
          className="hidden lg:inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 whitespace-nowrap transition"
        >
          <Ban className="w-3.5 h-3.5" />
          <span>标封号</span>
        </button>

        <button
          type="button"
          onClick={onBatchDelete}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 border border-rose-500/40 whitespace-nowrap transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">删除</span>
        </button>
      </div>
    </div>
  );
};
