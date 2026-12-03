import React from 'react';
import {
  X,
  RotateCcw,
  Check,
  Sparkles,
  ShieldAlert,
  Clock,
  ArrowUpDown,
  Tag,
  Package,
  Layers,
} from 'lucide-react';
import {
  InventoryBucket,
  InventoryFilter,
  GroupFilter,
  SecurityFilter,
  HealthFilter,
  GoogleCapFilter,
  ChatGptCapFilter,
  TimeFilter,
  SubscriptionFilter,
  SortOption,
  PlatformFilter,
  AccountGroupDto,
  GROUP_COLOR_STYLES,
} from '../types';
import { SORT_CATEGORIES } from '../services/accountSort';
import {
  buildSubscriptionFilterOptions,
  CHATGPT_CAP_FILTER_OPTIONS,
  CustomSubscriptionSummaryOption,
  GOOGLE_CAP_FILTER_OPTIONS,
  HEALTH_FILTER_OPTIONS,
  SECURITY_FILTER_OPTIONS,
  SubscriptionCountsSummary,
  toggleFilterValue,
} from '../services/accountFilters';
import { MultiFilterChipGroup } from './MultiFilterChipGroup';

interface MobileFilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  platformFilter: PlatformFilter;
  onPlatformChange: (p: PlatformFilter) => void;
  platformCounts: { all: number; google: number; chatgpt: number; claude: number; other: number };
  inventoryFilter: InventoryFilter;
  onInventoryFilterChange: (f: InventoryFilter) => void;
  inventoryStats: {
    total: number;
    inStock: number;
    warming: number;
    selfUse: number;
    sold: number;
    offShelf: number;
    totalProfit: number;
  };
  activeGroup: GroupFilter;
  onActiveGroupChange: (g: GroupFilter) => void;
  groups: AccountGroupDto[];
  groupCounts: Record<string, number>;
  subscriptionFilter: SubscriptionFilter;
  onSubscriptionFilterChange: (s: SubscriptionFilter) => void;
  subscriptionCounts?: SubscriptionCountsSummary;
  customSubscriptionOptions?: CustomSubscriptionSummaryOption[];
  timeFilter: TimeFilter;
  onTimeFilterChange: (t: TimeFilter) => void;
  securityFilter: SecurityFilter;
  onSecurityFilterChange: (s: SecurityFilter) => void;
  healthFilter: HealthFilter;
  onHealthFilterChange: (h: HealthFilter) => void;
  googleCapFilter: GoogleCapFilter;
  onGoogleCapFilterChange: (g: GoogleCapFilter) => void;
  chatGptCapFilter: ChatGptCapFilter;
  onChatGptCapFilterChange: (c: ChatGptCapFilter) => void;
  sortBy: SortOption;
  onSortChange: (s: SortOption) => void;
  totalFilteredCount: number;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

export const MobileFilterDrawer: React.FC<MobileFilterDrawerProps> = ({
  isOpen,
  onClose,
  platformFilter,
  onPlatformChange,
  platformCounts,
  inventoryFilter,
  onInventoryFilterChange,
  inventoryStats,
  activeGroup,
  onActiveGroupChange,
  groups,
  groupCounts,
  subscriptionFilter,
  onSubscriptionFilterChange,
  subscriptionCounts,
  customSubscriptionOptions,
  timeFilter,
  onTimeFilterChange,
  securityFilter,
  onSecurityFilterChange,
  healthFilter,
  onHealthFilterChange,
  googleCapFilter,
  onGoogleCapFilterChange,
  chatGptCapFilter,
  onChatGptCapFilterChange,
  sortBy,
  onSortChange,
  totalFilteredCount,
  hasActiveFilters,
  onResetFilters,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-xs md:hidden animate-in fade-in duration-200">
      {/* Backdrop tap to close */}
      <div className="flex-1" onClick={onClose} />

      {/* Drawer content */}
      <div className="bg-slate-900 border-t border-slate-700/80 rounded-t-2xl max-h-[85vh] flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-250">
        {/* Handle */}
        <div className="flex items-center justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 bg-slate-700 rounded-full" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-100 text-sm">筛选与排序</span>
            {hasActiveFilters && (
              <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 text-xs text-amber-300 hover:text-amber-200 px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/25"
              >
                <RotateCcw className="w-3 h-3" />
                <span>重置</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable filter list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 text-xs">
          {/* 1. 业务库存状态 (支持多选) */}
          <div>
            <div className="text-[11px] font-semibold text-slate-400 mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-indigo-400" />
                <span>库存业务分类</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                  支持多选
                </span>
              </span>
              {inventoryFilter.length > 0 && (
                <button
                  type="button"
                  onClick={() => onInventoryFilterChange([])}
                  className="text-[10.5px] text-slate-400 hover:text-slate-200"
                >
                  清空 ({inventoryFilter.length})
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'all', label: '全部库存', count: inventoryStats.total },
                { id: 'in_stock', label: '待售库存', count: inventoryStats.inStock },
                { id: 'warming', label: '风控养号', count: inventoryStats.warming },
                { id: 'self_use', label: '自用留存', count: inventoryStats.selfUse },
                { id: 'sold', label: '已售出', count: inventoryStats.sold },
                { id: 'off_shelf', label: '异常/下架', count: inventoryStats.offShelf },
              ].map((item) => {
                const isAll = item.id === 'all';
                const active = isAll
                  ? inventoryFilter.length === 0
                  : inventoryFilter.includes(item.id as InventoryBucket);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onInventoryFilterChange(
                        isAll ? [] : toggleFilterValue(inventoryFilter, item.id as InventoryBucket)
                      )
                    }
                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl border text-xs transition ${
                      active
                        ? 'bg-indigo-600/25 text-indigo-100 border-indigo-500 font-semibold ring-1 ring-indigo-500/30'
                        : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 truncate">
                      {!isAll && active && <Check className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="font-mono text-[11px] opacity-75">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 账号分组 (支持多选) */}
          <div>
            <div className="text-[11px] font-semibold text-slate-400 mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-violet-400" />
                <span>账号分组</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-violet-500/20 text-violet-200 border border-violet-500/30">
                  支持多选
                </span>
              </span>
              {activeGroup.length > 0 && (
                <button
                  type="button"
                  onClick={() => onActiveGroupChange([])}
                  className="text-[10.5px] text-slate-400 hover:text-slate-200"
                >
                  清空 ({activeGroup.length})
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onActiveGroupChange([])}
                className={`px-3 py-1.5 rounded-xl border text-xs transition ${
                  activeGroup.length === 0
                    ? 'bg-slate-700 text-white border-slate-500 font-semibold'
                    : 'bg-slate-950/70 text-slate-400 border-slate-800'
                }`}
              >
                全部组 ({inventoryStats.total})
              </button>
              {(() => {
                const ungroupedActive =
                  activeGroup.includes('_ungrouped') || activeGroup.includes('__ungrouped__');
                return (
                  <button
                    type="button"
                    onClick={() =>
                      onActiveGroupChange(
                        ungroupedActive
                          ? activeGroup.filter((g) => g !== '_ungrouped' && g !== '__ungrouped__')
                          : [...activeGroup, '_ungrouped']
                      )
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs transition ${
                      ungroupedActive
                        ? 'bg-amber-500/25 text-amber-200 border-amber-500 font-semibold'
                        : 'bg-slate-950/70 text-slate-400 border-slate-800'
                    }`}
                  >
                    {ungroupedActive && <Check className="w-3 h-3 shrink-0" />}
                    <span>
                      未分组 ({groupCounts['_ungrouped'] ?? groupCounts['__ungrouped__'] ?? 0})
                    </span>
                  </button>
                );
              })()}
              {groups.map((g) => {
                const active = activeGroup.includes(g.name);
                const cnt = groupCounts[g.name] || 0;
                const st = GROUP_COLOR_STYLES[g.color || 'indigo'] || GROUP_COLOR_STYLES.indigo;
                return (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => onActiveGroupChange(toggleFilterValue(activeGroup, g.name))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs transition ${
                      active
                        ? `${st.active} font-semibold`
                        : 'bg-slate-950/70 text-slate-300 border-slate-800'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                    <span>{g.name}</span>
                    <span className="font-mono text-[11px] opacity-75">{cnt}</span>
                    {active && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. 平台分类 */}
          <div>
            <div className="text-[11px] font-semibold text-slate-400 mb-2 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              <span>账号平台</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'all', label: '全部平台', count: platformCounts.all },
                { id: 'google', label: 'Google', count: platformCounts.google },
                { id: 'chatgpt', label: 'ChatGPT', count: platformCounts.chatgpt },
                { id: 'claude', label: 'Claude', count: platformCounts.claude },
              ].map((p) => {
                const active = platformFilter === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onPlatformChange(p.id as PlatformFilter)}
                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl border text-xs transition ${
                      active
                        ? 'bg-indigo-600/25 text-indigo-100 border-indigo-500 font-semibold'
                        : 'bg-slate-950/70 text-slate-300 border-slate-800'
                    }`}
                  >
                    <span>{p.label}</span>
                    <span className="font-mono text-[11px] opacity-75">{p.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. 入库与养号成熟度 */}
          <div>
            <div className="text-[11px] font-semibold text-slate-400 mb-2 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>养号成熟度 (常规7天 / 扫码养号1月)</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'all', label: '全部' },
                { id: 'under_7d', label: '⏳ 未满期 (养号)' },
                { id: 'over_7d', label: '✓ 已满期 (可出)' },
              ].map((t) => {
                const active = timeFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onTimeFilterChange(t.id as TimeFilter)}
                    className={`px-2.5 py-2 rounded-xl border text-xs text-center transition ${
                      active
                        ? 'bg-amber-500/20 text-amber-200 border-amber-500/60 font-semibold'
                        : 'bg-slate-950/70 text-slate-300 border-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. 排序方式 (按维度分组) */}
          <div>
            <div className="text-[11px] font-semibold text-slate-400 mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-emerald-400" />
                <span>排序方式（多维度全支持）</span>
              </span>
              {sortBy !== 'newest' && (
                <button
                  type="button"
                  onClick={() => onSortChange('newest')}
                  className="text-[11px] text-amber-300 hover:text-amber-200 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25"
                >
                  恢复默认
                </button>
              )}
            </div>
            <div className="space-y-2.5">
              {SORT_CATEGORIES.map((cat) => (
                <div key={cat.id} className="space-y-1">
                  <div className="text-[10.5px] font-medium text-slate-500 flex items-center gap-1">
                    <span>{cat.icon}</span>
                    <span>{cat.title}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {cat.options.map((s) => {
                      const active = sortBy === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onSortChange(s.id)}
                          className={`px-2.5 py-1.5 rounded-xl border text-[11.5px] text-left transition flex items-center justify-between gap-1 ${
                            active
                              ? 'bg-emerald-600/20 text-emerald-100 border-emerald-500/60 font-semibold'
                              : 'bg-slate-950/70 text-slate-300 border-slate-800'
                          }`}
                        >
                          <span className="truncate">{s.label}</span>
                          {active && <Check className="w-3 h-3 text-emerald-300 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 6. 订阅计划 (支持多选) */}
          <div>
            <div className="text-[11px] font-semibold text-slate-400 mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
              <span>订阅计划（支持多选）</span>
            </div>
            <MultiFilterChipGroup
              title="选择订阅计划"
              selected={subscriptionFilter}
              options={buildSubscriptionFilterOptions(subscriptionCounts, customSubscriptionOptions)}
              onToggle={(id) =>
                onSubscriptionFilterChange(toggleFilterValue(subscriptionFilter, id))
              }
              onClear={() => onSubscriptionFilterChange([])}
              activeClassName="bg-yellow-500/20 text-yellow-100 border-yellow-500/60 font-semibold"
              columnsClassName="grid grid-cols-2 gap-1.5"
            />
          </div>

          {/* 7. 安全、健康与资产状态 (全部支持多选) */}
          <div className="space-y-3">
            <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              <span>安全、健康与平台资产（支持多选）</span>
            </div>

            <MultiFilterChipGroup
              title="安全密保状态"
              selected={securityFilter}
              options={SECURITY_FILTER_OPTIONS.map((o) => ({ id: o.id, label: o.shortLabel || o.label }))}
              onToggle={(id) => onSecurityFilterChange(toggleFilterValue(securityFilter, id))}
              onClear={() => onSecurityFilterChange([])}
              activeClassName="bg-emerald-500/20 text-emerald-100 border-emerald-500/55 font-semibold"
              columnsClassName="grid grid-cols-3 gap-1.5"
            />

            <MultiFilterChipGroup
              title="健康状态"
              selected={healthFilter}
              options={HEALTH_FILTER_OPTIONS.map((o) => ({ id: o.id, label: o.shortLabel || o.label }))}
              onToggle={(id) => onHealthFilterChange(toggleFilterValue(healthFilter, id))}
              onClear={() => onHealthFilterChange([])}
              activeClassName="bg-rose-500/20 text-rose-100 border-rose-500/55 font-semibold"
              columnsClassName="grid grid-cols-3 gap-1.5"
            />

            <MultiFilterChipGroup
              title="Google 资产 (RT / GCP / 验证)"
              selected={googleCapFilter}
              options={GOOGLE_CAP_FILTER_OPTIONS.map((o) => ({ id: o.id, label: o.shortLabel || o.label }))}
              onToggle={(id) => onGoogleCapFilterChange(toggleFilterValue(googleCapFilter, id))}
              onClear={() => onGoogleCapFilterChange([])}
              activeClassName="bg-indigo-500/20 text-indigo-100 border-indigo-500/60 font-semibold"
              columnsClassName="grid grid-cols-2 gap-1.5"
            />

            <MultiFilterChipGroup
              title="ChatGPT / Claude 资产"
              selected={chatGptCapFilter}
              options={CHATGPT_CAP_FILTER_OPTIONS.map((o) => ({ id: o.id, label: o.shortLabel || o.label }))}
              onToggle={(id) => onChatGptCapFilterChange(toggleFilterValue(chatGptCapFilter, id))}
              onClear={() => onChatGptCapFilterChange([])}
              activeClassName="bg-cyan-500/20 text-cyan-100 border-cyan-500/55 font-semibold"
              columnsClassName="grid grid-cols-2 gap-1.5"
            />
          </div>
        </div>

        {/* Fixed Footer with Done Button */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/80 flex items-center gap-2.5">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="flex-1 py-2.5 rounded-xl text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition text-center"
            >
              重置全部
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 transition text-center"
          >
            确定 · 查看 {totalFilteredCount} 个账号
          </button>
        </div>
      </div>
    </div>
  );
};
