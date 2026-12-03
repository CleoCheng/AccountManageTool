import React, { useState, useRef, useEffect } from 'react';
import {
  FolderPlus,
  Trash2,
  LayoutGrid,
  Table,
  Filter,
  RotateCcw,
  Edit3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowUpDown,
  Sparkles,
  Plus,
  X,
  Check,
  Package,
  Sprout,
  BadgeDollarSign,
  Ban,
  CheckCircle2,
  Rows3,
} from 'lucide-react';
import { SORT_CATEGORIES, SORT_OPTION_MAP } from '../services/accountSort';
import { TableDensity } from '../hooks/useDesktopView';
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
  ViewMode,
  PlatformFilter,
  AccountGroupDto,
  GROUP_COLOR_STYLES,
} from '../types';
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

interface UnifiedFilterBarProps {
  // Inventory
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

  // Subscription
  subscriptionFilter: SubscriptionFilter;
  onSubscriptionFilterChange: (s: SubscriptionFilter) => void;
  subscriptionCounts?: SubscriptionCountsSummary;
  customSubscriptionOptions?: CustomSubscriptionSummaryOption[];
  onOpenSubscriptionManager?: () => void;

  // Groups
  activeGroup: GroupFilter;
  onActiveGroupChange: (g: GroupFilter) => void;
  groups: AccountGroupDto[];
  groupCounts: Record<string, number>;
  onOpenGroupManager: (initNew?: boolean) => void;
  onCleanEmptyGroups: () => void;
  hasEmptyGroups: boolean;

  // View mode & density
  viewMode: ViewMode;
  onViewModeChange: (m: ViewMode) => void;
  tableDensity?: TableDensity;
  onToggleDensity?: () => void;

  // Multi-Dimensional Sort
  sortBy: SortOption;
  onSortChange: (s: SortOption) => void;

  // Orthogonal Sub-filters
  securityFilter: SecurityFilter;
  onSecurityFilterChange: (s: SecurityFilter) => void;
  healthFilter: HealthFilter;
  onHealthFilterChange: (h: HealthFilter) => void;
  googleCapFilter: GoogleCapFilter;
  onGoogleCapFilterChange: (g: GoogleCapFilter) => void;
  chatGptCapFilter: ChatGptCapFilter;
  onChatGptCapFilterChange: (c: ChatGptCapFilter) => void;
  timeFilter: TimeFilter;
  onTimeFilterChange: (t: TimeFilter) => void;

  // Stats for badge counts
  attributeStats: {
    unmodifiedSec: number;
    partialSec: number;
    securedSec: number;
    normalHealth: number;
    issueAccounts: number;
    banned: number;
    stolen: number;
    gameIssues: number;
    risk: number;
    under7dCount: number;
    over7dCount: number;
  };
  platformFilter: PlatformFilter;
  platformCounts: { all: number; google: number; chatgpt: number; claude: number; other: number };

  // Batch edit entry
  onOpenBatchEdit: () => void;
  selectedCount: number;

  // Reset
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

export const UnifiedFilterBar: React.FC<UnifiedFilterBarProps> = ({
  inventoryFilter,
  onInventoryFilterChange,
  inventoryStats,
  activeGroup,
  onActiveGroupChange,
  groups,
  groupCounts,
  onOpenGroupManager,
  onCleanEmptyGroups,
  hasEmptyGroups,
  viewMode,
  onViewModeChange,
  tableDensity = 'comfortable',
  onToggleDensity,
  sortBy,
  onSortChange,
  securityFilter,
  onSecurityFilterChange,
  healthFilter,
  onHealthFilterChange,
  googleCapFilter,
  onGoogleCapFilterChange,
  chatGptCapFilter,
  onChatGptCapFilterChange,
  timeFilter,
  onTimeFilterChange,
  subscriptionFilter,
  onSubscriptionFilterChange,
  subscriptionCounts,
  customSubscriptionOptions,
  onOpenSubscriptionManager,
  attributeStats,
  onOpenBatchEdit,
  selectedCount,
  hasActiveFilters,
  onResetFilters,
}) => {
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [sortPopoverOpen, setSortPopoverOpen] = useState(false);
  const [subPopoverOpen, setSubPopoverOpen] = useState(false);
  const [sortAlignRight, setSortAlignRight] = useState(false);
  const [canScrollGroupsLeft, setCanScrollGroupsLeft] = useState(false);
  const [canScrollGroupsRight, setCanScrollGroupsRight] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const sortPopoverRef = useRef<HTMLDivElement>(null);
  const subPopoverRef = useRef<HTMLDivElement>(null);
  const groupsScrollRef = useRef<HTMLDivElement>(null);

  const currentSortMeta = SORT_OPTION_MAP[sortBy] || SORT_OPTION_MAP.newest;
  const reverseSortMeta = currentSortMeta.reverseId
    ? SORT_OPTION_MAP[currentSortMeta.reverseId]
    : undefined;

  // Close popovers on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (filterPopoverOpen && popoverRef.current && !popoverRef.current.contains(target)) {
        setFilterPopoverOpen(false);
      }
      if (sortPopoverOpen && sortPopoverRef.current && !sortPopoverRef.current.contains(target)) {
        setSortPopoverOpen(false);
      }
      if (subPopoverOpen && subPopoverRef.current && !subPopoverRef.current.contains(target)) {
        setSubPopoverOpen(false);
      }
    };
    if (filterPopoverOpen || sortPopoverOpen || subPopoverOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [filterPopoverOpen, sortPopoverOpen, subPopoverOpen]);

  const toggleSortPopover = () => {
    setSortPopoverOpen((prev) => {
      const next = !prev;
      if (next && sortPopoverRef.current) {
        const rect = sortPopoverRef.current.getBoundingClientRect();
        const spaceRight = window.innerWidth - rect.left;
        const spaceLeft = rect.right;
        setSortAlignRight(spaceRight < 530 && spaceLeft > spaceRight);
      }
      return next;
    });
  };

  // Count active orthogonal sub-filter selections
  const activeFilterCount =
    securityFilter.length +
    healthFilter.length +
    googleCapFilter.length +
    chatGptCapFilter.length +
    (timeFilter !== 'all' ? 1 : 0) +
    subscriptionFilter.length;

  const isUngroupedActive =
    activeGroup.includes('_ungrouped') || activeGroup.includes('__ungrouped__');
  const toggleUngrouped = () => {
    onActiveGroupChange(
      isUngroupedActive
        ? activeGroup.filter((g) => g !== '_ungrouped' && g !== '__ungrouped__')
        : [...activeGroup, '_ungrouped']
    );
  };

  const subscriptionOptions = buildSubscriptionFilterOptions(
    subscriptionCounts,
    customSubscriptionOptions
  );
  const activeSubLabel =
    subscriptionFilter.length === 0
      ? '⭐ 订阅: 全部'
      : subscriptionFilter.length === 1
      ? subscriptionOptions.find((o) => o.id === subscriptionFilter[0])?.label ||
        `⭐ ${subscriptionFilter[0]}`
      : `⭐ 订阅: 多选 (${subscriptionFilter.length})`;

  const securityOptionsWithCounts = SECURITY_FILTER_OPTIONS.map((opt) => ({
    ...opt,
    count:
      opt.id === 'unmodified'
        ? attributeStats.unmodifiedSec
        : opt.id === 'partial'
        ? attributeStats.partialSec
        : attributeStats.securedSec,
  }));

  const healthOptionsWithCounts = HEALTH_FILTER_OPTIONS.map((opt) => ({
    ...opt,
    count:
      opt.id === 'normal'
        ? attributeStats.normalHealth
        : opt.id === 'any_issue'
        ? attributeStats.issueAccounts
        : opt.id === 'banned'
        ? attributeStats.banned
        : opt.id === 'stolen'
        ? attributeStats.stolen
        : opt.id === 'risk'
        ? attributeStats.risk
        : attributeStats.gameIssues,
  }));

  // Mouse wheel horizontal scroll handler & overflow arrows for groups bar
  const handleWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY !== 0) {
      e.currentTarget.scrollLeft += e.deltaY;
    }
  };

  useEffect(() => {
    const el = groupsScrollRef.current;
    if (!el) return;

    const updateScrollHints = () => {
      const { scrollLeft, scrollWidth, clientWidth } = el;
      setCanScrollGroupsLeft(scrollLeft > 4);
      setCanScrollGroupsRight(scrollWidth - clientWidth - scrollLeft > 4);
    };

    updateScrollHints();
    el.addEventListener('scroll', updateScrollHints, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollHints) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateScrollHints);
    return () => {
      el.removeEventListener('scroll', updateScrollHints);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollHints);
    };
  }, [groups.length, activeGroup.length, hasEmptyGroups, inventoryFilter.length]);

  const scrollGroupsBy = (delta: number) => {
    groupsScrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const inventoryBuckets = [
    {
      id: 'all',
      label: '全部库存',
      shortLabel: '全部',
      icon: null,
      count: inventoryStats.total,
      activeCls: 'bg-white/[0.1] text-white border-white/[0.15] font-semibold shadow-xs',
      cntCls: 'text-slate-400',
    },
    {
      id: 'in_stock',
      label: '待售库存',
      shortLabel: '待售',
      icon: <Package className="w-3 h-3 text-sky-400 shrink-0" />,
      count: inventoryStats.inStock,
      activeCls: 'bg-sky-500/18 text-sky-200 border-sky-500/35 font-semibold',
      cntCls: 'text-sky-300',
      tip: '已过风控养号期（满7天/扫码满30天），稳定成熟可随时发货出号',
    },
    {
      id: 'warming',
      label: '风控养号',
      shortLabel: '养号',
      icon: <Clock className="w-3 h-3 text-amber-400 shrink-0" />,
      count: inventoryStats.warming,
      activeCls: 'bg-amber-500/18 text-amber-200 border-amber-500/35 font-semibold',
      cntCls: 'text-amber-300',
      tip: '新导入或风控观察期内账号（常规7天/扫码30天），满期后将自动移入「待售库存」',
    },
    {
      id: 'self_use',
      label: '自用留存',
      shortLabel: '自用',
      icon: <Sprout className="w-3 h-3 text-violet-400 shrink-0" />,
      count: inventoryStats.selfUse,
      activeCls: 'bg-violet-500/18 text-violet-200 border-violet-500/35 font-semibold',
      cntCls: 'text-violet-300',
      tip: '标记为个人或团队自用留存的账号（不出售）',
    },
    {
      id: 'sold',
      label: '已售出',
      shortLabel: '已售',
      icon: <BadgeDollarSign className="w-3 h-3 text-emerald-400 shrink-0" />,
      count: inventoryStats.sold,
      activeCls: 'bg-emerald-500/18 text-emerald-200 border-emerald-500/35 font-semibold',
      cntCls: 'text-emerald-300',
      tip:
        inventoryStats.totalProfit !== 0
          ? `已登记售出 ${inventoryStats.sold} 单 · 累计净利 ¥${inventoryStats.totalProfit}`
          : '查看历史售出与买家交付快照',
    },
    {
      id: 'off_shelf',
      label: '异常/下架',
      shortLabel: '异常',
      icon: <Ban className="w-3 h-3 text-rose-400 shrink-0" />,
      count: inventoryStats.offShelf,
      activeCls: 'bg-rose-500/18 text-rose-200 border-rose-500/35 font-semibold',
      cntCls: inventoryStats.offShelf > 0 ? 'text-rose-400 font-semibold' : 'text-slate-500',
      tip: '包含已封号、被盗找回、游戏异常及下架禁售的账号',
    },
  ];

  return (
    <section className="relative z-30 shrink-0 px-3 md:px-4 2xl:px-5 py-2 bg-[#0b101d] border-b border-white/[0.06]">
      {/* ===================== DESKTOP VIEW (md:flex) ===================== */}
      <div className="hidden md:flex flex-col gap-2">
        {/* Tier 1: Inventory Status Switcher (Left) + Custom Groups Bar (Right, flex-1) */}
        <div className="flex items-center gap-2 xl:gap-3 min-w-0">
          {/* Inventory Status Switcher (Supports Multi-Select) */}
          <div
            className="inline-flex items-center rounded-xl bg-white/[0.03] p-0.5 border border-white/[0.07] gap-0.5 shrink-0"
            title="支持点击多选多个库存类型，再点一次取消，点「全部库存」重置"
          >
            {inventoryBuckets.map((bucket) => {
              const isAll = bucket.id === 'all';
              const active = isAll
                ? inventoryFilter.length === 0
                : inventoryFilter.includes(bucket.id as InventoryBucket);
              return (
                <button
                  key={bucket.id}
                  type="button"
                  title={bucket.tip || (isAll ? '查看全部库存分类' : '支持多选：点击选中/取消该库存类型')}
                  onClick={() =>
                    onInventoryFilterChange(
                      isAll ? [] : toggleFilterValue(inventoryFilter, bucket.id as InventoryBucket)
                    )
                  }
                  className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 2xl:px-2.5 py-1 rounded-lg text-xs border transition whitespace-nowrap ${
                    active
                      ? bucket.activeCls
                      : 'text-slate-400 hover:text-slate-200 border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  {bucket.icon}
                  <span className="hidden xl:inline">{bucket.label}</span>
                  <span className="xl:hidden">{bucket.shortLabel}</span>
                  <span className={`font-mono text-[11px] tabular-nums ${bucket.cntCls}`}>
                    {bucket.count}
                  </span>
                  {!isAll && active && <Check className="w-3 h-3 shrink-0 opacity-90" />}
                </button>
              );
            })}
          </div>

          <span className="w-px h-5 bg-white/[0.07] shrink-0" />

          {/* Custom Group Pills (FLEX-1: gets ALL remaining space, pinned scroll arrows & +Group action!) */}
          <div className="flex-1 min-w-0 flex items-center gap-1">
            {canScrollGroupsLeft && (
              <button
                type="button"
                onClick={() => scrollGroupsBy(-180)}
                title="向左查看更多分组"
                className="p-1 rounded-lg text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] shrink-0 transition"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
            )}

            <div
              ref={groupsScrollRef}
              onWheel={handleWheelScroll}
              className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5"
            >
              <button
                type="button"
                onClick={() => onActiveGroupChange([])}
                className={`px-2.5 py-0.5 rounded-lg text-xs transition whitespace-nowrap border shrink-0 ${
                  activeGroup.length === 0
                    ? 'bg-slate-800 text-slate-100 border-slate-600 font-semibold'
                    : 'text-slate-400 hover:text-slate-200 border-transparent hover:bg-slate-900'
                }`}
              >
                全部组
              </button>

              <button
                type="button"
                onClick={toggleUngrouped}
                title="支持点击多选分组标签"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs transition whitespace-nowrap border shrink-0 ${
                  isUngroupedActive
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/40 font-semibold'
                    : 'text-slate-400 hover:text-slate-200 border-transparent hover:bg-slate-900'
                }`}
              >
                <span>未分组 ({groupCounts['_ungrouped'] ?? groupCounts['__ungrouped__'] ?? 0})</span>
                {isUngroupedActive && <Check className="w-3 h-3 shrink-0" />}
              </button>

              {groups.map((g) => {
                const active = activeGroup.includes(g.name);
                const st = GROUP_COLOR_STYLES[g.color || 'indigo'] || GROUP_COLOR_STYLES.indigo;
                const cnt = groupCounts[g.name] || 0;
                return (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => onActiveGroupChange(toggleFilterValue(activeGroup, g.name))}
                    title="支持多选：可同时筛选多个分组标签"
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-xs border transition whitespace-nowrap shrink-0 ${
                      active
                        ? `${st.active} font-semibold`
                        : 'text-slate-400 hover:text-slate-200 border-slate-800/80 bg-slate-950/50 hover:bg-slate-900'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                    <span>{g.name}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-75">{cnt}</span>
                    {active && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {canScrollGroupsRight && (
              <button
                type="button"
                onClick={() => scrollGroupsBy(180)}
                title="向右查看更多分组（也可用鼠标滚轮横向滚动）"
                className="p-1 rounded-lg text-indigo-300 hover:text-white bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-500/35 shrink-0 transition"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenGroupManager(true)}
              title="新建自定义分组"
              className="p-1 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-slate-800 border border-dashed border-slate-800 shrink-0 transition"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>

            {hasEmptyGroups && (
              <button
                type="button"
                onClick={onCleanEmptyGroups}
                title="一键清理 0 账号残留无用分组"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] text-slate-400 hover:text-amber-300 bg-slate-950/70 hover:bg-amber-500/10 border border-slate-800 hover:border-amber-500/30 shrink-0 transition"
              >
                <Trash2 className="w-2.5 h-2.5" />
                <span className="hidden xl:inline">清理空组</span>
              </button>
            )}
          </div>
        </div>

        {/* Tier 2: 7-Day Pills + Subscription + Sort (Left) + View Mode + Filter Popover + Batch Edit (Right) */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          {/* Left tools: 7-Day + Subscription + Sort */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Warming Maturity Dividing Point Quick Switcher (7d regular / 30d Scan-QR Warming) */}
            <div
              className="inline-flex items-center rounded-xl bg-white/[0.03] p-0.5 border border-white/[0.07] gap-0.5 shrink-0"
              title="养号成熟度快捷筛选：普通号按 7 天分界，【扫码养号】按 30 天（1个月）计算"
            >
              <button
                type="button"
                onClick={() =>
                  onTimeFilterChange(timeFilter === 'under_7d' ? 'all' : 'under_7d')
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] border transition whitespace-nowrap ${
                  timeFilter === 'under_7d'
                    ? 'bg-amber-500/18 text-amber-200 border-amber-500/35 font-semibold'
                    : 'text-slate-400 hover:text-amber-200 border-transparent hover:bg-white/[0.04]'
                }`}
              >
                <Clock className="w-3 h-3 text-amber-400/90" />
                <span>未满7天/1月</span>
                <span className="font-mono text-[10.5px] tabular-nums text-amber-400/90">
                  {attributeStats.under7dCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onTimeFilterChange(timeFilter === 'over_7d' ? 'all' : 'over_7d')
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] border transition whitespace-nowrap ${
                  timeFilter === 'over_7d'
                    ? 'bg-emerald-500/18 text-emerald-200 border-emerald-500/35 font-semibold'
                    : 'text-slate-400 hover:text-emerald-200 border-transparent hover:bg-white/[0.04]'
                }`}
              >
                <CheckCircle2 className="w-3 h-3 text-emerald-400/90" />
                <span>满7天/1月</span>
                <span className="font-mono text-[10.5px] tabular-nums text-emerald-400/90">
                  {attributeStats.over7dCount}
                </span>
              </button>
            </div>

            {/* Quick Subscription Plan Multi-Select Popover */}
            <div className="relative flex items-center gap-1 shrink-0" ref={subPopoverRef}>
              <button
                type="button"
                onClick={() => setSubPopoverOpen((v) => !v)}
                title="支持多选订阅计划：Pixel 6/12/24月、Jio 18月、学生免费12月、Ultra 等"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs transition whitespace-nowrap cursor-pointer ${
                  subscriptionFilter.length > 0
                    ? 'border-indigo-500/50 text-indigo-200 bg-indigo-500/15 font-semibold ring-1 ring-indigo-500/20'
                    : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:border-white/[0.14]'
                }`}
              >
                <span className="max-w-[140px] truncate">{activeSubLabel}</span>
                <ChevronDown
                  className={`w-3 h-3 text-slate-400 transition-transform ${
                    subPopoverOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {subscriptionFilter.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSubscriptionFilterChange([])}
                  title="清除当前订阅筛选"
                  className="p-1 rounded-xl text-indigo-300 hover:text-rose-400 hover:bg-rose-500/10 border border-indigo-500/40 bg-indigo-950/40 shrink-0 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {onOpenSubscriptionManager && (
                <button
                  type="button"
                  onClick={onOpenSubscriptionManager}
                  title="自定义添加或管理订阅种类（打开设置管理面板）"
                  className="p-1 rounded-xl text-slate-400 hover:text-amber-300 hover:bg-slate-800 border border-slate-800/90 bg-slate-950/90 shrink-0 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}

              {subPopoverOpen && (
                <div className="absolute left-0 top-full mt-2 w-[340px] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto rounded-2xl bg-[#101727]/95 backdrop-blur-xl border border-white/[0.1] shadow-2xl p-3 z-50 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
                      <span className="font-semibold text-slate-100">订阅计划筛选</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                        支持多选
                      </span>
                    </div>
                    {subscriptionFilter.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onSubscriptionFilterChange([])}
                        className="text-[11px] text-amber-300 hover:text-amber-200"
                      >
                        清空 ({subscriptionFilter.length})
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {subscriptionOptions.map((opt) => {
                      const active = subscriptionFilter.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onSubscriptionFilterChange(toggleFilterValue(subscriptionFilter, opt.id))
                          }
                          className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl border text-[11px] text-left transition ${
                            active
                              ? 'bg-yellow-500/20 text-yellow-100 border-yellow-500/60 font-semibold'
                              : 'bg-slate-950/75 text-slate-300 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1 truncate">
                            {active && <Check className="w-3 h-3 shrink-0 text-yellow-300" />}
                            <span className="truncate">{opt.label}</span>
                          </span>
                          {opt.count !== undefined && (
                            <span className="font-mono text-[10px] opacity-75 tabular-nums shrink-0">
                              {opt.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Multi-Dimensional Sort Popover Selector */}
            <div className="relative flex items-center gap-1 shrink-0" ref={sortPopoverRef}>
                <button
                  type="button"
                  onClick={toggleSortPopover}
                  title={`${currentSortMeta.description}（点击展开全部 30 种多维排序）`}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs transition whitespace-nowrap cursor-pointer ${
                    sortBy !== 'newest'
                      ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-100 font-semibold ring-1 ring-indigo-500/20'
                      : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:border-white/[0.14]'
                  }`}
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span>排序: {currentSortMeta.shortLabel}</span>
                  <ChevronDown
                    className={`w-3 h-3 text-slate-400 transition-transform ${
                      sortPopoverOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {reverseSortMeta && (
                  <button
                    type="button"
                    onClick={() => onSortChange(reverseSortMeta.id)}
                    title={`一键切换方向：${reverseSortMeta.label}`}
                    className="px-2 py-1 rounded-xl text-[11px] font-medium bg-white/[0.03] hover:bg-indigo-500/20 text-slate-300 hover:text-indigo-200 border border-white/[0.07] hover:border-indigo-500/40 transition shrink-0"
                  >
                    ⇄ 反转
                  </button>
                )}

                {sortPopoverOpen && (
                  <div
                    className={`absolute top-full mt-2 ${
                      sortAlignRight ? 'right-0' : 'left-0'
                    } w-[520px] max-w-[calc(100vw-24px)] max-h-[78vh] overflow-y-auto rounded-2xl bg-[#101727]/95 backdrop-blur-xl border border-white/[0.1] shadow-2xl p-3.5 z-50 space-y-2.5 text-xs`}
                  >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-1.5">
                      <ArrowUpDown className="w-3.5 h-3.5 text-indigo-400" />
                      <span className="font-semibold text-slate-100">全维度列表排序</span>
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                        表头字段也可直接点击排序
                      </span>
                    </div>
                    {sortBy !== 'newest' && (
                      <button
                        type="button"
                        onClick={() => {
                          onSortChange('newest');
                          setSortPopoverOpen(false);
                        }}
                        className="text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1 shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>恢复默认</span>
                      </button>
                    )}
                  </div>

                  {SORT_CATEGORIES.map((cat) => (
                    <div key={cat.id} className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                        <span>{cat.icon}</span>
                        <span>{cat.title}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {cat.options.map((opt) => {
                          const active = sortBy === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              title={opt.description}
                              onClick={() => {
                                onSortChange(opt.id);
                                setSortPopoverOpen(false);
                              }}
                              className={`flex items-center justify-between gap-1 px-2 py-1 rounded-xl border text-left transition ${
                                active
                                  ? 'bg-indigo-600/25 text-indigo-100 border-indigo-500/70 font-semibold ring-1 ring-indigo-500/30'
                                  : 'bg-slate-950/75 text-slate-300 border-slate-800 hover:border-slate-700 hover:bg-slate-800/80'
                              }`}
                            >
                              <span className="truncate text-[11px]">{opt.label}</span>
                              {active && <Check className="w-3 h-3 text-indigo-300 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right tools: View Mode + Table Density + Advanced Filters Popover + Batch Edit */}
          <div className="flex items-center gap-2 shrink-0">
            {/* View Mode Toggle & Row Density */}
            <div className="inline-flex items-center rounded-xl bg-white/[0.03] p-0.5 border border-white/[0.07]">
              <button
                type="button"
                onClick={() => onViewModeChange('table')}
                title="列表表格视图"
                className={`p-1.5 rounded-lg text-xs transition ${
                  viewMode === 'table'
                    ? 'bg-white/[0.1] text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Table className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('cards')}
                title="紧凑卡片视图"
                className={`p-1.5 rounded-lg text-xs transition ${
                  viewMode === 'cards'
                    ? 'bg-white/[0.1] text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              {viewMode === 'table' && onToggleDensity && (
                <>
                  <span className="w-px h-3.5 bg-white/[0.08] mx-0.5" />
                  <button
                    type="button"
                    onClick={onToggleDensity}
                    title={
                      tableDensity === 'compact'
                        ? '当前：紧凑高密行高（点击切换舒适留白模式）'
                        : '当前：舒适留白行高（点击切换紧凑高密模式）'
                    }
                    className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] transition ${
                      tableDensity === 'compact'
                        ? 'bg-indigo-500/20 text-indigo-200 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Rows3 className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">
                      {tableDensity === 'compact' ? '紧凑' : '舒适'}
                    </span>
                  </button>
                </>
              )}
            </div>

            {/* Advanced Filters Popover Trigger (Multi-Select) */}
            <div className="relative" ref={popoverRef}>
              <button
                type="button"
                onClick={() => setFilterPopoverOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs border transition whitespace-nowrap ${
                  activeFilterCount > 0
                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/45 font-semibold'
                    : 'bg-white/[0.03] text-slate-300 border-white/[0.07] hover:border-white/[0.14]'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>筛选器</span>
                {activeFilterCount > 0 && (
                  <span className="min-w-4 h-4 px-1 rounded-full bg-indigo-500 text-white text-[11px] flex items-center justify-center font-bold">
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3 h-3 text-slate-400 transition-transform ${
                    filterPopoverOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Popover Dropdown Panel (Multi-Select Chips) */}
              {filterPopoverOpen && (
                <div className="absolute right-0 mt-2 w-[390px] lg:w-[440px] max-w-[calc(100vw-24px)] max-h-[75vh] overflow-y-auto rounded-2xl bg-[#101727]/95 backdrop-blur-xl border border-white/[0.1] shadow-2xl p-3.5 z-50 flex flex-col gap-3 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-100">高级条件筛选</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                        支持多选
                      </span>
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={onResetFilters}
                        className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>全部重置</span>
                      </button>
                    )}
                  </div>

                  {/* Inventory Filter (Synced with Tier 1) */}
                  <MultiFilterChipGroup
                    title="库存业务分类 (同步顶部)"
                    selected={inventoryFilter}
                    options={[
                      { id: 'in_stock', label: '📦 待售库存', count: inventoryStats.inStock },
                      { id: 'self_use', label: '🌱 自用/养号', count: inventoryStats.selfUse },
                      { id: 'sold', label: '💰 已售出', count: inventoryStats.sold },
                      { id: 'off_shelf', label: '🚫 异常/下架', count: inventoryStats.offShelf },
                    ]}
                    onToggle={(id) =>
                      onInventoryFilterChange(
                        toggleFilterValue(inventoryFilter, id as InventoryBucket)
                      )
                    }
                    onClear={() => onInventoryFilterChange([])}
                    activeClassName="bg-sky-500/20 text-sky-100 border-sky-500/55 font-semibold"
                  />

                  {/* Security Filter */}
                  <MultiFilterChipGroup
                    title="安全密保状态"
                    selected={securityFilter}
                    options={securityOptionsWithCounts}
                    onToggle={(id) => onSecurityFilterChange(toggleFilterValue(securityFilter, id))}
                    onClear={() => onSecurityFilterChange([])}
                    activeClassName="bg-emerald-500/20 text-emerald-100 border-emerald-500/55 font-semibold"
                  />

                  {/* Health Filter */}
                  <MultiFilterChipGroup
                    title="健康状态 (封号/被盗/风控)"
                    selected={healthFilter}
                    options={healthOptionsWithCounts}
                    onToggle={(id) => onHealthFilterChange(toggleFilterValue(healthFilter, id))}
                    onClear={() => onHealthFilterChange([])}
                    activeClassName="bg-rose-500/20 text-rose-100 border-rose-500/55 font-semibold"
                  />

                  {/* Google Capabilities */}
                  <MultiFilterChipGroup
                    title="Google 资产 (RT / GCP / 验证)"
                    selected={googleCapFilter}
                    options={GOOGLE_CAP_FILTER_OPTIONS}
                    onToggle={(id) => onGoogleCapFilterChange(toggleFilterValue(googleCapFilter, id))}
                    onClear={() => onGoogleCapFilterChange([])}
                    activeClassName="bg-indigo-500/20 text-indigo-100 border-indigo-500/60 font-semibold"
                  />

                  {/* ChatGPT / Claude Capabilities */}
                  <MultiFilterChipGroup
                    title="ChatGPT / Claude 资产 (订阅 / Key)"
                    selected={chatGptCapFilter}
                    options={CHATGPT_CAP_FILTER_OPTIONS}
                    onToggle={(id) =>
                      onChatGptCapFilterChange(toggleFilterValue(chatGptCapFilter, id))
                    }
                    onClear={() => onChatGptCapFilterChange([])}
                    activeClassName="bg-cyan-500/20 text-cyan-100 border-cyan-500/55 font-semibold"
                  />
                </div>
              )}
            </div>

            {/* 1-Click Batch Edit Workbench Button */}
            <button
              type="button"
              onClick={onOpenBatchEdit}
              title="打开批量修改工作台（批量改分组、来源、价格、代理、入库时间、密码等）"
              className="inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-semibold bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/45 transition whitespace-nowrap shadow-xs"
            >
              <Edit3 className="w-3 h-3" />
              <span>批量修改{selectedCount > 0 ? ` (${selectedCount})` : ''}</span>
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs text-indigo-200 hover:text-white bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 transition whitespace-nowrap"
                title="一键重置全部筛选条件"
              >
                <RotateCcw className="w-3 h-3" />
                <span>重置</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ===================== MOBILE VIEW (< md) ===================== */}
      <div className="flex md:hidden flex-col gap-1.5">
        {/* Mobile Row 1: Swipeable Inventory Tabs (Multi-Select) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {inventoryBuckets.map((bucket) => {
            const isAll = bucket.id === 'all';
            const active = isAll
              ? inventoryFilter.length === 0
              : inventoryFilter.includes(bucket.id as InventoryBucket);
            return (
              <button
                key={bucket.id}
                type="button"
                onClick={() =>
                  onInventoryFilterChange(
                    isAll ? [] : toggleFilterValue(inventoryFilter, bucket.id as InventoryBucket)
                  )
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs border transition whitespace-nowrap shrink-0 ${
                  active
                    ? bucket.activeCls
                    : 'bg-white/[0.03] text-slate-400 border-white/[0.07] hover:text-slate-200'
                }`}
              >
                {bucket.icon}
                <span>{bucket.label}</span>
                <span className={`font-mono text-[11px] tabular-nums ${bucket.cntCls}`}>
                  {bucket.count}
                </span>
                {!isAll && active && <Check className="w-2.5 h-2.5 shrink-0" />}
              </button>
            );
          })}
        </div>

        {/* Mobile Row 2: Swipeable Groups Bar (Multi-Select) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          <button
            type="button"
            onClick={() => onActiveGroupChange([])}
            className={`px-2.5 py-0.5 rounded-lg text-xs transition whitespace-nowrap border shrink-0 ${
              activeGroup.length === 0
                ? 'bg-slate-800 text-slate-100 border-slate-600 font-semibold'
                : 'bg-slate-950/70 text-slate-400 border-slate-800/80'
            }`}
          >
            全部组
          </button>

          <button
            type="button"
            onClick={toggleUngrouped}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs transition whitespace-nowrap border shrink-0 ${
              isUngroupedActive
                ? 'bg-amber-500/20 text-amber-200 border-amber-500/40 font-semibold'
                : 'bg-slate-950/70 text-slate-400 border-slate-800/80'
            }`}
          >
            <span>未分组 ({groupCounts['_ungrouped'] ?? groupCounts['__ungrouped__'] ?? 0})</span>
            {isUngroupedActive && <Check className="w-2.5 h-2.5 shrink-0" />}
          </button>

          {groups.map((g) => {
            const active = activeGroup.includes(g.name);
            const st = GROUP_COLOR_STYLES[g.color || 'indigo'] || GROUP_COLOR_STYLES.indigo;
            const cnt = groupCounts[g.name] || 0;
            return (
              <button
                key={g.name}
                type="button"
                onClick={() => onActiveGroupChange(toggleFilterValue(activeGroup, g.name))}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs border transition whitespace-nowrap shrink-0 ${
                  active
                    ? `${st.active} font-semibold`
                    : 'bg-slate-950/70 text-slate-300 border-slate-800/80'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                <span>{g.name}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">{cnt}</span>
                {active && <Check className="w-2.5 h-2.5 shrink-0" />}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onOpenGroupManager(true)}
            title="新建自定义分组"
            className="p-1 rounded-lg text-slate-400 hover:text-indigo-300 bg-slate-950/70 border border-dashed border-slate-800 shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mobile Row 3: Compact Quick Filter strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 text-[11px]">
          {/* Warming maturity quick pill */}
          <button
            type="button"
            onClick={() =>
              onTimeFilterChange(timeFilter === 'under_7d' ? 'all' : 'under_7d')
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border transition whitespace-nowrap shrink-0 ${
              timeFilter === 'under_7d'
                ? 'bg-amber-500/18 text-amber-200 border-amber-500/35 font-semibold'
                : 'bg-white/[0.03] text-slate-400 border-white/[0.07]'
            }`}
          >
            <Clock className="w-3 h-3 text-amber-400/90" />
            <span>未满7天/1月</span>
            <span className="font-mono text-[10px] text-amber-400">{attributeStats.under7dCount}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onTimeFilterChange(timeFilter === 'over_7d' ? 'all' : 'over_7d')
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border transition whitespace-nowrap shrink-0 ${
              timeFilter === 'over_7d'
                ? 'bg-emerald-500/18 text-emerald-200 border-emerald-500/35 font-semibold'
                : 'bg-white/[0.03] text-slate-400 border-white/[0.07]'
            }`}
          >
            <CheckCircle2 className="w-3 h-3 text-emerald-400/90" />
            <span>满7天/1月</span>
            <span className="font-mono text-[10px] text-emerald-400">{attributeStats.over7dCount}</span>
          </button>

          {/* Quick Sort selector */}
          <div className="relative shrink-0">
            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as SortOption)}
              style={{ colorScheme: 'dark' }}
              className={`rounded-xl bg-white/[0.04] border px-2.5 py-1 text-[11px] focus:outline-none transition appearance-none pr-5 cursor-pointer ${
                sortBy !== 'newest'
                  ? 'border-indigo-500/50 text-indigo-200 font-semibold'
                  : 'border-white/[0.08] text-slate-300'
              }`}
            >
              {SORT_CATEGORIES.map((cat) => (
                <optgroup key={cat.id} label={`${cat.icon} ${cat.title}`}>
                  {cat.options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.shortLabel}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ChevronDown className="w-2.5 h-2.5 text-slate-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Quick Subscription filter */}
          {subscriptionFilter.length > 0 && (
            <button
              type="button"
              onClick={() => onSubscriptionFilterChange([])}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-yellow-500/20 text-yellow-200 border border-yellow-500/40 text-[11px] shrink-0"
            >
              <span>⭐已选订阅 ({subscriptionFilter.length})</span>
              <X className="w-3 h-3" />
            </button>
          )}

          {/* Reset button if any filter is active */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] text-amber-300 bg-amber-500/15 border border-amber-500/30 shrink-0"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>重置</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
