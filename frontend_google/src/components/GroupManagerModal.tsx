import React, { useState } from 'react';
import { FolderPlus, Palette, Pencil, Trash2, X, Check, FolderOpen } from 'lucide-react';
import { AccountDto, AccountGroupDto, GROUP_COLOR_STYLES } from '../types';
import { callRpc } from '../rpc';

interface GroupManagerModalProps {
  isOpen: boolean;
  mode: 'manage' | 'assign';
  assignTargetIds?: number[];
  assignTargetLabel?: string;
  currentAssignedGroup?: string;
  groups: Array<AccountGroupDto & { count: number; totalCount?: number }>;
  customGroups: AccountGroupDto[];
  onClose: () => void;
  onGroupsUpdated: (nextCustomGroups: AccountGroupDto[], nextAccounts?: AccountDto[]) => void;
  onAssigned?: (groupName: string) => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const COLOR_KEYS = Object.keys(GROUP_COLOR_STYLES);
const QUICK_PRESET_NAMES = ['主力自用', '待售成品', '扫码养号', '养号批', '学生认证', 'Plus会员'];

export const GroupManagerModal: React.FC<GroupManagerModalProps> = ({
  isOpen,
  mode,
  assignTargetIds = [],
  assignTargetLabel = '',
  currentAssignedGroup = '',
  groups,
  customGroups,
  onClose,
  onGroupsUpdated,
  onAssigned,
  showToast,
}) => {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>('violet');
  const [editingOldName, setEditingOldName] = useState<string | null>(null);
  const [editingNewName, setEditingNewName] = useState('');
  const [editingColor, setEditingColor] = useState('violet');
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const handleCreateGroup = async (assignImmediately = false) => {
    const trimmed = newName.trim();
    if (!trimmed) {
      showToast('请输入分组名称', 'warning');
      return;
    }
    setBusy(true);
    try {
      const merged: AccountGroupDto[] = [
        ...customGroups.filter((g) => g.name.toLowerCase() !== trimmed.toLowerCase()),
        { name: trimmed, color: newColor },
      ];
      const res = await callRpc<{ customGroups: AccountGroupDto[] }>('saveCustomGroups', {
        groups: merged,
      });
      onGroupsUpdated(res.customGroups || merged);
      setNewName('');
      if (assignImmediately && onAssigned) {
        await onAssigned(trimmed);
        onClose();
      } else {
        showToast(`已创建分组「${trimmed}」`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '保存分组失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRenameOrColor = async (oldName: string) => {
    const targetName = editingNewName.trim();
    if (!targetName) {
      showToast('分组名称不能为空', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await callRpc<{ customGroups: AccountGroupDto[]; accounts: AccountDto[] }>(
        'renameAccountGroup',
        {
          oldName,
          newName: targetName,
          color: editingColor,
        }
      );
      onGroupsUpdated(res.customGroups || [], res.accounts);
      setEditingOldName(null);
      showToast(`已更新分组「${targetName}」`, 'success');
    } catch (err: any) {
      showToast(err.message || '重命名分组失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGroup = async (groupName: string, count: number) => {
    if (count > 0) {
      const msg = `确定删除分组「${groupName}」吗？\n组内的 ${count} 个账号不会被删除，仅自动移回「未分组」。`;
      if (!window.confirm(msg)) return;
    }

    setBusy(true);
    try {
      const res = await callRpc<{ customGroups: AccountGroupDto[]; accounts: AccountDto[] }>(
        'deleteAccountGroup',
        { groupName }
      );
      onGroupsUpdated(res.customGroups || [], res.accounts);
      showToast(`已移除分组「${groupName}」`, 'success');
    } catch (err: any) {
      showToast(err.message || '删除分组失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const emptyGroups = groups.filter((g) => (g.totalCount ?? g.count) === 0);

  const handlePruneEmptyGroups = async () => {
    if (emptyGroups.length === 0) return;
    setBusy(true);
    try {
      const emptyNames = new Set(emptyGroups.map((g) => g.name.toLowerCase()));
      const nextGroups = customGroups.filter((g) => !emptyNames.has(g.name.toLowerCase()));
      const res = await callRpc<{ customGroups: AccountGroupDto[] }>('saveCustomGroups', {
        groups: nextGroups,
      });
      onGroupsUpdated(res.customGroups || nextGroups);
      showToast(`已清理 ${emptyGroups.length} 个空分组`, 'success');
    } catch (err: any) {
      showToast(err.message || '清理空分组失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/90 shadow-2xl overflow-hidden text-xs text-slate-200"
      >
        {/* Header */}
        <div className="px-4 py-3 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100">
                {mode === 'assign' ? '设置账号分组' : '管理自定义分组与配色'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {mode === 'assign'
                  ? assignTargetLabel || `已选 ${assignTargetIds.length} 个账号`
                  : '创建如「学生组」「Plus主力」「美区老号」等彩色标签'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[72vh] overflow-y-auto">
          {/* Quick Assign Mode: 1-click choose existing group or Ungrouped */}
          {mode === 'assign' && onAssigned && (
            <div className="space-y-2">
              <div className="text-[11px] text-slate-400 font-medium">点击直接归入分组：</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onAssigned('');
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition ${
                    !currentAssignedGroup
                      ? 'bg-slate-800 text-white border-indigo-500 ring-1 ring-indigo-500/40'
                      : 'bg-slate-950/80 text-slate-300 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <span>📁 未分组</span>
                  {!currentAssignedGroup && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                </button>

                {groups.map((g) => {
                  const style = GROUP_COLOR_STYLES[g.color] || GROUP_COLOR_STYLES.violet;
                  const active = currentAssignedGroup === g.name;
                  return (
                    <button
                      key={g.name}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onAssigned(g.name);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition ${
                        active ? style.active : style.pill
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${style.dot}`} />
                      <span>{g.name}</span>
                      <span className="opacity-70 font-mono text-[11px]">{g.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Create New Colored Group */}
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
              <span>{mode === 'assign' ? '或新建分组并立即归入：' : '新建彩色分组：'}</span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateGroup(mode === 'assign');
                  }
                }}
                placeholder="输入新分组名（如：主力自用、待售成品、养号批）"
                className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={busy || !newName.trim()}
                onClick={() => handleCreateGroup(mode === 'assign')}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium whitespace-nowrap transition"
              >
                {mode === 'assign' ? '新建并归入' : '+ 添加分组'}
              </button>
            </div>

            {QUICK_PRESET_NAMES.some(
              (p) => !groups.some((g) => g.name.trim().toLowerCase() === p.toLowerCase())
            ) && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">一键填入:</span>
                {QUICK_PRESET_NAMES.filter(
                  (p) => !groups.some((g) => g.name.trim().toLowerCase() === p.toLowerCase())
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNewName(preset)}
                    className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-[11px] text-slate-300 border border-slate-800 hover:border-slate-600 transition"
                  >
                    +{preset}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <Palette className="w-3.5 h-3.5 text-slate-500 mr-0.5" />
              {COLOR_KEYS.map((ck) => {
                const st = GROUP_COLOR_STYLES[ck];
                const selected = newColor === ck;
                return (
                  <button
                    key={ck}
                    type="button"
                    onClick={() => setNewColor(ck)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition ${
                      selected ? st.active : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                    <span>{st.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Existing Groups List (Manage Mode or Reference) */}
          {mode === 'manage' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-medium text-slate-400">
                  已有分组（共 {groups.length} 个）：
                </div>
                {emptyGroups.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePruneEmptyGroups}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-[11px] transition"
                    title={`一键移除 ${emptyGroups.map((g) => g.name).join('、')} 等 0 账号的空分组选项`}
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>清理空分组 ({emptyGroups.length})</span>
                  </button>
                )}
              </div>

              {groups.length === 0 ? (
                <div className="py-6 text-center text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800/70">
                  暂无自定义分组，可在上方创建一个新分组
                </div>
              ) : (
                <div className="space-y-1.5">
                  {groups.map((g) => {
                    const style = GROUP_COLOR_STYLES[g.color] || GROUP_COLOR_STYLES.violet;
                    const isEditing = editingOldName === g.name;

                    return (
                      <div
                        key={g.name}
                        className="rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2 space-y-2"
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingNewName}
                                onChange={(e) => setEditingNewName(e.target.value)}
                                className="flex-1 rounded-lg bg-slate-900 border border-indigo-500 px-2.5 py-1 text-xs text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleSaveRenameOrColor(g.name)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                              >
                                保存
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingOldName(null)}
                                className="px-2 py-1 rounded-lg bg-slate-800 text-slate-400 hover:text-slate-200"
                              >
                                取消
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {COLOR_KEYS.map((ck) => {
                                const st = GROUP_COLOR_STYLES[ck];
                                return (
                                  <button
                                    key={ck}
                                    type="button"
                                    onClick={() => setEditingColor(ck)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border ${
                                      editingColor === ck
                                        ? st.active
                                        : 'bg-slate-900 border-slate-800 text-slate-400'
                                    }`}
                                  >
                                    <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                                    <span>{st.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium ${style.pill}`}
                              >
                                <span className={`w-2 h-2 rounded-full ${style.dot}`} />
                                <span className="truncate max-w-44">{g.name}</span>
                              </span>
                              <span className="text-[11px] text-slate-500 font-mono">
                                {g.totalCount ?? g.count} 个账号
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingOldName(g.name);
                                  setEditingNewName(g.name);
                                  setEditingColor(g.color || 'violet');
                                }}
                                title="改名或调整颜色"
                                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/80 transition"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteGroup(g.name, g.totalCount ?? g.count)}
                                title="删除分组（账号保留在未分组）"
                                className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 border border-rose-500/25 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
