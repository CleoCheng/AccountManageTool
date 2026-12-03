import React from 'react';
import { Gamepad2, X } from 'lucide-react';
import { AccountDto, COMMON_GAME_PRESETS } from '../types';
import { DrawerTab } from './AccountDrawer';

interface QuickStatusModalProps {
  account: AccountDto;
  rowStatusDraft: {
    status: string;
    gameTags: string;
    issueNotes: string;
  };
  onDraftChange: (draft: { status: string; gameTags: string; issueNotes: string }) => void;
  onClose: () => void;
  onSave: (id: number, accountStatus: string, gameTags: string, issueNotes: string) => Promise<void>;
  onOpenFullDrawer: (acc: AccountDto, tab: DrawerTab) => void;
}

export const QuickStatusModal: React.FC<QuickStatusModalProps> = ({
  account,
  rowStatusDraft,
  onDraftChange,
  onClose,
  onSave,
  onOpenFullDrawer,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-2.5 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-4 space-y-3 text-xs text-slate-200"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div className="min-w-0">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5 text-sm">
              <Gamepad2 className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>标记账号健康与绑定游戏</span>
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

        <div>
          <div className="text-[11px] text-slate-400 mb-1.5">快速选择状态：</div>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              { key: 'normal', label: '🟢 正常可用' },
              { key: 'banned', label: '🚫 已封号/封禁' },
              { key: 'stolen', label: '🦹 被盗/被找回' },
              { key: 'game_issue', label: '🎮 游戏异常/问题' },
              { key: 'risk', label: '⚠️ 风控需验证' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onDraftChange({ ...rowStatusDraft, status: item.key })}
                className={`px-2.5 py-2 rounded-lg text-left text-xs border transition ${
                  rowStatusDraft.status === item.key
                    ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200 font-semibold'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          {rowStatusDraft.status === 'risk' && (
            <div className="mt-2 p-2 rounded-lg bg-orange-950/40 border border-orange-500/40 text-[11px] text-orange-200 flex items-center gap-1.5">
              <span className="text-sm shrink-0">🛡️</span>
              <span>
                <strong>风控重养机制：</strong>
                保存后将自动把该账号的养号时间重置为今天（常规账号 7 天观察期，【扫码养号】分组 30 天 / 1 个月观察期）。
              </span>
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] text-slate-400">绑定游戏 / 业务标签：</span>
            <span className="text-[11px] text-slate-500">点下方快速追加</span>
          </div>
          <input
            type="text"
            value={rowStatusDraft.gameTags}
            onChange={(e) =>
              onDraftChange({ ...rowStatusDraft, gameTags: e.target.value })
            }
            placeholder="如: 部落冲突(COC), 原神, Sora..."
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          />
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {COMMON_GAME_PRESETS.slice(0, 6).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  const cur = rowStatusDraft.gameTags
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (!cur.includes(g)) {
                    onDraftChange({
                      ...rowStatusDraft,
                      gameTags: cur.length ? `${rowStatusDraft.gameTags}, ${g}` : g,
                    });
                  }
                }}
                className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/80"
              >
                +{g}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400 mb-1">异常 / 封号 / 被盗说明：</div>
          <input
            type="text"
            value={rowStatusDraft.issueNotes}
            onChange={(e) =>
              onDraftChange({ ...rowStatusDraft, issueNotes: e.target.value })
            }
            placeholder="如: 原号主找回 / 需接码解封..."
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullDrawer(account, 'game');
            }}
            className="text-xs text-indigo-400 hover:underline"
          >
            完整编辑 &rarr;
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
              onClick={async () => {
                await onSave(
                  account.id,
                  rowStatusDraft.status,
                  rowStatusDraft.gameTags,
                  rowStatusDraft.issueNotes
                );
                onClose();
              }}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs"
            >
              保存标记
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
