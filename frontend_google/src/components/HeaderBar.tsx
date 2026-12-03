import React, { useState, useRef, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  X,
  Upload,
  Plus,
  Zap,
  FileJson,
  RefreshCw,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Settings,
  SlidersHorizontal,
  ExternalLink,
  Dice5,
  MoreHorizontal,
} from 'lucide-react';
import { PlatformFilter } from '../types';
import { BrandIcon } from './BrandIcon';

interface HeaderBarProps {
  runningBrowserCount: number;
  runningOnly: boolean;
  onToggleRunningOnly: () => void;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  totpRemaining: number;
  platformFilter: PlatformFilter;
  platformCounts: { all: number; google: number; chatgpt: number; claude: number; other: number };
  onPlatformChange: (p: PlatformFilter) => void;
  onOpenGenerator: () => void;
  onOpenImport: () => void;
  onOpenNew: () => void;
  onSyncLocalRt: () => void;
  syncingLocalRt: boolean;
  onOpenRtBatch: () => void;
  onCheckAllGcp: () => void;
  batchCheckingGcp: boolean;
  exportCount: number;
  onOpenExport: () => void;
  maskSensitive: boolean;
  onToggleMask: () => void;
  maskEmail?: boolean;
  onToggleMaskEmail?: () => void;
  onOpenSettings: (tab?: 'prefs' | 'browser' | 'backup' | 'security' | 'subscriptions') => void;
  onOpenAppealModal?: () => void;
  isEmbedded?: boolean;
  isMobile: boolean;
  mobileFiltersOpen: boolean;
  hasActiveFilters: boolean;
  onToggleMobileFilters: () => void;
}

const GOOGLE_RECOURSE_LINKS = [
  {
    icon: '🚑',
    label: '谷歌账号找回与恢复 (g.co/recover)',
    desc: '官方账号登录异常、密码遗失或被锁定找回通道',
    url: 'https://g.co/recover',
  },
  {
    icon: '⚡',
    label: '反重力解除验证 (安全检查)',
    desc: '进入 Google 安全中心解除风控阻断与异常提醒',
    url: 'https://myaccount.google.com/security-checkup',
  },
  {
    icon: '🔑',
    label: '已授权第三方应用',
    desc: '移除旧的反重力授权以便重新走鉴权流程 (Permissions)',
    url: 'https://myaccount.google.com/permissions',
  },
  {
    icon: '✨',
    label: 'Code Assist 授权完成页',
    desc: 'Gemini Code Assist 官方鉴权完成页面 (auth_success_gemini)',
    url: 'https://developers.google.com/gemini-code-assist/auth/auth_success_gemini',
  },
  {
    icon: '📱',
    label: '反重力设备扫码验证',
    desc: '首次登录设备二次扫码验证 (g.co/verifyaccount)',
    url: 'https://g.co/verifyaccount',
  },
  {
    icon: '💻',
    label: '设备授权配对代码',
    desc: '输入设备端代码完成配对 (google.com/device)',
    url: 'https://www.google.com/device',
  },
  {
    icon: '📜',
    label: '服务条款与归属地',
    desc: '查看当前账号关联国家/地区 (Terms)',
    url: 'https://policies.google.com/terms',
  },
  {
    icon: '🌍',
    label: '关联国家改区申请',
    desc: '向谷歌申请纠正/迁移国家归属',
    url: 'https://policies.google.com/country-association-form',
  },
  {
    icon: '🎂',
    label: '年龄验证确认',
    desc: '确认生日防未成年受限与风控',
    url: 'https://myaccount.google.com/age-verification',
  },
  {
    icon: '📝',
    label: '账号停用解封申诉',
    desc: 'Google 官方封号申诉工单表单',
    url: 'https://forms.gle/hGzM9MEUv2azZsrb9',
  },
];

export const HeaderBar: React.FC<HeaderBarProps> = ({
  runningBrowserCount,
  runningOnly,
  onToggleRunningOnly,
  searchQuery,
  onSearchChange,
  searchInputRef,
  totpRemaining,
  platformFilter,
  platformCounts,
  onPlatformChange,
  onOpenGenerator,
  onOpenImport,
  onOpenNew,
  onSyncLocalRt,
  syncingLocalRt,
  onOpenRtBatch,
  onCheckAllGcp,
  batchCheckingGcp,
  exportCount,
  onOpenExport,
  maskSensitive,
  onToggleMask,
  maskEmail = false,
  onToggleMaskEmail,
  onOpenSettings,
  onOpenAppealModal,
  isEmbedded = false,
  isMobile,
  mobileFiltersOpen,
  hasActiveFilters,
  onToggleMobileFilters,
}) => {
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭"更多操作"菜单
  useEffect(() => {
    if (!moreMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [moreMenuOpen]);

  const ringRadius = 7;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (totpRemaining / 30) * ringCircumference;

  return (
    <header className="relative z-40 shrink-0 px-3 md:px-4 2xl:px-5 py-2.5 bg-[#0c1220] border-b border-white/[0.06] flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 2xl:gap-3 min-w-0 flex-wrap">
        {/* Left: Brand + Running count */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20 ring-1 ring-white/15 shrink-0">
            <ShieldCheck className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            {isEmbedded ? (
              <h1 className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold tracking-tight text-indigo-100 whitespace-nowrap">
                <BrandIcon platform="google" size="xs" withContainer={false} />
                <span>Google 维护工作台</span>
                <span className="px-1.5 py-0.2 rounded-md bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono tabular-nums text-slate-300">
                  {platformCounts.google}
                </span>
              </h1>
            ) : (
              <h1 className="text-xs sm:text-[13.5px] font-semibold tracking-tight text-slate-100 whitespace-nowrap">
                <span className="min-[1720px]:hidden">账号管家</span>
                <span className="hidden min-[1720px]:inline">Google · ChatGPT · Claude 账号管家</span>
              </h1>
            )}
            {runningBrowserCount > 0 && (
              <button
                type="button"
                onClick={onToggleRunningOnly}
                title={
                  runningOnly
                    ? '当前仅显示正在运行浏览器的账号（点击恢复全部）'
                    : '点击仅筛选正在打开隔离窗口的账号'
                }
                className={`hidden sm:inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full border transition whitespace-nowrap ${
                  runningOnly
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50 font-semibold'
                    : 'bg-emerald-500/10 hover:bg-emerald-500/18 text-emerald-300 border-emerald-500/25'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>
                  {runningBrowserCount} <span className="hidden xl:inline">窗</span>运行中
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Center: Global Search Bar */}
        <div className="hidden md:flex relative flex-1 min-w-[130px] xl:min-w-[168px] 2xl:min-w-[200px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onSearchChange('');
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="搜索邮箱、分组、来源、价格、备注... (按 / 聚焦)"
            className="w-full h-8 rounded-xl bg-white/[0.04] hover:bg-white/[0.06] focus:bg-[#090d16] border border-white/[0.08] pl-8 pr-9 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/15 transition"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-100 p-0.5"
              title="清空搜索 (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.2 rounded bg-white/[0.05] border border-white/[0.08] text-[10.5px] font-mono text-slate-500 pointer-events-none">
              /
            </kbd>
          )}
        </div>

        {/* Right: Platform switcher (standalone only) + 2FA Ring + Quick Actions */}
        <div className="flex items-center gap-1.5 2xl:gap-2 shrink-0">
          {!isEmbedded && (
            <div className="hidden lg:inline-flex items-center rounded-xl bg-white/[0.03] p-0.5 border border-white/[0.07]">
              {[
                { id: 'all', label: '全部', count: platformCounts.all },
                { id: 'google', label: 'Google', count: platformCounts.google },
                { id: 'chatgpt', label: 'ChatGPT', count: platformCounts.chatgpt },
                { id: 'claude', label: 'Claude', count: platformCounts.claude },
                ...(platformCounts.other > 0
                  ? [{ id: 'other', label: '其它', count: platformCounts.other }]
                  : []),
              ].map((tab) => {
                const active = platformFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onPlatformChange(tab.id as PlatformFilter)}
                    className={`inline-flex items-center gap-1 px-1.5 xl:px-2 2xl:px-2.5 py-1 rounded-lg text-xs transition whitespace-nowrap ${
                      active
                        ? tab.id === 'chatgpt'
                          ? 'bg-emerald-500/18 text-emerald-200 border border-emerald-500/30 font-semibold shadow-xs'
                          : tab.id === 'claude'
                          ? 'bg-orange-500/18 text-orange-200 border border-orange-500/30 font-semibold shadow-xs'
                          : 'bg-indigo-500/20 text-indigo-100 border border-indigo-500/30 font-semibold shadow-xs'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-white/[0.03]'
                    }`}
                  >
                    {tab.id !== 'all' && tab.id !== 'other' && (
                      <BrandIcon platform={tab.id} size="xs" withContainer={false} />
                    )}
                    <span>
                      {tab.id === 'chatgpt' ? (
                        <>
                          <span className="xl:hidden">GPT</span>
                          <span className="hidden xl:inline">ChatGPT</span>
                        </>
                      ) : (
                        tab.label
                      )}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums opacity-75">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Fixed-width 2FA Countdown Ring */}
          <div
            className={`inline-flex items-center justify-center gap-1 w-[52px] xl:w-[60px] h-7 sm:h-8 rounded-xl text-[11px] sm:text-xs font-mono tabular-nums border shrink-0 transition-colors ${
              totpRemaining <= 3
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                : totpRemaining <= 6
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-white/[0.03] text-cyan-300 border-white/[0.07]'
            }`}
            title="全局 2FA 动态码 30 秒周期倒计时"
          >
            <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5 -rotate-90 shrink-0" viewBox="0 0 18 18">
              <circle
                cx="9"
                cy="9"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="opacity-20"
              />
              <circle
                cx="9"
                cy="9"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                strokeLinecap="round"
                className="transition-all duration-700"
              />
            </svg>
            <span>{totpRemaining}s</span>
          </div>

          {/* Primary Import / New Capsule */}
          <div className="inline-flex items-center rounded-xl overflow-hidden border border-indigo-400/30 shadow-md shadow-indigo-600/20 shrink-0">
            <button
              type="button"
              onClick={onOpenImport}
              title="批量导入账号"
              className="inline-flex items-center gap-1 sm:gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 2xl:px-3 text-xs font-medium text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 transition whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">批量导入</span>
              <span className="xl:hidden">导入</span>
            </button>
            <button
              type="button"
              onClick={onOpenNew}
              title="手动录入单个账号"
              className="hidden sm:inline-flex items-center gap-1 h-8 px-2 2xl:px-2.5 text-xs font-medium text-indigo-100 bg-white/[0.08] hover:bg-white/[0.14] border-l border-white/[0.12] transition whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">单号</span>
            </button>
          </div>

          {/* Primary Utilities Dock */}
          <div className="inline-flex items-center h-7 sm:h-8 rounded-xl bg-white/[0.03] border border-white/[0.07] px-0.5 sm:px-1 gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onOpenExport}
              title={`按模板导出当前筛选或选中账号 (${exportCount})`}
              className="hidden sm:inline-flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-lg text-xs text-slate-200 hover:bg-slate-800 transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="hidden xl:inline">导出({exportCount})</span>
              <span className="xl:hidden font-mono text-[11px]">{exportCount}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMask}
              title={
                maskSensitive
                  ? '当前已遮罩密码（点击切换全局明文，也可在每行单独点眼睛）'
                  : '当前全局明文显示密码（点击恢复遮罩）'
              }
              className={`inline-flex items-center gap-1 p-1 sm:px-1.5 2xl:px-2 sm:py-1 rounded-lg text-xs transition whitespace-nowrap ${
                maskSensitive
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-amber-300 bg-amber-500/10 hover:bg-amber-500/20'
              }`}
            >
              {maskSensitive ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="hidden min-[1420px]:inline">密文</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="hidden min-[1420px]:inline">明文</span>
                </>
              )}
            </button>

            {onToggleMaskEmail && (
              <button
                type="button"
                onClick={onToggleMaskEmail}
                title={
                  maskEmail
                    ? '当前已隐藏邮箱账号（截图防窥模式已开启，点击显示完整邮箱）'
                    : '当前显示完整邮箱账号（点击开启截图防窥模式，脱敏遮罩邮箱前缀）'
                }
                className={`inline-flex items-center gap-1 p-1 sm:px-1.5 2xl:px-2 sm:py-1 rounded-lg text-xs transition whitespace-nowrap ${
                  maskEmail
                    ? 'text-cyan-300 bg-cyan-500/15 border border-cyan-500/30'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {maskEmail ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="hidden min-[1420px]:inline">隐邮箱</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="hidden min-[1420px]:inline">显邮箱</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenSettings('backup')}
              className="hidden md:inline-flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-lg text-xs text-slate-300 hover:bg-slate-800 transition whitespace-nowrap"
              title="加密备份与跨端恢复 (.agbak)"
            >
              <HardDrive className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="hidden min-[1480px]:inline">备份</span>
            </button>

            {onOpenAppealModal && (
              <button
                type="button"
                onClick={onOpenAppealModal}
                className="hidden sm:inline-flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-lg text-xs text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition whitespace-nowrap"
                title="GCP / 反重力封禁申诉通道（支持独立隔离浏览器免登直达）"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="hidden min-[1480px]:inline">GCP申诉</span>
                <span className="min-[1480px]:hidden">申诉</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenSettings('prefs')}
              className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition shrink-0"
              title="系统与浏览器设置"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            {/* 更多操作 — 通用/低频操作快捷菜单（支持桌面与手机端） */}
            <div className="relative shrink-0" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(!moreMenuOpen)}
                title="更多操作：设置、备份恢复、导出、生成账号、RT工具、扫码/申诉链接"
                className={`inline-flex items-center gap-1 p-1 sm:px-1.5 2xl:px-2 sm:py-1 rounded-lg text-xs transition whitespace-nowrap ${
                  moreMenuOpen
                    ? 'bg-indigo-500/20 text-indigo-200 font-medium'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <MoreHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden min-[1480px]:inline">更多</span>
              </button>

              {moreMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/60 sm:bg-transparent"
                    onClick={() => setMoreMenuOpen(false)}
                  />
                  <div className="fixed inset-x-0 bottom-0 z-50 max-h-[82dvh] overflow-y-auto rounded-t-2xl bg-[#101727] border-t border-white/[0.12] shadow-2xl pb-4 pt-1.5 sm:absolute sm:left-auto sm:right-0 sm:bottom-auto sm:top-full sm:mt-1.5 sm:w-64 sm:max-h-[75vh] sm:rounded-2xl sm:border sm:border-white/[0.1] sm:py-1.5">
                    {/* Mobile Bottom Sheet Handle & Header */}
                    <div className="sm:hidden flex items-center justify-between px-4 py-2 border-b border-white/[0.08] mb-1">
                      <span className="text-xs font-semibold text-slate-100">更多操作与快捷工具</span>
                      <button
                        type="button"
                        onClick={() => setMoreMenuOpen(false)}
                        className="p-1 rounded-lg text-slate-400 hover:text-white bg-white/[0.05]"
                        aria-label="关闭"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {/* 移动端快捷功能项：导出与备份 */}
                    {(isMobile || (typeof window !== 'undefined' && window.innerWidth < 640)) && (
                      <div className="border-b border-slate-800 pb-1 mb-1">
                        <div className="px-3 py-1 text-[11px] font-semibold text-indigo-400">
                          快捷操作 (手机端)
                        </div>
                        <button
                          type="button"
                          onClick={() => { onOpenExport(); setMoreMenuOpen(false); }}
                          className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/15 hover:text-indigo-200 transition text-left"
                        >
                          <Download className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-100">导出账号 ({exportCount})</div>
                            <div className="text-[11px] text-slate-400 truncate">按模板复制或保存账号列表</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => { onOpenSettings('backup'); setMoreMenuOpen(false); }}
                          className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/15 hover:text-indigo-200 transition text-left"
                        >
                          <HardDrive className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-100">备份与恢复 (.agbak)</div>
                            <div className="text-[11px] text-slate-400 truncate">跨电脑/手机安全导入导出备份</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => { onOpenSettings('prefs'); setMoreMenuOpen(false); }}
                          className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/15 hover:text-indigo-200 transition text-left"
                        >
                          <Settings className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-100">系统与偏好设置</div>
                            <div className="text-[11px] text-slate-400 truncate">自定义订阅计划、密码遮罩与显示偏好</div>
                          </div>
                        </button>
                        {onToggleMaskEmail && (
                          <button
                            type="button"
                            onClick={() => { onToggleMaskEmail(); setMoreMenuOpen(false); }}
                            className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/15 hover:text-indigo-200 transition text-left"
                          >
                            {maskEmail ? (
                              <EyeOff className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            ) : (
                              <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="font-medium text-slate-100 flex items-center justify-between">
                                <span>{maskEmail ? '隐藏邮箱账号 (已开启)' : '隐藏邮箱账号 (截图防窥)'}</span>
                                <span className={`text-[10px] px-1.5 py-0.2 rounded border ${maskEmail ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35' : 'bg-slate-800 text-slate-400 border-slate-700'}`}>
                                  {maskEmail ? '已打码' : '明文'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">打码脱敏邮箱前缀，方便截图分享不泄密</div>
                            </div>
                          </button>
                        )}
                      </div>
                    )}

                    {/* 工具操作组 */}
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-800">
                      工具操作
                    </div>

                    <button
                      type="button"
                      onClick={() => { onOpenGenerator(); setMoreMenuOpen(false); }}
                      className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-violet-600/15 hover:text-violet-200 transition text-left"
                    >
                      <Dice5 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-100">随机生成养号</div>
                        <div className="text-[11px] text-slate-400 truncate">批量生成真实姓名、强密码、2FA、生日</div>
                      </div>
                    </button>

                    {!isMobile && platformFilter !== 'chatgpt' && (
                      <>
                        <button
                          type="button"
                          disabled={syncingLocalRt}
                          onClick={() => { onSyncLocalRt(); setMoreMenuOpen(false); }}
                          className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-cyan-600/15 hover:text-cyan-200 disabled:opacity-50 transition text-left"
                        >
                          <Zap className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-100">{syncingLocalRt ? '同步中...' : '同步本地 RT'}</div>
                            <div className="text-[11px] text-slate-400 truncate">扫描本机反重力目录同步 RT 并实测 200/403</div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => { onOpenRtBatch(); setMoreMenuOpen(false); }}
                          className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/15 hover:text-indigo-200 transition text-left"
                        >
                          <FileJson className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-100">RT 批量导入</div>
                            <div className="text-[11px] text-slate-400 truncate">批量导入或提取反重力 RT JSON</div>
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={batchCheckingGcp}
                          onClick={() => { onCheckAllGcp(); setMoreMenuOpen(false); }}
                          className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-slate-200 hover:bg-sky-600/15 hover:text-sky-200 disabled:opacity-50 transition text-left"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 text-sky-300 shrink-0 ${batchCheckingGcp ? 'animate-spin' : ''}`} />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-100">{batchCheckingGcp ? '检测中...' : '批量检测已登号'}</div>
                            <div className="text-[11px] text-slate-400 truncate">检测 Google 账号 200/403 与 GCP 状态</div>
                          </div>
                        </button>
                      </>
                    )}

                    {/* Google 扫码/申诉/改区 链接组 */}
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 border-t border-b border-slate-800 mt-1 flex items-center justify-between">
                      <span>Google 扫码/申诉/改区</span>
                      <ExternalLink className="w-3 h-3 text-slate-500" />
                    </div>
                    {onOpenAppealModal && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenAppealModal();
                          setMoreMenuOpen(false);
                        }}
                        className="flex items-center gap-2.5 w-full px-3 py-2 text-xs text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 hover:text-rose-100 transition text-left"
                      >
                        <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-rose-200 flex items-center gap-1.5">
                            <span>GCP 与反重力封禁申诉通道</span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                              入口
                            </span>
                          </div>
                          <div className="text-[11px] text-rose-300/80 truncate">
                            包含官方工单、服务限制解封、结算风控
                          </div>
                        </div>
                      </button>
                    )}
                    {GOOGLE_RECOURSE_LINKS.map((item) => (
                      <a
                        key={item.url}
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setMoreMenuOpen(false)}
                        className="flex items-start gap-2.5 px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/15 hover:text-indigo-200 transition"
                      >
                        <span className="text-sm shrink-0 mt-0.5">{item.icon}</span>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-slate-100 flex items-center gap-1.5">
                            <span>{item.label}</span>
                            <ExternalLink className="w-2.5 h-2.5 text-slate-500" />
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{item.desc}</div>
                        </div>
                      </a>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Search Bar (< md) */}
      <div className="flex md:hidden items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜邮箱、分组、来源、价格、备注..."
            className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/70"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleMobileFilters}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border shrink-0 transition ${
            mobileFiltersOpen || hasActiveFilters
              ? 'bg-indigo-500/20 text-indigo-100 border-indigo-400/60 font-semibold ring-1 ring-indigo-400/30'
              : 'bg-white/[0.04] text-slate-300 border-white/[0.08] hover:bg-white/[0.07]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
          <span>筛选</span>
          {hasActiveFilters && (
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
          )}
        </button>
      </div>
    </header>
  );
};
