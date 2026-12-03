import React, { useMemo, useRef, useState } from 'react';
import { Check, Edit3, Sparkles, User, X } from 'lucide-react';
import {
  BUYER_PLATFORM_PRESETS,
  formatBuyerInfo,
  getBuyerBadgeMeta,
  parseBuyerInfo,
} from '../types/helpers';

export interface BuyerSelectFieldProps {
  value: string;
  onChange: (nextValue: string) => void;
  recentBuyers?: string[];
  label?: string;
  placeholder?: string;
  className?: string;
  compact?: boolean;
}

export const BuyerSelectField: React.FC<BuyerSelectFieldProps> = ({
  value,
  onChange,
  recentBuyers = [],
  label = '出号平台与买家信息',
  placeholder,
  className = '',
  compact = false,
}) => {
  const [isManualMode, setIsManualMode] = useState(false);
  const idInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => parseBuyerInfo(value), [value]);
  const badgeMeta = useMemo(() => getBuyerBadgeMeta(value), [value]);

  const activePreset = useMemo(
    () => BUYER_PLATFORM_PRESETS.find((p) => p.id === parsed.platformId) || null,
    [parsed.platformId]
  );

  const handleSelectPlatform = (presetId: string, presetName: string) => {
    if (parsed.platformId === presetId) {
      // Toggle off platform: keep existing buyer ID only
      onChange(parsed.buyerId);
    } else {
      // Set platform and keep existing buyer ID
      onChange(formatBuyerInfo(presetName, parsed.buyerId));
      // Focus the ID input box for convenient immediate typing
      setTimeout(() => {
        idInputRef.current?.focus();
      }, 50);
    }
  };

  const handleBuyerIdChange = (newId: string) => {
    onChange(formatBuyerInfo(parsed.platformName, newId));
  };

  const handleClear = () => {
    onChange('');
    idInputRef.current?.focus();
  };

  const currentPlaceholder =
    placeholder ||
    activePreset?.placeholder ||
    '输入买家 ID / 联系方式 / 订单号 (或先点选上方平台)...';

  // Filter out the current value from recent buyers to avoid redundant chips
  const filteredRecentBuyers = useMemo(() => {
    const trimmedVal = (value || '').trim();
    return recentBuyers.filter((b) => b && b.trim() && b.trim() !== trimmedVal).slice(0, 6);
  }, [recentBuyers, value]);

  return (
    <div className={`space-y-2 ${className}`}>
      {/* Top Label & Mode Switcher */}
      <div className="flex items-center justify-between flex-wrap gap-1 text-xs">
        <div className="flex items-center gap-1.5 font-medium text-slate-300">
          <span>{label}</span>
          {value.trim() && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono text-[11px] border ${badgeMeta.badgeCls}`}
              title={`当前保存预览: ${value.trim()}`}
            >
              <span>{badgeMeta.icon}</span>
              <span className="truncate max-w-44">{value.trim()}</span>
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsManualMode((prev) => !prev)}
          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-indigo-300 transition cursor-pointer"
        >
          <Edit3 className="w-3 h-3" />
          <span>{isManualMode ? '切换快捷选项' : '直接输入文本'}</span>
        </button>
      </div>

      {/* Manual Freeform Input Mode */}
      {isManualMode ? (
        <div className="relative flex items-center">
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="自定义买家联系信息（如：线下转让 / 闲鱼: 买家名 / QQ: 123456）"
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 pr-8"
          />
          {value && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-2 text-slate-400 hover:text-slate-200 p-0.5"
              title="清空"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        /* Structured Mode: Quick Platform Selector + Buyer ID Input */
        <div className="space-y-2">
          {/* Platform Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {BUYER_PLATFORM_PRESETS.map((p) => {
              const isSelected = parsed.platformId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPlatform(p.id, p.name)}
                  className={`inline-flex items-center gap-1 rounded-lg transition select-none cursor-pointer border ${
                    compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
                  } ${isSelected ? p.activeCls : p.idleCls}`}
                  title={`快捷选择出号联系平台: ${p.name}`}
                >
                  <span className="shrink-0">{p.icon}</span>
                  <span>{p.name}</span>
                  {isSelected && <Check className="w-3 h-3 ml-0.5 shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Buyer ID Input Row with dynamic platform prefix */}
          <div className="relative flex items-center rounded-lg bg-slate-900 border border-slate-700 focus-within:border-indigo-500 transition overflow-hidden">
            {parsed.platformName ? (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold shrink-0 border-r border-slate-700/80 ${
                  activePreset ? activePreset.badgeCls : 'bg-slate-800 text-slate-200'
                }`}
              >
                <span>{badgeMeta.icon}</span>
                <span>{parsed.platformName}:</span>
              </span>
            ) : (
              <span className="pl-3 pr-1 text-slate-500 shrink-0">
                <User className="w-3.5 h-3.5" />
              </span>
            )}

            <input
              ref={idInputRef}
              type="text"
              value={parsed.buyerId}
              onChange={(e) => handleBuyerIdChange(e.target.value)}
              placeholder={currentPlaceholder}
              className="flex-1 bg-transparent px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />

            {value && (
              <button
                type="button"
                onClick={handleClear}
                className="pr-2.5 pl-1.5 text-slate-500 hover:text-slate-300 transition"
                title="清空平台与买家 ID"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Recent / Frequent Buyers Quick Suggestion Chips */}
      {filteredRecentBuyers.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5 text-[11px]">
          <span className="text-slate-500 inline-flex items-center gap-0.5 shrink-0">
            <Sparkles className="w-3 h-3 text-amber-400/80" />
            <span>常用/最近买家:</span>
          </span>
          {filteredRecentBuyers.map((b) => {
            const meta = getBuyerBadgeMeta(b);
            return (
              <button
                key={b}
                type="button"
                onClick={() => onChange(b)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-slate-100 border border-slate-800 hover:border-slate-700 font-mono text-[11px] transition cursor-pointer"
                title={`一键填入买家: ${b}`}
              >
                <span>{meta.icon}</span>
                <span className="truncate max-w-36">{b}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
