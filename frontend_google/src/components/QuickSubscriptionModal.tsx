import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Check,
  Trash2,
  Tag,
  Plus,
  Palette,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  AccountDto,
  SUBSCRIPTION_PLAN_PRESETS,
  SUBSCRIPTION_COLOR_PALETTE,
  SubscriptionPlanPreset,
  getSubscriptionPlanMeta,
} from '../types';
import { callRpc } from '../rpc';

interface QuickSubscriptionModalProps {
  account: AccountDto | null;
  isOpen: boolean;
  customSubscriptions: SubscriptionPlanPreset[];
  onClose: () => void;
  onSave: (accountId: number, subscriptionPlan: string) => Promise<void>;
  onCustomSubscriptionsUpdated?: (next: SubscriptionPlanPreset[]) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const COMMON_EMOJIS = ['📱', '🎓', '👑', '☁️', '⚡', '💎', '🚀', '🛡️', '💻', '💳', '⭐'];
const COLOR_KEYS = Object.keys(SUBSCRIPTION_COLOR_PALETTE);

export const QuickSubscriptionModal: React.FC<QuickSubscriptionModalProps> = ({
  account,
  isOpen,
  customSubscriptions = [],
  onClose,
  onSave,
  onCustomSubscriptionsUpdated,
  showToast,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [customText, setCustomText] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // Inline "Add Custom Subscription Type" Form State
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeShort, setNewTypeShort] = useState('');
  const [newTypeIcon, setNewTypeIcon] = useState('⭐');
  const [newTypeColor, setNewTypeColor] = useState('purple');
  const [savingNewType, setSavingNewType] = useState(false);

  // Initialize ONLY when modal opens or switches account ID — never wiped by background polling or preset updates!
  useEffect(() => {
    if (!isOpen || !account) return;
    const current = account.subscriptionPlan || '';
    setSelectedPlan(current);
    const allKnown = [...SUBSCRIPTION_PLAN_PRESETS, ...customSubscriptions];
    const isKnown = allKnown.some(
      (p) => p.key.toLowerCase() === current.toLowerCase() || p.label === current
    );
    setCustomText(isKnown ? '' : current);
    setShowAddForm(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, account?.id]);

  if (!isOpen || !account) return null;

  const currentMeta = getSubscriptionPlanMeta(account.subscriptionPlan, customSubscriptions);

  const handleApply = async (planValue: string) => {
    setSaving(true);
    try {
      await onSave(account.id, planValue.trim());
      const meta = getSubscriptionPlanMeta(planValue, customSubscriptions);
      showToast?.(
        planValue
          ? `✅ 已成功设置订阅: ${meta?.label || planValue}`
          : '✅ 已清空该账号的订阅计划',
        'success'
      );
      onClose();
    } catch (err: any) {
      showToast?.(err?.message || '保存订阅失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomType = async (applyImmediately: boolean) => {
    const trimmedName = newTypeName.trim();
    if (!trimmedName) {
      showToast?.('请输入订阅种类名称（如：Pixel 8 Pro 订阅）', 'warning');
      return;
    }

    setSavingNewType(true);
    try {
      const colorStyle = SUBSCRIPTION_COLOR_PALETTE[newTypeColor] || SUBSCRIPTION_COLOR_PALETTE.purple;
      const cleanShort = (newTypeShort.trim() || trimmedName).slice(0, 8);
      const cleanKey = trimmedName;

      const newPreset: SubscriptionPlanPreset = {
        key: cleanKey,
        label: trimmedName,
        shortLabel: cleanShort,
        icon: newTypeIcon,
        color: newTypeColor,
        badgeClass: colorStyle.badgeClass,
        dotClass: colorStyle.dotClass,
        isCustom: true,
      };

      const mergedList = [
        ...customSubscriptions.filter(
          (c) => c.key.toLowerCase() !== cleanKey.toLowerCase() && c.label.toLowerCase() !== trimmedName.toLowerCase()
        ),
        newPreset,
      ];

      const res = await callRpc<{ customSubscriptions: SubscriptionPlanPreset[] }>('saveCustomSubscriptions', {
        subscriptions: mergedList,
      });

      const updatedList = res.customSubscriptions || mergedList;
      onCustomSubscriptionsUpdated?.(updatedList);

      setNewTypeName('');
      setNewTypeShort('');
      setShowAddForm(false);
      showToast?.(`✅ 已成功添加订阅种类「${trimmedName}」`, 'success');

      if (applyImmediately) {
        await handleApply(cleanKey);
      }
    } catch (err: any) {
      showToast?.(err?.message || '添加订阅种类失败', 'error');
    } finally {
      setSavingNewType(false);
    }
  };

  const handleDeleteCustomType = async (key: string, label: string) => {
    if (!window.confirm(`确定要移除自定义订阅种类「${label}」吗？`)) return;
    try {
      const res = await callRpc<{ customSubscriptions: SubscriptionPlanPreset[] }>('deleteCustomSubscription', {
        key,
        clearAccounts: false,
      });
      const updatedList = res.customSubscriptions || customSubscriptions.filter((c) => c.key !== key);
      onCustomSubscriptionsUpdated?.(updatedList);
      showToast?.(`已移除订阅种类「${label}」`, 'success');
    } catch (err: any) {
      showToast?.(err?.message || '删除订阅种类失败', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      {/* Backdrop: use onMouseDown so text-selection drags from inside the dialog never close the modal */}
      <div
        className="absolute inset-0 bg-slate-950/80 backdrop-blur-md transition-opacity"
        onMouseDown={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative w-full max-w-lg rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-700/80 shadow-2xl shadow-indigo-950/50 overflow-hidden transform transition-all duration-200 scale-100 ring-1 ring-white/10">
        {/* Glow Accent */}
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500" />

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0 shadow-inner">
              <Sparkles className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span>快捷设置账号订阅计划</span>
                {currentMeta ? (
                  <span
                    className={`px-2 py-0.2 rounded-full text-[11px] font-medium border ${currentMeta.badgeClass}`}
                  >
                    当前: {currentMeta.shortLabel}
                  </span>
                ) : (
                  <span className="px-2 py-0.2 rounded-full text-[11px] bg-slate-800 text-slate-400 border border-slate-700">
                    当前无订阅
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-400 font-mono truncate mt-0.5" title={account.email}>
                {account.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Section 1: Built-in Presets */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <span>⚡ 官方与常见预设（点击立即应用）：</span>
              </span>
              <span className="text-[11px] text-slate-500">点击卡片直接应用</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {SUBSCRIPTION_PLAN_PRESETS.map((p) => {
                const isCurrent = (account.subscriptionPlan || '').toLowerCase() === p.key.toLowerCase();
                const isSelected = (selectedPlan || '').toLowerCase() === p.key.toLowerCase();

                return (
                  <button
                    key={p.key}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setSelectedPlan(p.key);
                      setCustomText('');
                      handleApply(p.key);
                    }}
                    className={`group relative p-2.5 rounded-xl border text-left transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected || isCurrent
                        ? `${p.badgeClass} ring-2 ring-indigo-400/60 shadow-lg scale-[1.01]`
                        : 'bg-slate-900/80 border-slate-800 hover:border-slate-700 hover:bg-slate-800/60 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg shrink-0 group-hover:scale-110 transition-transform">
                        {p.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {p.label}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {p.shortLabel}
                        </div>
                      </div>
                    </div>
                    {isCurrent && (
                      <span className="shrink-0 w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center text-[11px]">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 2: User Custom Subscription Types */}
          <div className="pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-indigo-400" />
                <span>我的自定义订阅种类：</span>
                {customSubscriptions.length > 0 && (
                  <span className="text-[11px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 font-mono">
                    {customSubscriptions.length}
                  </span>
                )}
              </span>

              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium text-indigo-300 hover:text-indigo-200 bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 transition"
              >
                {showAddForm ? <ChevronUp className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                <span>{showAddForm ? '收起表单' : '自定义添加种类'}</span>
              </button>
            </div>

            {/* Custom Subscription Cards */}
            {customSubscriptions.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 mb-2">
                {customSubscriptions.map((c) => {
                  const isCurrent =
                    (account.subscriptionPlan || '').toLowerCase() === c.key.toLowerCase() ||
                    (account.subscriptionPlan || '') === c.label;
                  const isSelected =
                    (selectedPlan || '').toLowerCase() === c.key.toLowerCase() ||
                    (selectedPlan || '') === c.label;
                  const colorStyle =
                    (c.color && SUBSCRIPTION_COLOR_PALETTE[c.color]) ||
                    SUBSCRIPTION_COLOR_PALETTE.purple;

                  return (
                    <div
                      key={c.key}
                      onClick={() => {
                        setSelectedPlan(c.key);
                        setCustomText('');
                        handleApply(c.key);
                      }}
                      className={`group relative p-2.5 rounded-xl border text-left transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                        isSelected || isCurrent
                          ? `${c.badgeClass || colorStyle.badgeClass} ring-2 ring-indigo-400/60 shadow-lg scale-[1.01]`
                          : 'bg-slate-900/80 border-slate-800 hover:border-slate-700 hover:bg-slate-800/60 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-lg shrink-0 group-hover:scale-110 transition-transform">
                          {c.icon || '⭐'}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {c.label}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {c.shortLabel || c.key}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isCurrent && (
                          <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center text-[11px]">
                            ✓
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomType(c.key, c.label);
                          }}
                          title="删除该自定义种类"
                          className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-rose-400 hover:bg-rose-950/30 rounded transition"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              !showAddForm && (
                <div className="py-2.5 px-3 rounded-xl bg-slate-950/40 border border-dashed border-slate-800 text-center text-xs text-slate-500">
                  暂无自建订阅种类，点击上方「自定义添加种类」即可新增
                </div>
              )
            )}

            {/* Expandable Add Custom Type Form */}
            {showAddForm && (
              <div className="p-3.5 rounded-xl bg-indigo-950/20 border border-indigo-500/35 space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    <span>添加全新订阅种类（全局持久化保存，筛选器即刻可选）</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      订阅种类名称 <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={newTypeName}
                      onChange={(e) => {
                        setNewTypeName(e.target.value);
                        if (!newTypeShort) setNewTypeShort(e.target.value.slice(0, 8));
                      }}
                      placeholder="如：Pixel 8 Pro 独享、Cursor Pro"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      列表缩写标签 (2-8字)
                    </label>
                    <input
                      type="text"
                      value={newTypeShort}
                      onChange={(e) => setNewTypeShort(e.target.value)}
                      placeholder="如：Pixel 8P、Cursor"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                    />
                  </div>
                </div>

                {/* Emoji & Color Pickers */}
                <div className="space-y-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">选择图标：</label>
                    <div className="flex flex-wrap gap-1.5">
                      {COMMON_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setNewTypeIcon(emoji)}
                          className={`w-7 h-7 rounded-lg text-sm flex items-center justify-center transition ${
                            newTypeIcon === emoji
                              ? 'bg-indigo-600/40 border border-indigo-400 scale-110 shadow-sm'
                              : 'bg-slate-900 border border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">选择主题色：</label>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_KEYS.map((ck) => {
                        const style = SUBSCRIPTION_COLOR_PALETTE[ck];
                        return (
                          <button
                            key={ck}
                            type="button"
                            onClick={() => setNewTypeColor(ck)}
                            className={`px-2 py-0.5 rounded-md text-[11px] border transition flex items-center gap-1 ${
                              newTypeColor === ck
                                ? `${style.pill} ring-1 ring-white/30 font-semibold scale-105`
                                : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span className={`w-2 h-2 rounded-full ${style.dotClass}`} />
                            <span>{style.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Action Buttons for Add Form */}
                <div className="flex items-center justify-end gap-2 pt-1 border-t border-indigo-500/20">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={savingNewType || !newTypeName.trim()}
                    onClick={() => handleCreateCustomType(false)}
                    className="px-3 py-1 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition"
                  >
                    仅添加到种类列表
                  </button>
                  <button
                    type="button"
                    disabled={savingNewType || !newTypeName.trim()}
                    onClick={() => handleCreateCustomType(true)}
                    className="px-3.5 py-1 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm transition"
                  >
                    ✨ 创建并应用到此账号
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Section 3: One-off Custom Input */}
          <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-indigo-400" />
                <span>单号临时备注输入：</span>
              </label>
              {customText && (
                <button
                  type="button"
                  onClick={() => setCustomText('')}
                  className="text-[11px] text-slate-500 hover:text-slate-300"
                >
                  清空输入
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={customText}
                onChange={(e) => {
                  setCustomText(e.target.value);
                  setSelectedPlan(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customText.trim()) {
                    handleApply(customText.trim());
                  }
                }}
                placeholder="例如：临时赠品订阅、特殊渠道定制批..."
                className="flex-1 rounded-lg bg-slate-900 border border-slate-700/80 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono transition"
              />
              {customText.trim() && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleApply(customText.trim())}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs transition shrink-0"
                >
                  保存
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-800/80 bg-slate-950/40">
          <button
            type="button"
            disabled={saving || !account.subscriptionPlan}
            onClick={() => handleApply('')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              account.subscriptionPlan
                ? 'text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 border border-rose-900/40'
                : 'text-slate-600 cursor-not-allowed border border-transparent'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>清空为无订阅</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 transition"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleApply(selectedPlan || customText)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-medium text-xs shadow-lg shadow-indigo-600/30 transition"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? '保存中...' : '确定应用'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
