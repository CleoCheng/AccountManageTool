import React from 'react';
import { X } from 'lucide-react';
import { AccountDto } from '../types';
import { DrawerTab } from './AccountDrawer';

interface MetaDraft {
  batchTag: string;
  costPrice: string;
  salePrice: string;
  notes: string;
  createdAt: string;
}

interface QuickMetaModalProps {
  account: AccountDto;
  metaDraft: MetaDraft;
  onDraftChange: (draft: MetaDraft) => void;
  savingMeta: boolean;
  onSave: () => Promise<void>;
  onClose: () => void;
  onOpenFullDrawer: (acc: AccountDto, tab: DrawerTab) => void;
  recentBatchTags: string[];
}

export const QuickMetaModal: React.FC<QuickMetaModalProps> = ({
  account,
  metaDraft,
  onDraftChange,
  savingMeta,
  onSave,
  onClose,
  onOpenFullDrawer,
  recentBatchTags,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-2.5 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-4 space-y-3.5 text-xs text-slate-200"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div className="min-w-0">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5 text-sm">
              <span>📦 极速编辑来源 · 价格 · 备注</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
              {account.email}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1 rounded-lg hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source / Batch Tag */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] text-slate-300 font-medium">
              来源渠道 / 进货批次：
            </span>
            {metaDraft.batchTag && (
              <button
                type="button"
                onClick={() => onDraftChange({ ...metaDraft, batchTag: '' })}
                className="text-[11px] text-slate-500 hover:text-slate-300"
              >
                清空
              </button>
            )}
          </div>
          <input
            type="text"
            value={metaDraft.batchTag}
            onChange={(e) => onDraftChange({ ...metaDraft, batchTag: e.target.value })}
            placeholder="如：小狮综合服务站 / yh-no源头批发 / 自注老号"
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
          {recentBatchTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <span className="text-[11px] text-slate-500">常用来源:</span>
              {recentBatchTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onDraftChange({ ...metaDraft, batchTag: tag })}
                  className={`text-[11px] px-2 py-0.5 rounded-md border transition ${
                    metaDraft.batchTag === tag
                      ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/50'
                      : 'bg-slate-800/90 hover:bg-slate-700 text-slate-300 border-slate-700/80'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cost Price & Sale Price */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] text-slate-300 font-medium">进价成本 (¥)：</span>
              {metaDraft.costPrice && (
                <button
                  type="button"
                  onClick={() => onDraftChange({ ...metaDraft, costPrice: '' })}
                  className="text-[11px] text-slate-500 hover:text-slate-300"
                >
                  清空
                </button>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              value={metaDraft.costPrice}
              onChange={(e) => onDraftChange({ ...metaDraft, costPrice: e.target.value })}
              placeholder="如: 12.5"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] text-slate-300 font-medium">
                标价 / 售价 (¥)：
              </span>
              {metaDraft.salePrice && (
                <button
                  type="button"
                  onClick={() => onDraftChange({ ...metaDraft, salePrice: '' })}
                  className="text-[11px] text-slate-500 hover:text-slate-300"
                >
                  清空
                </button>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              value={metaDraft.salePrice}
              onChange={(e) => onDraftChange({ ...metaDraft, salePrice: e.target.value })}
              placeholder="如: 35"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-emerald-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {metaDraft.costPrice.trim() !== '' &&
          metaDraft.salePrice.trim() !== '' &&
          !Number.isNaN(Number(metaDraft.costPrice)) &&
          !Number.isNaN(Number(metaDraft.salePrice)) && (
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-1.5 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">单号预计毛利：</span>
              <span
                className={`font-mono font-semibold ${
                  Number(metaDraft.salePrice) - Number(metaDraft.costPrice) >= 0
                    ? 'text-emerald-300'
                    : 'text-rose-300'
                }`}
              >
                {Number(metaDraft.salePrice) - Number(metaDraft.costPrice) >= 0 ? '+' : ''}¥
                {Number(
                  (Number(metaDraft.salePrice) - Number(metaDraft.costPrice)).toFixed(2)
                )}
              </span>
            </div>
          )}

        {/* Notes */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] text-slate-300 font-medium">
              账号备注（一级列表直显）：
            </span>
            {metaDraft.notes && (
              <button
                type="button"
                onClick={() => onDraftChange({ ...metaDraft, notes: '' })}
                className="text-[11px] text-slate-500 hover:text-slate-300"
              >
                清空
              </button>
            )}
          </div>
          <textarea
            rows={2}
            value={metaDraft.notes}
            onChange={(e) => onDraftChange({ ...metaDraft, notes: e.target.value })}
            placeholder="输入任意账号备注（如：已过家庭组验证、带Google Voice、买家预订等）..."
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* Stock-in Time (CreatedAt) with 7-Day / 30-Day Quick Presets */}
        <div>
          <div className="flex items-center justify-between flex-wrap gap-1 mb-1.5">
            <span className="text-[11px] text-slate-300 font-medium">
              🕒 入库时间 (7天/扫码1月校准)：
            </span>
            <div className="flex items-center gap-1 flex-wrap">
              {[
                { label: '✓ 扫码满1月(30天前)', daysAgo: 30, cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30' },
                { label: '✓ 设为满7天(7天前)', daysAgo: 7, cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25' },
                { label: '设为10天前', daysAgo: 10, cls: 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700' },
                { label: '⏳ 设为今天', daysAgo: 0, cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30' },
                { label: '设为3天前', daysAgo: 3, cls: 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() - preset.daysAgo);
                    const pad = (n: number) => String(n).padStart(2, '0');
                    const formatted = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
                    onDraftChange({ ...metaDraft, createdAt: formatted });
                  }}
                  className={`px-1.5 py-0.5 rounded text-[11px] border transition ${preset.cls}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <input
            type="text"
            value={metaDraft.createdAt}
            onChange={(e) => onDraftChange({ ...metaDraft, createdAt: e.target.value })}
            placeholder="YYYY-MM-DD HH:mm:ss"
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-sky-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullDrawer(account, 'basic');
            }}
            className="text-xs text-indigo-400 hover:underline"
          >
            打开完整详情 &rarr;
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingMeta}
              onClick={onSave}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-xs"
            >
              {savingMeta ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
