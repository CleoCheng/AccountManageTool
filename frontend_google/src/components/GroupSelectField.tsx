import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { AccountDto, AccountGroupDto, GROUP_COLOR_STYLES } from '../types';
import { callRpc } from '../rpc';

interface GroupSelectFieldProps {
  value: string;
  onChange: (nextGroupName: string) => void;
  groups: Array<AccountGroupDto & { count?: number }>;
  onGroupsMutated?: (nextCustomGroups: AccountGroupDto[], nextAccounts?: AccountDto[]) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'warning') => void;
  placeholder?: string;
}

const COLOR_KEYS = ['violet', 'blue', 'emerald', 'amber', 'cyan', 'rose', 'indigo'];
const QUICK_GROUP_SUGGESTIONS = ['主力自用', '待售成品', '扫码养号', '养号批', '学生认证', 'Plus会员'];

export const GroupSelectField: React.FC<GroupSelectFieldProps> = ({
  value,
  onChange,
  groups,
  onGroupsMutated,
  showToast,
  placeholder = '不设分组（留空未分组）',
}) => {
  const [open, setOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftColor, setDraftColor] = useState('violet');
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const trimmedValue = (value || '').trim();
  const matchedGroup = groups.find(
    (g) => g.name.trim().toLowerCase() === trimmedValue.toLowerCase()
  );
  const activeColorKey = matchedGroup?.color || 'violet';
  const activeStyle = GROUP_COLOR_STYLES[activeColorKey] || GROUP_COLOR_STYLES.violet;

  const existingLowerSet = new Set(groups.map((g) => g.name.trim().toLowerCase()));
  const availablePresets = QUICK_GROUP_SUGGESTIONS.filter(
    (s) => !existingLowerSet.has(s.toLowerCase())
  );

  const handleCreateAndSelect = async (rawName: string, color = draftColor) => {
    const clean = rawName.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const merged: AccountGroupDto[] = [
        ...groups
          .map((g) => ({ name: g.name, color: g.color }))
          .filter((g) => g.name.trim().toLowerCase() !== clean.toLowerCase()),
        { name: clean, color },
      ];
      const res = await callRpc<{ customGroups: AccountGroupDto[] }>('saveCustomGroups', {
        groups: merged,
      });
      onGroupsMutated?.(res.customGroups || merged);
      onChange(clean);
      setDraftName('');
      setOpen(false);
      showToast?.(`已创建并选择分组「${clean}」`, 'success');
    } catch {
      // Fallback: still apply group name locally even if saving metadata fails
      onChange(clean);
      setDraftName('');
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickDeleteOption = async (
    e: React.MouseEvent,
    groupName: string,
    count?: number
  ) => {
    e.stopPropagation();
    const tip =
      count && count > 0
        ? `确定移除分组选项「${groupName}」吗？\n（原组内 ${count} 个账号不会被删除，仅自动移回「未分组」）`
        : `确定移除分组选项「${groupName}」吗？`;
    if (!window.confirm(tip)) return;

    setBusy(true);
    try {
      const res = await callRpc<{ customGroups: AccountGroupDto[]; accounts: AccountDto[] }>(
        'deleteAccountGroup',
        { groupName }
      );
      onGroupsMutated?.(res.customGroups || [], res.accounts);
      if (trimmedValue.toLowerCase() === groupName.toLowerCase()) {
        onChange('');
      }
      showToast?.(`已移除分组「${groupName}」`, 'success');
    } catch (err: any) {
      showToast?.(err.message || '移除分组失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className={`w-full rounded-lg bg-slate-900 border px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 cursor-pointer select-none transition ${
          open
            ? 'border-indigo-500 ring-1 ring-indigo-500/30 text-slate-100'
            : 'border-slate-700 hover:border-slate-600 text-slate-200'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {trimmedValue ? (
            <>
              <span className={`w-2 h-2 rounded-full shrink-0 ${activeStyle.dot}`} />
              <span className="font-medium text-slate-100 truncate">{trimmedValue}</span>
            </>
          ) : (
            <>
              <FolderOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-slate-400 truncate">{placeholder}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {trimmedValue && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              title="清除分组（设为未分组）"
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
              open ? 'rotate-180 text-indigo-400' : ''
            }`}
          />
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 min-w-[250px] rounded-xl bg-slate-900 border border-slate-700 shadow-2xl z-50 overflow-hidden text-xs">
          {/* Option 0: Ungrouped */}
          <div className="p-1.5 max-h-52 overflow-y-auto space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left transition ${
                !trimmedValue
                  ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/35 font-medium'
                  : 'text-slate-300 hover:bg-slate-800 border border-transparent'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
                <span>不设分组（未分组）</span>
              </span>
              {!trimmedValue && <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
            </button>

            {groups.length > 0 && (
              <div className="pt-1 pb-0.5 px-2 text-[11px] text-slate-500 flex items-center justify-between">
                <span>已有分组（点右侧垃圾桶可清理多余项）</span>
              </div>
            )}

            {groups.map((g) => {
              const st = GROUP_COLOR_STYLES[g.color] || GROUP_COLOR_STYLES.violet;
              const isSelected = trimmedValue.toLowerCase() === g.name.trim().toLowerCase();
              return (
                <div
                  key={g.name}
                  onClick={() => {
                    onChange(g.name);
                    setOpen(false);
                  }}
                  className={`group/opt w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer transition ${
                    isSelected
                      ? 'bg-slate-800 text-white border border-indigo-500/40 font-medium'
                      : 'text-slate-200 hover:bg-slate-800/80 border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} />
                    <span className="truncate">{g.name}</span>
                    {typeof g.count === 'number' && (
                      <span className="text-[11px] font-mono text-slate-500">{g.count}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => handleQuickDeleteOption(e, g.name, g.count)}
                      title={`移除分组「${g.name}」（不删账号）`}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-950/80 opacity-65 group-hover/opt:opacity-100 transition"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Inline Create New Group + Practical Presets */}
          <div className="p-2.5 bg-slate-950/90 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateAndSelect(draftName);
                  }
                }}
                placeholder="输入新分组名回车创建..."
                className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={busy || !draftName.trim()}
                onClick={() => handleCreateAndSelect(draftName)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium whitespace-nowrap transition"
              >
                <Plus className="w-3 h-3" />
                <span>新建</span>
              </button>
            </div>

            {/* Color Dot Selector */}
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] text-slate-500">标签色:</span>
              <div className="flex items-center gap-1.5">
                {COLOR_KEYS.map((ck) => {
                  const st = GROUP_COLOR_STYLES[ck];
                  const active = draftColor === ck;
                  return (
                    <button
                      key={ck}
                      type="button"
                      onClick={() => setDraftColor(ck)}
                      title={st.label}
                      className={`w-4 h-4 rounded-full flex items-center justify-center transition ${
                        active ? 'ring-2 ring-white/80 scale-110' : 'opacity-65 hover:opacity-100'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${st.dot}`} />
                    </button>
                  );
                })}
              </div>
            </div>

            {availablePresets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="text-[11px] text-slate-500 mr-0.5">常用:</span>
                {availablePresets.slice(0, 4).map((preset, idx) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleCreateAndSelect(preset, COLOR_KEYS[idx % COLOR_KEYS.length])
                    }
                    className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-[11px] text-slate-300 border border-slate-800 hover:border-slate-600 transition"
                  >
                    +{preset}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
