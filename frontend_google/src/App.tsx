import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  Upload,
  Download,
  FileJson,
  Settings,
  Search,
  ShieldCheck,
  Eye,
  EyeOff,
  ShoppingBag,
  Trash2,
  Lock,
  Check,
  Cloud,
  Sparkles,
  RotateCcw,
  KeyRound,
  X,
  Zap,
  RefreshCw,
  Ban,
  Skull,
  HardDrive,
  FolderOpen,
  LayoutGrid,
  Table2,
  SlidersHorizontal,
  Edit3,
  Copy,
  Globe,
} from 'lucide-react';
import {
  AccountDto,
  AccountGroupDto,
  AdvancedBatchUpdateRequest,
  AppSettingsDto,
  BatchGcpInspectResult,
  BatchImportResult,
  BrowserLaunchResult,
  BuiltInOAuthResult,
  FetchAccountRegionResult,
  OAuthAutoStatusEvent,
  RegionAutoStatusEvent,
  GCP_STATUS_MAP,
  GROUP_COLOR_STYLES,
  GcpInspectResult,
  OPENAI_PLAN_MAP,
  OpenAiInspectResult,
  PINNED_RECOVERY_EMAIL,
  RtBatchImportResult,
  ACCOUNT_STATUS_MAP,
  getEffectiveGroup,
  getStockInAgeDays,
  isAccountWarmingMature,
  getAccountWarmingTargetDays,
  isScanQrWarmingGroup,
  isAccountIssueStatus,
  isGcpIssueStatus,
  normalizePlatformClient,
  parseAccountTimestampMs,
  PlatformFilter,
  SortOption,
  TotpPreviewResult,
  getSubscriptionPlanMeta,
  formatMaskedEmail,
  SubscriptionPlanPreset,
  formatLocalDateTime,
} from './types';
import {
  callRpc,
  copyToClipboard,
  formatAccountLine,
  isKeyVaultEmbedded,
  isMobileEnvironment,
  onBackendEvent,
} from './rpc';
import { sortAccounts } from './services/accountSort';
import {
  getAccountInventoryBucket,
  matchesChatGptCapFilter,
  matchesGoogleCapFilter,
  matchesGroupFilter,
  matchesHealthFilter,
  matchesInventoryFilter,
  matchesSecurityFilter,
  matchesSubscriptionFilter,
} from './services/accountFilters';
import { ImportModal } from './components/ImportModal';
import { AccountGeneratorModal } from './components/AccountGeneratorModal';
import { AccountDrawer, DrawerTab } from './components/AccountDrawer';
import { ExportAndSaleModal } from './components/ExportAndSaleModal';
import { RtBatchModal } from './components/RtBatchModal';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import { BrowserOAuthModal } from './components/BrowserOAuthModal';
import { QuickCredentialModal, QuickFocusField } from './components/QuickCredentialModal';
import { QuickSubscriptionModal } from './components/QuickSubscriptionModal';
import { GroupManagerModal } from './components/GroupManagerModal';
import { CompactAccountCardGrid } from './components/CompactAccountCardGrid';
import { DenseAccountTable } from './components/DenseAccountTable';
import { BatchEditModal } from './components/BatchEditModal';
import { HeaderBar } from './components/HeaderBar';
import { UnifiedFilterBar } from './components/UnifiedFilterBar';
import { MobileFilterDrawer } from './components/MobileFilterDrawer';
import { FloatingBulkDock } from './components/FloatingBulkDock';
import { QuickStatusModal } from './components/QuickStatusModal';
import { QuickMetaModal } from './components/QuickMetaModal';
import { GcpAppealModal } from './components/GcpAppealModal';
import { useToast } from './hooks/useToast';
import { useDesktopView } from './hooks/useDesktopView';
import { useSelection } from './hooks/useSelection';
import { useTotp } from './hooks/useTotp';
import { useFilters } from './hooks/useFilters';


const DEFAULT_COLOR_CYCLE = ['violet', 'blue', 'emerald', 'amber', 'cyan', 'rose', 'indigo'];

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<AppSettingsDto>({
    authMode: 'dpapi',
    isUnlocked: true,
    totpOffsetSeconds: 0,
    defaultExportTemplate: '{email}----{password}----{twoFaSecret}',
    smartTotpCopy: true,
    maskSensitiveFields: true,
    maskEmailAccount: false,
    dataDirectory: '',
    dbFilePath: '',
    preferredBrowser: 'auto',
    customBrowserPath: '',
    defaultStartUrl: 'https://myaccount.google.com/',
    defaultBrowserLang: 'zh-CN',
    detectedChromePath: '',
    detectedEdgePath: '',
    autoCheckGcpOnWarmup: true,
    googleProxyEnabled: false,
    autoProbeGeoOnLaunch: true,
    oauthClientId: '',
    oauthClientSecret: '',
    oauthScopes: 'openid email profile',
    customGroups: [],
  });
  const [unlockInput, setUnlockInput] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [accounts, setAccounts] = useState<AccountDto[]>([]);

  // TOTP 倒计时 + 浏览器状态轮询 (extracted hook)
  const { totpRemaining, setTotpRemaining, refreshLiveStatusRef } = useTotp({
    isUnlocked: settings.isUnlocked,
    totpOffsetSeconds: settings.totpOffsetSeconds,
    setAccounts,
  });

  // Desktop View Mode & Row Density (from custom hook)
  const { desktopViewMode, switchDesktopView, tableDensity, toggleTableDensity } = useDesktopView();

  // Per-row temporary password peek when global mask is enabled
  const [revealedPwdIds, setRevealedPwdIds] = useState<Set<number>>(new Set());

  // Per-row temporary email peek when maskEmailAccount is enabled
  const [revealedEmailIds, setRevealedEmailIds] = useState<Set<number>>(new Set());

  // Active account helper bar when warming up / logging in
  const [activeBrowserAccountId, setActiveBrowserAccountId] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Hierarchical Orthogonal Classification & Filter System (extracted hook)
  const {
    rawSearchQuery, setRawSearchQuery, searchQuery,
    platformFilter, setPlatformFilter,
    inventoryFilter, setInventoryFilter,
    groupFilter, setGroupFilter,
    securityFilter, setSecurityFilter,
    healthFilter, setHealthFilter,
    runningOnly, setRunningOnly,
    googleCapFilter, setGoogleCapFilter,
    chatGptCapFilter, setChatGptCapFilter,
    timeFilter, setTimeFilter,
    subscriptionFilter, setSubscriptionFilter,
    sortBy, setSortBy,
    mobileFiltersOpen, setMobileFiltersOpen,
    hasAnyActiveFilter,
    resetFilters,
  } = useFilters();

  // Quick Subscription Modal (一级列表/卡片一键快捷修改订阅)
  const [quickSubAccount, setQuickSubAccount] = useState<AccountDto | null>(null);

  // Quick Row Status & Game Tagging Modal
  const [editingStatusAccountId, setEditingStatusAccountId] = useState<number | null>(null);
  const [rowStatusDraft, setRowStatusDraft] = useState<{
    status: string;
    gameTags: string;
    issueNotes: string;
  }>({ status: 'normal', gameTags: '', issueNotes: '' });

  // Quick Source / Price / Notes Editor Modal (一级列表直改来源·进售价·备注·入库时间)
  const [editingMetaAccountId, setEditingMetaAccountId] = useState<number | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaDraft, setMetaDraft] = useState<{
    batchTag: string;
    costPrice: string;
    salePrice: string;
    notes: string;
    createdAt: string;
  }>({ batchTag: '', costPrice: '', salePrice: '', notes: '', createdAt: '' });

  // Group Manager & Quick Group Assign Modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupModalMode, setGroupModalMode] = useState<'manage' | 'assign'>('manage');
  const [groupAssignTargetIds, setGroupAssignTargetIds] = useState<number[]>([]);
  const [groupAssignLabel, setGroupAssignLabel] = useState('');
  const [groupAssignCurrent, setGroupAssignCurrent] = useState('');

  // Selection & Batch Edit Workbench (state from useSelection hook, called after filteredAccounts)
  // selectedIds, setSelectedIds, lastClickedIdRef, toggleSelectOne, toggleSelectAllVisible,
  // invertVisibleSelection, selectFirstNVisible — see useSelection hook call below filteredAccounts useMemo
  const [batchEditOpen, setBatchEditOpen] = useState(false);

  // Modals & Drawers
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [rtBatchOpen, setRtBatchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    'prefs' | 'browser' | 'backup' | 'security' | 'subscriptions'
  >('prefs');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountDto | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('basic');

  const [exportSaleOpen, setExportSaleOpen] = useState(false);
  const [exportSaleMode, setExportSaleMode] = useState<'sale' | 'export'>('export');
  const [exportTargetAccounts, setExportTargetAccounts] = useState<AccountDto[]>([]);

  const [browserModalOpen, setBrowserModalOpen] = useState(false);
  const [browserModalAccount, setBrowserModalAccount] = useState<AccountDto | null>(null);
  const [browserModalTab, setBrowserModalTab] = useState<
    'external_oauth' | 'builtin_oauth' | 'env_config'
  >('external_oauth');

  const [quickCredOpen, setQuickCredOpen] = useState(false);
  const [quickCredAccountId, setQuickCredAccountId] = useState<number | null>(null);
  const [quickCredFocus, setQuickCredFocus] = useState<QuickFocusField>('password');

  const [manualCheckingGcpIds, setManualCheckingGcpIds] = useState<Set<number>>(new Set());
  const [checkingOpenAiIds, setCheckingOpenAiIds] = useState<Set<number>>(new Set());
  const [batchCheckingGcp, setBatchCheckingGcp] = useState(false);

  const [quickOAuthId, setQuickOAuthId] = useState<number | null>(null);
  const [oauthLiveStatus, setOauthLiveStatus] = useState<{
    accountId: number;
    email: string;
    message: string;
    isWarning?: boolean;
  } | null>(null);
  const [batchOAuthState, setBatchOAuthState] = useState<{
    running: boolean;
    total: number;
    currentIndex: number;
    currentAccountId: number | null;
    currentEmail: string;
    succeeded: number;
    failed: number;
    skipped: number;
    liveMessage: string;
    isWarning?: boolean;
  } | null>(null);
  const batchOAuthAbortRef = useRef(false);
  const batchOAuthSkipRef = useRef(false);
  const oauthReqSeqRef = useRef<number>(0);
  const [fetchingRegionId, setFetchingRegionId] = useState<number | null>(null);
  const [regionLiveStatus, setRegionLiveStatus] = useState<{
    accountId: number;
    email: string;
    message: string;
    isWarning?: boolean;
  } | null>(null);
  const [batchRegionState, setBatchRegionState] = useState<{
    running: boolean;
    total: number;
    currentIndex: number;
    currentAccountId: number | null;
    currentEmail: string;
    succeeded: number;
    failed: number;
    skipped: number;
    liveMessage: string;
    isWarning?: boolean;
  } | null>(null);
  const batchRegionAbortRef = useRef(false);
  const batchRegionSkipRef = useRef(false);
  const regionReqSeqRef = useRef<number>(0);
  const [syncingLocalRt, setSyncingLocalRt] = useState(false);

  // GCP 与反重力申诉弹窗状态
  const [appealModalOpen, setAppealModalOpen] = useState(false);
  const [appealTargetAccount, setAppealTargetAccount] = useState<AccountDto | null>(null);

  // Toast (from custom hook)
  const { toast, showToast, dismissToast } = useToast();


  const toggleRevealPwd = (id: number) => {
    setRevealedPwdIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleRevealEmail = (id: number) => {
    setRevealedEmailIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const loadInitialState = async () => {
    setLoading(true);
    try {
      const state = await callRpc<{
        settings: AppSettingsDto;
        accounts: AccountDto[];
        totpRemainingSeconds: number;
      }>('getAppState');

      setSettings(state.settings);
      setAccounts(state.accounts || []);
      setTotpRemaining(state.totpRemainingSeconds || 30);
    } catch (err: any) {
      showToast(err.message || '初始化加载数据失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const reloadAccounts = async () => {
    try {
      const list = await callRpc<AccountDto[]>('getAccounts');
      setAccounts(list);
      notifyParentHostDataChanged();
    } catch (err: any) {
      showToast(err.message || '刷新账号列表失败', 'error');
    }
  };

  const reloadAllState = async () => {
    try {
      const state = await callRpc<{
        settings: AppSettingsDto;
        accounts: AccountDto[];
        totpRemainingSeconds: number;
      }>('getAppState');
      setSettings(state.settings);
      setAccounts(state.accounts || []);
      setTotpRemaining(state.totpRemainingSeconds || 30);
    } catch {
      await reloadAccounts();
    }
  };

  useEffect(() => {
    loadInitialState();

    (async () => {
      try {
        const { StatusBar, Style } = await import('@capacitor/status-bar');
        await StatusBar.setStyle({ style: Style.Dark });
        await StatusBar.setBackgroundColor({ color: '#0a0f1e' });
      } catch {
        // ignore in non-capacitor
      }
    })();
  }, []);

  const embeddedHost = isKeyVaultEmbedded();

  useEffect(() => {
    if (!embeddedHost) return;
    (window as any).__kvReloadGoogleWorkbench = () => {
      void reloadAllState();
    };
    return () => {
      try {
        delete (window as any).__kvReloadGoogleWorkbench;
      } catch {
        // ignore
      }
    };
  }, []);

  const handlePlatformSwitch = (nextPlatform: PlatformFilter) => {
    if (embeddedHost && nextPlatform !== 'google') {
      try {
        (window.parent as any)?.__kvSelectPlatformFromChild?.(nextPlatform);
        return;
      } catch {
        // ignore
      }
    }
    setPlatformFilter(nextPlatform);
  };

  const notifyParentHostDataChanged = () => {
    if (!embeddedHost) return;
    try {
      (window.parent as any)?.__kvOnGoogleDataChanged?.();
    } catch {
      // ignore
    }
  };

  // Android hardware back button handler
  useEffect(() => {
    let removeListener: (() => void) | undefined;
    (async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        const handle = await CapApp.addListener('backButton', () => {
          if (drawerOpen) return setDrawerOpen(false);
          if (quickSubAccount) return setQuickSubAccount(null);
          if (groupModalOpen) return setGroupModalOpen(false);
          if (quickCredOpen) {
            setQuickCredOpen(false);
            setQuickCredAccountId(null);
            return;
          }
          if (editingStatusAccountId !== null) return setEditingStatusAccountId(null);
          if (editingMetaAccountId !== null) return setEditingMetaAccountId(null);
          if (exportSaleOpen) return setExportSaleOpen(false);
          if (importOpen) return setImportOpen(false);
          if (rtBatchOpen) return setRtBatchOpen(false);
          if (browserModalOpen) return setBrowserModalOpen(false);
          if (settingsOpen) return setSettingsOpen(false);
          CapApp.exitApp();
        });
        removeListener = () => handle.remove();
      } catch {
        // ignore in non-capacitor
      }
    })();
    return () => {
      if (removeListener) removeListener();
    };
  }, [
    drawerOpen,
    quickSubAccount,
    groupModalOpen,
    quickCredOpen,
    editingStatusAccountId,
    editingMetaAccountId,
    exportSaleOpen,
    importOpen,
    rtBatchOpen,
    browserModalOpen,
    settingsOpen,
  ]);

  // Real-time push listener when background GCP status auto-sync finishes
  useEffect(() => {
    return onBackendEvent<GcpInspectResult>('gcpSyncCompleted', (res) => {
      if (!res || !res.success || !res.updatedAccount) return;
      setAccounts((prev) =>
        prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
      );
      if (res.autoTriggered) {
        const label = GCP_STATUS_MAP[res.detectedStatus]?.label || res.detectedStatus;
        showToast(
          `☁️ 已自动同步 ${res.email} 的 GCP 状态：${label}`,
          isGcpIssueStatus(res.detectedStatus) ? 'warning' : 'success'
        );
      }
    });
  }, []);

  // Real-time push listener when credentials/2FA are updated directly from the browser top HUD bar or other RPCs
  useEffect(() => {
    return onBackendEvent<AccountDto>('accountUpdated', (updated) => {
      if (!updated || !updated.id) return;
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
    });
  }, []);

  // Real-time step-by-step push status for UIA Google Auto-Login & OAuth Consent auto-pilot
  useEffect(() => {
    return onBackendEvent<OAuthAutoStatusEvent>('oauthAutoStatus', (ev) => {
      if (!ev || !ev.accountId) return;
      setOauthLiveStatus({
        accountId: ev.accountId,
        email: ev.email || '',
        message: ev.message || '',
        isWarning: ev.isWarning,
      });
      setBatchOAuthState((prev) =>
        prev && prev.running && prev.currentAccountId === ev.accountId
          ? {
              ...prev,
              liveMessage: ev.message || prev.liveMessage,
              isWarning: ev.isWarning,
            }
          : prev
      );
    });
  }, []);

  // Real-time step-by-step push status for headless Google Terms region detection
  useEffect(() => {
    return onBackendEvent<RegionAutoStatusEvent>('regionAutoStatus', (ev) => {
      if (!ev || !ev.accountId) return;
      setRegionLiveStatus({
        accountId: ev.accountId,
        email: ev.email || '',
        message: ev.message || '',
        isWarning: ev.isWarning,
      });
      setBatchRegionState((prev) =>
        prev && prev.running && prev.currentAccountId === ev.accountId
          ? {
              ...prev,
              liveMessage: ev.message || prev.liveMessage,
              isWarning: ev.isWarning,
            }
          : prev
      );
    });
  }, []);

  // Live 30s TOTP ticker + browser status polling — see useTotp hook

  // Platform counts across entire library
  const platformCounts = useMemo(() => {
    let google = 0;
    let chatgpt = 0;
    let claude = 0;
    let other = 0;
    let runningBrowsers = 0;
    for (const a of accounts) {
      const p = normalizePlatformClient(a.platform);
      if (p === 'chatgpt') chatgpt++;
      else if (p === 'claude') claude++;
      else if (p === 'other') other++;
      else google++;
      if (a.browserRunning) runningBrowsers++;
    }
    return {
      all: accounts.length,
      google,
      chatgpt,
      claude,
      other,
      runningBrowsers,
    };
  }, [accounts]);

  // Press '/' outside inputs to focus global search instantly
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === '/' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        const tag = (ev.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          ev.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Accounts scoped by current platform tab
  const platformScopedAccounts = useMemo(() => {
    if (platformFilter === 'all') return accounts;
    return accounts.filter((a) => normalizePlatformClient(a.platform) === platformFilter);
  }, [accounts, platformFilter]);

  // Dedicated Standalone Inventory Classification Counts (Mutually Exclusive: inStock + warming + selfUse + sold + offShelf === total!)
  const inventoryStats = useMemo(() => {
    let inStock = 0;
    let warming = 0;
    let selfUse = 0;
    let sold = 0;
    let offShelf = 0;
    let totalProfit = 0;

    for (const a of platformScopedAccounts) {
      const bucket = getAccountInventoryBucket(a);
      if (bucket === 'sold') {
        sold++;
        if (a.salePrice !== null && a.costPrice !== null) {
          totalProfit += a.salePrice - a.costPrice;
        }
      } else if (bucket === 'warming') {
        warming++;
      } else if (bucket === 'self_use') {
        selfUse++;
      } else if (bucket === 'off_shelf') {
        offShelf++;
      } else {
        inStock++;
      }
    }

    return {
      total: platformScopedAccounts.length,
      inStock,
      warming,
      selfUse,
      sold,
      offShelf,
      totalProfit: Number(totalProfit.toFixed(2)),
    };
  }, [platformScopedAccounts]);

  // Accounts scoped by Platform + Dedicated Inventory Classification (supports multi-select!)
  const inventoryScopedAccounts = useMemo(() => {
    if (inventoryFilter.length === 0) return platformScopedAccounts;
    return platformScopedAccounts.filter((a) => matchesInventoryFilter(a, inventoryFilter));
  }, [platformScopedAccounts, inventoryFilter]);

  // Merged Custom Colored Groups + Auto-discovered groupName / batchTag counts (scoped to Platform + Inventory!)
  const { groupListWithCounts, ungroupedCount, groupColorMap, mergedGroupDefs } = useMemo(() => {
    const savedGroups = settings.customGroups || [];
    const colorMap = new Map<string, string>();
    const orderedNames: string[] = [];

    savedGroups.forEach((g, i) => {
      const n = (g.name || '').trim();
      if (!n) return;
      if (!colorMap.has(n)) {
        colorMap.set(n, g.color || DEFAULT_COLOR_CYCLE[i % DEFAULT_COLOR_CYCLE.length]);
        orderedNames.push(n);
      }
    });

    for (const a of accounts) {
      const g = getEffectiveGroup(a);
      if (g && !colorMap.has(g)) {
        colorMap.set(g, DEFAULT_COLOR_CYCLE[orderedNames.length % DEFAULT_COLOR_CYCLE.length]);
        orderedNames.push(g);
      }
    }

    const counts = new Map<string, number>();
    const totalCounts = new Map<string, number>();
    let ungrouped = 0;
    for (const a of accounts) {
      const g = getEffectiveGroup(a);
      if (g) totalCounts.set(g, (totalCounts.get(g) || 0) + 1);
    }
    for (const a of inventoryScopedAccounts) {
      const g = getEffectiveGroup(a);
      if (!g) ungrouped++;
      else counts.set(g, (counts.get(g) || 0) + 1);
    }

    const list = orderedNames.map((name) => ({
      name,
      color: colorMap.get(name) || 'violet',
      count: counts.get(name) || 0,
      totalCount: totalCounts.get(name) || 0,
    }));

    const defs: AccountGroupDto[] = orderedNames.map((name) => ({
      name,
      color: colorMap.get(name) || 'violet',
    }));

    return {
      groupListWithCounts: list,
      ungroupedCount: ungrouped,
      groupColorMap: colorMap,
      mergedGroupDefs: defs,
    };
  }, [accounts, inventoryScopedAccounts, settings.customGroups]);

  const groupCountsRecord = useMemo(() => {
    const rec: Record<string, number> = {
      _ungrouped: ungroupedCount,
      __ungrouped__: ungroupedCount,
    };
    for (const g of groupListWithCounts) {
      rec[g.name] = g.count;
    }
    return rec;
  }, [groupListWithCounts, ungroupedCount]);

  const handleCleanEmptyGroups = async () => {
    try {
      const emptyNames = new Set(
        groupListWithCounts
          .filter((g) => (g.totalCount ?? g.count) === 0)
          .map((g) => g.name.toLowerCase())
      );
      const nextGroups = mergedGroupDefs.filter(
        (g) => !emptyNames.has(g.name.toLowerCase())
      );
      const res = await callRpc<{ customGroups: AccountGroupDto[] }>(
        'saveCustomGroups',
        { groups: nextGroups }
      );
      handleGroupsUpdated(res.customGroups || nextGroups);
      showToast(`已清理 ${emptyNames.size} 个无账号的空分组`, 'success');
    } catch (err: any) {
      showToast(err.message || '清理空分组失败', 'error');
    }
  };

  // Most frequent source/batchTag chips for 1-click selection in Quick Meta Modal
  const recentBatchTags = useMemo(() => {
    const freq = new Map<string, number>();
    for (const a of accounts) {
      const b = (a.batchTag || '').trim();
      if (!b) continue;
      freq.set(b, (freq.get(b) || 0) + 1);
    }
    return Array.from(freq.entries())
      .sort((x, y) => y[1] - x[1])
      .slice(0, 6)
      .map(([tag]) => tag);
  }, [accounts]);

  // Most frequent buyerInfo chips for 1-click selection in Export & Sale Modal / Account Drawer
  const recentBuyers = useMemo(() => {
    const freq = new Map<string, number>();
    for (const a of accounts) {
      const b = (a.buyerInfo || '').trim();
      if (!b) continue;
      freq.set(b, (freq.get(b) || 0) + 1);
    }
    return Array.from(freq.entries())
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8)
      .map(([tag]) => tag);
  }, [accounts]);

  // Secondary Security & Health counts scoped by Platform + Inventory + Group
  const attributeStats = useMemo(() => {
    const base =
      groupFilter.length === 0
        ? inventoryScopedAccounts
        : inventoryScopedAccounts.filter((a) => matchesGroupFilter(a, groupFilter));

    let unmodifiedSec = 0;
    let partialSec = 0;
    let securedSec = 0;
    let normalHealth = 0;
    let issueAccounts = 0;
    let banned = 0;
    let stolen = 0;
    let gameIssues = 0;
    let risk = 0;
    let under7dCount = 0;
    let over7dCount = 0;

    for (const a of base) {
      if (a.securityStatus === 'secured') securedSec++;
      else if (a.securityStatus === 'partial') partialSec++;
      else if (a.saleStatus !== 'sold') unmodifiedSec++;

      const hasIssue = isAccountIssueStatus(a.accountStatus);
      if (hasIssue) {
        issueAccounts++;
        if (a.accountStatus === 'banned') banned++;
        else if (a.accountStatus === 'stolen') stolen++;
        else if (a.accountStatus === 'game_issue') gameIssues++;
        else if (a.accountStatus === 'risk') risk++;
      } else {
        normalHealth++;
      }

      if (isAccountWarmingMature(a)) {
        over7dCount++;
      } else {
        under7dCount++;
      }
    }

    return {
      total: base.length,
      unmodifiedSec,
      partialSec,
      securedSec,
      normalHealth,
      issueAccounts,
      banned,
      stolen,
      gameIssues,
      risk,
      under7dCount,
      over7dCount,
    };
  }, [inventoryScopedAccounts, groupFilter]);

  // Merged Custom Subscriptions (from settings + auto-discovered from accounts)
  const mergedCustomSubscriptions = useMemo(() => {
    const list: SubscriptionPlanPreset[] = [...(settings.customSubscriptions || [])];
    const keySet = new Set(list.map((c) => c.key.toLowerCase()));
    const builtInKeys = new Set([
      'pixel_6m',
      'pixel_12m',
      'pixel_24m',
      'jio_18m',
      'student_12m',
      'ultra',
      'google_one',
      'none',
      '无',
      '无订阅',
    ]);

    accounts.forEach((a) => {
      const plan = (a.subscriptionPlan || '').trim();
      if (!plan) return;
      if (builtInKeys.has(plan.toLowerCase())) return;
      if (!keySet.has(plan.toLowerCase())) {
        keySet.add(plan.toLowerCase());
        const meta = getSubscriptionPlanMeta(plan, list);
        if (meta && meta.isCustom) {
          list.push(meta);
        }
      }
    });

    return list;
  }, [settings.customSubscriptions, accounts]);

  const { subscriptionCounts, customSubscriptionOptions } = useMemo(() => {
    let totalWithSub = 0;
    let pixelCount = 0;
    let jioCount = 0;
    let studentCount = 0;
    let ultraCount = 0;
    let googleOneCount = 0;
    let noSubCount = 0;

    const customFreq = new Map<string, number>();

    for (const a of inventoryScopedAccounts) {
      const plan = (a.subscriptionPlan || '').trim();
      if (!plan || plan === 'none' || plan === '无' || plan === '无订阅') {
        noSubCount++;
        continue;
      }
      totalWithSub++;
      const meta = getSubscriptionPlanMeta(plan, mergedCustomSubscriptions);
      const key = meta?.key || '';
      const lower = plan.toLowerCase();

      if (key.startsWith('pixel_') || lower.includes('pixel')) pixelCount++;
      else if (key === 'jio_18m' || lower.includes('jio')) jioCount++;
      else if (key === 'student_12m' || lower.includes('学生') || lower.includes('student')) studentCount++;
      else if (key === 'ultra' || lower.includes('ultra')) ultraCount++;
      else if (key === 'google_one' || lower.includes('one')) googleOneCount++;

      if (meta?.isCustom) {
        const kLow = meta.key.toLowerCase();
        customFreq.set(kLow, (customFreq.get(kLow) || 0) + 1);
        if (meta.label && meta.label.toLowerCase() !== kLow) {
          customFreq.set(meta.label.toLowerCase(), (customFreq.get(meta.label.toLowerCase()) || 0) + 1);
        }
      }
    }

    const customOptions = mergedCustomSubscriptions.map((c) => ({
      key: c.key,
      label: c.label,
      shortLabel: c.shortLabel || c.key,
      icon: c.icon || '⭐',
      count:
        customFreq.get(c.key.toLowerCase()) ||
        customFreq.get(c.label.toLowerCase()) ||
        0,
    }));

    return {
      subscriptionCounts: {
        totalWithSub,
        pixelCount,
        jioCount,
        studentCount,
        ultraCount,
        googleOneCount,
        noSubCount,
      },
      customSubscriptionOptions: customOptions,
    };
  }, [inventoryScopedAccounts, mergedCustomSubscriptions]);

  const existingProxies = useMemo(() => {
    const set = new Set<string>();
    accounts.forEach((a) => {
      if (a.browserProxy && a.browserProxy.trim()) {
        set.add(a.browserProxy.trim());
      }
    });
    return Array.from(set);
  }, [accounts]);

  // Final filtered & sorted account list (100% Orthogonal Hierarchy!)
  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    const nowMs = now.getTime();
    const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const matched = inventoryScopedAccounts.filter((a) => {
      // 1. Running Browser filter
      if (runningOnly && !a.browserRunning) return false;

      // 2. Group filter (multi-select)
      if (!matchesGroupFilter(a, groupFilter)) return false;

      // 3. Security Hygiene filter (multi-select)
      if (!matchesSecurityFilter(a, securityFilter)) return false;

      // 4. Account Health / Issue filter (multi-select)
      if (!matchesHealthFilter(a, healthFilter)) return false;

      // 5. Stock-in / Warming Time (createdAt) filter (7 days regular, 30 days / 1 month for 扫码养号)
      if (timeFilter !== 'all') {
        const createdMs = parseAccountTimestampMs(a.createdAt);
        if (!createdMs) return false;
        const mature = isAccountWarmingMature(a);
        if ((timeFilter === 'under_7d' || timeFilter === '7d') && mature) return false;
        if (timeFilter === 'over_7d' && !mature) return false;
        const ageDays = getStockInAgeDays(a.createdAt);
        if (timeFilter === 'today' && ageDays !== 0) return false;
        if (timeFilter === '3d' && ageDays > 3) return false;
        if (timeFilter === '30d' && ageDays > 30) return false;
        if (timeFilter === 'older_30d' && ageDays < 30) return false;
      }

      // 6. Google AI/Cloud Capability Filter (multi-select)
      if (!matchesGoogleCapFilter(a, googleCapFilter)) return false;

      // 7. ChatGPT / Claude Capability Filter (multi-select)
      if (!matchesChatGptCapFilter(a, chatGptCapFilter)) return false;

      // 7.5 Account Subscription Plan Filter (multi-select)
      if (!matchesSubscriptionFilter(a, subscriptionFilter, mergedCustomSubscriptions)) return false;

      // 8. Instant global search
      if (q) {
        const hay = [
          a.email,
          a.accountTitle,
          a.groupName,
          a.batchTag,
          a.platform,
          a.recoveryEmail,
          a.regYear,
          a.region,
          a.tags,
          a.notes,
          a.accountStatus,
          a.gameTags,
          a.issueNotes,
          a.openaiPlan,
          a.openaiNotes,
          a.subscriptionPlan,
          a.rtTier,
          a.gcpProjectId,
          a.gcpNotes,
          a.buyerInfo,
          a.saleNotes,
          a.browserProxy,
          a.createdAt,
          a.costPrice !== null ? String(a.costPrice) : '',
          a.salePrice !== null ? String(a.salePrice) : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return sortAccounts(matched, sortBy, mergedCustomSubscriptions);
  }, [
    inventoryScopedAccounts,
    runningOnly,
    groupFilter,
    securityFilter,
    healthFilter,
    timeFilter,
    subscriptionFilter,
    mergedCustomSubscriptions,
    sortBy,
    googleCapFilter,
    chatGptCapFilter,
    searchQuery,
  ]);

  // Selection hook (depends on filteredAccounts)
  const {
    selectedIds,
    setSelectedIds,
    lastClickedIdRef,
    toggleSelectOne,
    toggleSelectAllVisible,
    invertVisibleSelection,
    selectFirstNVisible,
  } = useSelection(filteredAccounts);


  const handleQuickChangeSaleStatus = async (
    acc: AccountDto,
    nextSaleStatus: 'in_stock' | 'warming' | 'self_use' | 'disabled'
  ) => {
    try {
      const patch: Record<string, string> = { saleStatus: nextSaleStatus };
      await callRpc('batchUpdateFields', { ids: [acc.id], ...patch });
      await reloadAccounts();
      const label =
        nextSaleStatus === 'in_stock'
          ? '待售库存'
          : nextSaleStatus === 'warming'
          ? '风控养号'
          : nextSaleStatus === 'self_use'
          ? '自用留存'
          : '已下架(不可售)';
      showToast(`已将 ${acc.email} 的库存状态切换为：${label}`);
    } catch (err: any) {
      showToast(err.message || '切换库存状态失败', 'error');
    }
  };

  const activeHelperAccount = useMemo(
    () =>
      activeBrowserAccountId !== null
        ? accounts.find((a) => a.id === activeBrowserAccountId) || null
        : null,
    [accounts, activeBrowserAccountId]
  );

  const liveEditingAccount = useMemo(
    () =>
      editingAccount
        ? accounts.find((a) => a.id === editingAccount.id) || editingAccount
        : null,
    [accounts, editingAccount]
  );

  const quickCredAccount = useMemo(
    () =>
      quickCredAccountId !== null
        ? accounts.find((a) => a.id === quickCredAccountId) || null
        : null,
    [accounts, quickCredAccountId]
  );

  const quickOAuthAccount = useMemo(
    () => (quickOAuthId !== null ? accounts.find((a) => a.id === quickOAuthId) || null : null),
    [accounts, quickOAuthId]
  );

  const editingStatusAccount = useMemo(
    () =>
      editingStatusAccountId !== null
        ? accounts.find((a) => a.id === editingStatusAccountId) || null
        : null,
    [accounts, editingStatusAccountId]
  );

  const editingMetaAccount = useMemo(
    () =>
      editingMetaAccountId !== null
        ? accounts.find((a) => a.id === editingMetaAccountId) || null
        : null,
    [accounts, editingMetaAccountId]
  );

  const openQuickCred = (acc: AccountDto, focus: QuickFocusField = 'password') => {
    setQuickCredAccountId(acc.id);
    setQuickCredFocus(focus);
    setQuickCredOpen(true);
  };

  const openQuickMetaEditor = (acc: AccountDto) => {
    setEditingMetaAccountId(acc.id);
    setMetaDraft({
      batchTag: acc.batchTag || '',
      costPrice:
        acc.costPrice !== null && acc.costPrice !== undefined ? String(acc.costPrice) : '',
      salePrice:
        acc.salePrice !== null && acc.salePrice !== undefined ? String(acc.salePrice) : '',
      notes: acc.notes || '',
      createdAt: acc.createdAt || '',
    });
  };

  const handleSaveQuickMeta = async () => {
    if (!editingMetaAccount) return;
    setSavingMeta(true);
    try {
      const trimmedCost = metaDraft.costPrice.trim();
      const parsedCost = trimmedCost !== '' ? Number(trimmedCost) : null;
      const validCost = parsedCost !== null && !Number.isNaN(parsedCost) ? parsedCost : null;

      const trimmedSale = metaDraft.salePrice.trim();
      const parsedSale = trimmedSale !== '' ? Number(trimmedSale) : null;
      const validSale = parsedSale !== null && !Number.isNaN(parsedSale) ? parsedSale : null;

      const updated = await callRpc<AccountDto>('quickUpdateAccountMeta', {
        id: editingMetaAccount.id,
        batchTag: metaDraft.batchTag.trim(),
        notes: metaDraft.notes.trim(),
        costPrice: validCost,
        clearCostPrice: validCost === null,
        salePrice: validSale,
        clearSalePrice: validSale === null,
        createdAt: metaDraft.createdAt.trim(),
      });
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
      setEditingMetaAccountId(null);
      showToast('已保存来源、价格与备注', 'success');
    } catch (err: any) {
      showToast(err.message || '保存来源/价格/备注失败', 'error');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveQuickSubscription = async (accountId: number, plan: string) => {
    const trimmed = plan.trim();
    await callRpc('batchUpdateFields', {
      ids: [accountId],
      subscriptionPlan: trimmed,
    });
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === accountId
          ? { ...a, subscriptionPlan: trimmed, updatedAt: formatLocalDateTime() }
          : a
      )
    );
    if (quickSubAccount && quickSubAccount.id === accountId) {
      setQuickSubAccount((prev) => (prev ? { ...prev, subscriptionPlan: trimmed } : null));
    }
    void refreshLiveStatusRef.current();
  };

  const handleGroupsUpdated = (
    nextCustomGroups: AccountGroupDto[],
    nextAccounts?: AccountDto[]
  ) => {
    setSettings((prev) => ({ ...prev, customGroups: nextCustomGroups }));
    if (nextAccounts) {
      setAccounts(nextAccounts);
    }
    if (groupFilter.length > 0) {
      const validNames = new Set(nextCustomGroups.map((g) => g.name));
      setGroupFilter((prev) =>
        prev.filter((name) => name === '_ungrouped' || name === '__ungrouped__' || validNames.has(name))
      );
    }
  };

  const openAssignGroupForOne = (acc: AccountDto) => {
    setGroupModalMode('assign');
    setGroupAssignTargetIds([acc.id]);
    setGroupAssignLabel(`${acc.accountTitle ? `${acc.accountTitle} · ` : ''}${acc.email}`);
    setGroupAssignCurrent(getEffectiveGroup(acc));
    setGroupModalOpen(true);
  };

  const openAssignGroupForSelected = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setGroupModalMode('assign');
    setGroupAssignTargetIds(ids);
    setGroupAssignLabel(`批量归组：已选 ${ids.length} 个账号`);
    setGroupAssignCurrent('');
    setGroupModalOpen(true);
  };

  const handleAssignGroupCommit = async (targetGroupName: string) => {
    if (groupAssignTargetIds.length === 0) return;
    await callRpc('batchUpdateFields', {
      ids: groupAssignTargetIds,
      groupName: targetGroupName,
    });
    await reloadAccounts();
    showToast(
      targetGroupName && isScanQrWarmingGroup(targetGroupName)
        ? `已将 ${groupAssignTargetIds.length} 个账号归入「${targetGroupName}」：已自动设为自用/养号+风控状态，并统一重置 1 个月(30天)养号计时`
        : targetGroupName
        ? `已将 ${groupAssignTargetIds.length} 个账号归入「${targetGroupName}」`
        : `已将 ${groupAssignTargetIds.length} 个账号移回「未分组」`,
      'success'
    );
  };

  const handleInstantPaste2faAndCopyCode = async (acc: AccountDto) => {
    try {
      const clipRes = await callRpc<{ text: string }>('getClipboardText');
      const clip = (clipRes.text || '').trim();
      if (!clip) {
        openQuickCred(acc, 'twoFaSecret');
        return;
      }
      const inspect = await callRpc<TotpPreviewResult>('previewTotp', { secret: clip });
      if (!inspect.isValid) {
        openQuickCred(acc, 'twoFaSecret');
        showToast('剪贴板暂不是合法 2FA 密钥，已打开极速修改窗', 'warning');
        return;
      }
      const updated = await callRpc<AccountDto>('quickUpdateCredentials', {
        id: acc.id,
        twoFaSecret: clip,
        changeNote: '一键粘贴换绑2FA',
      });
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
      const code = updated.currentTotp;
      if (code) {
        await copyToClipboard(code);
      }
      showToast(`新 2FA 已保存并已复制验证码 ${code}`, 'success');
    } catch (err: any) {
      showToast(err.message || '换绑 2FA 失败', 'error');
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockInput) return;
    setUnlocking(true);
    try {
      const res = await callRpc<{
        unlocked: boolean;
        settings: AppSettingsDto;
        accounts: AccountDto[];
        totpRemainingSeconds: number;
      }>('unlockMasterPassword', { password: unlockInput });

      if (res.unlocked) {
        setSettings(res.settings);
        setAccounts(res.accounts);
        setTotpRemaining(res.totpRemainingSeconds || 30);
        setUnlockInput('');
      } else {
        showToast('主密码错误，请重试', 'error');
      }
    } catch (err: any) {
      showToast(err.message || '解锁失败', 'error');
    } finally {
      setUnlocking(false);
    }
  };

  const handleCopyTotp = async (acc: AccountDto) => {
    if (!acc.currentTotp) return;
    await copyToClipboard(acc.currentTotp);
    showToast(`已复制 2FA 验证码: ${acc.currentTotp}`);
  };

  const handleLaunchWarmupBrowser = async (acc: AccountDto) => {
    try {
      const res = await callRpc<{
        launched: boolean;
        realtimeGcpSync?: boolean;
        launchInfo: BrowserLaunchResult;
      }>('launchAccountBrowser', {
        accountId: acc.id,
        useClipboardUrl: false,
      });

      if (res.launchInfo?.updatedAccount) {
        const updated = { ...res.launchInfo.updatedAccount, browserRunning: true };
        setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
      }
      setActiveBrowserAccountId(acc.id);
      const normP = normalizePlatformClient(acc.platform);
      const isNonGoogle = normP === 'chatgpt' || normP === 'claude';
      const gcpHint =
        !isNonGoogle && settings.autoCheckGcpOnWarmup !== false
          ? ' · 关窗后自动同步 GCP'
          : '';
      showToast(
        `🛡️ 已启动 ${acc.email} 的纯净隔离浏览器 (${res.launchInfo.proxyUsed})${gcpHint}`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || '启动隔离浏览器失败', 'error');
    }
  };

  const handleOpenAppealModal = (acc?: AccountDto | null) => {
    setAppealTargetAccount(acc || null);
    setAppealModalOpen(true);
  };

  const handleLaunchAccountBrowserWithUrl = async (acc: AccountDto, url: string) => {
    if (isMobileEnvironment) {
      showToast('请在电脑端点击「去验证」启动独立指纹浏览器获取实时 Google 验证页面', 'warning');
      return;
    }

    // Intercept static g.co/verifyaccount requests and resolve Google's live per-session validation_url (continue?plt=...)
    if (url === 'https://g.co/verifyaccount') {
      try {
        showToast(`正在为 ${acc.email} 实时拉取 Google 验证直连通道...`, 'success');
        const res = await callRpc<{
          launched: boolean;
          status: 'live_validation_url' | 'already_verified' | 'security_checkup' | 'no_rt_fallback' | 'banned' | string;
          targetUrl: string;
          message: string;
          updatedAccount?: AccountDto;
        }>('launchVerifyAccount', { accountId: acc.id });

        if (res.updatedAccount) {
          const updated = {
            ...res.updatedAccount,
            browserRunning: res.launched ? true : res.updatedAccount.browserRunning,
          };
          setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
          void refreshLiveStatusRef.current();
        }
        if (res.launched) {
          setActiveBrowserAccountId(acc.id);
        }
        showToast(
          res.message || '已完成验证通道处理',
          res.status === 'live_validation_url' || res.status === 'already_verified'
            ? 'success'
            : 'warning'
        );
      } catch (err: any) {
        showToast(err.message || '实时获取验证链接失败', 'error');
      }
      return;
    }

    try {
      const res = await callRpc<{
        launched: boolean;
        realtimeGcpSync?: boolean;
        launchInfo: BrowserLaunchResult;
      }>('launchAccountBrowser', {
        accountId: acc.id,
        targetUrl: url,
        useClipboardUrl: false,
      });

      if (res.launchInfo?.updatedAccount) {
        const updated = { ...res.launchInfo.updatedAccount, browserRunning: true };
        setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
        void refreshLiveStatusRef.current();
      }
      setActiveBrowserAccountId(acc.id);
      const isVerify = /verifyaccount|security-checkup/i.test(url);
      showToast(
        isVerify
          ? `📱 已在 ${acc.email} 专属隔离浏览器直达 Google 验证/安全页 (已加载 Cookie)`
          : `🛡️ 已在 ${acc.email} 专属隔离浏览器直达官方申诉页 (已加载 Cookie 免登)`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || '启动隔离浏览器打开网页失败', 'error');
    }
  };

  const handleOpenExternalUrl = async (url: string) => {
    try {
      await callRpc('openExternalUrl', { url });
    } catch {
      window.open(url, '_blank');
    }
  };

  const handleBatchRegenerateFingerprints = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `确定要为选中的 ${ids.length} 个账号重新生成全新的防关联隔离环境参数（Seed / 时区 / 视口）吗？`
      )
    ) {
      return;
    }
    try {
      const res = await callRpc<{ updatedCount: number; accounts: AccountDto[] }>(
        'batchRegenerateFingerprints',
        { ids }
      );
      if (res.accounts) setAccounts(res.accounts);
      showToast(`🎲 已为 ${res.updatedCount} 个账号生成全新独立隔离指纹！`, 'success');
    } catch (err: any) {
      showToast(err.message || '批量更换指纹失败', 'error');
    }
  };

  const handleCancelQuickOAuth = async (targetAccountId?: number) => {
    oauthReqSeqRef.current += 1;
    const cancelId = targetAccountId ?? quickOAuthId ?? 0;
    setQuickOAuthId(null);
    setOauthLiveStatus((prev) => (prev && (!cancelId || prev.accountId === cancelId) ? null : prev));
    try {
      await callRpc('cancelBuiltInOAuth', { accountId: cancelId });
    } catch {
      // ignore
    }
    showToast('⏹ 已中断 OAuth 授权等待，现在可直接操作其他账号', 'warning');
  };

  const handleOneClickExtractRtAndCheck = async (acc: AccountDto) => {
    if (batchOAuthState?.running) {
      showToast('当前正在执行批量自动取 RT，请先等待完成或停止批量任务', 'warning');
      return;
    }

    const reqSeq = ++oauthReqSeqRef.current;
    const hadPreviousPending = quickOAuthId !== null && quickOAuthId !== acc.id;

    if (quickOAuthId !== null) {
      try {
        await callRpc('cancelBuiltInOAuth', { accountId: 0 });
      } catch {
        // ignore
      }
    }

    setQuickOAuthId(acc.id);
    setOauthLiveStatus({
      accountId: acc.id,
      email: acc.email,
      message: '🕶 正在后台静默登录并获取 RT（不控制鼠标）...',
    });
    setActiveBrowserAccountId(acc.id);
    showToast(
      hadPreviousPending
        ? `⚡ 已中止上一等待，正为 ${acc.email} 启动后台静默登录并提取 RT JSON（不控制鼠标）...`
        : `🕶 已为 ${acc.email} 启动后台静默登录、2FA 与授权提取 RT（不控制鼠标，遇扫码/手机验证自动提示手动完成）`,
      'success'
    );
    try {
      const res = await callRpc<BuiltInOAuthResult>('startBuiltInOAuth', {
        accountId: acc.id,
        clientId: '',
        clientSecret: '',
        scopes: '',
        autoLogin: true,
        closeBrowserOnSuccess: false,
        fallbackToVisibleOnManual: true,
      });
      if (oauthReqSeqRef.current !== reqSeq) return;
      if (res.success && res.updatedAccount) {
        setAccounts((prev) =>
          prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
        );
        const gcpLabel =
          GCP_STATUS_MAP[res.updatedAccount.gcpStatus]?.label || res.updatedAccount.gcpStatus;
        const isBanned =
          res.updatedAccount.rtStatus === 'banned' ||
          isGcpIssueStatus(res.updatedAccount.gcpStatus);
        showToast(
          `✅ ${acc.email} 已全自动获取完整 RT JSON 并完成实测：${gcpLabel}`,
          isBanned ? 'warning' : 'success'
        );
      } else if (res.canceled) {
        showToast(res.errorMessage || '已中断 OAuth 授权等待', 'warning');
      } else {
        showToast(res.errorMessage || 'OAuth 授权未完成或已超时', 'warning');
      }
    } catch (err: any) {
      if (oauthReqSeqRef.current === reqSeq) {
        showToast(err.message || '一键提取反重力 RT 失败', 'error');
      }
    } finally {
      if (oauthReqSeqRef.current === reqSeq) {
        setQuickOAuthId(null);
        setOauthLiveStatus((prev) => (prev?.accountId === acc.id ? null : prev));
      }
    }
  };

  const handleQuickSyncLocalAntigravity = async () => {
    if (syncingLocalRt) return;
    setSyncingLocalRt(true);
    try {
      const res = await callRpc<{ canceled: boolean; result?: RtBatchImportResult }>(
        'syncFromLocalAntigravityTools',
        { pickFolder: false }
      );
      if (!res.canceled && res.result) {
        await reloadAccounts();
        const r = res.result;
        showToast(
          `⚡ 已从反重力目录同步匹配 ${r.matchedCount} 个账号 RT${
            r.unmatchedCount > 0 ? `（未在库中 ${r.unmatchedCount} 个）` : ''
          }，后台正自动实测 200/403 状态...`,
          r.matchedCount > 0 ? 'success' : 'warning'
        );
      }
    } catch (err: any) {
      showToast(err.message || '同步本机反重力 RT 失败', 'error');
    } finally {
      setSyncingLocalRt(false);
    }
  };

  const handleCheckSingleGcp = async (acc: AccountDto) => {
    if (acc.gcpChecking || manualCheckingGcpIds.has(acc.id)) return;
    setManualCheckingGcpIds((prev) => new Set(prev).add(acc.id));
    try {
      const res = await callRpc<GcpInspectResult>('inspectAccountGcp', {
        accountId: acc.id,
      });
      if (res.updatedAccount) {
        setAccounts((prev) =>
          prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
        );
      }
      if (res.success && res.updatedAccount) {
        const label = GCP_STATUS_MAP[res.detectedStatus]?.label || res.detectedStatus;
        showToast(
          `☁️ ${acc.email} 状态已更新：${label}`,
          isGcpIssueStatus(res.detectedStatus) ? 'warning' : 'success'
        );
      } else {
        showToast(res.errorMessage || '未能获取 GCP 状态', 'warning');
      }
    } catch (err: any) {
      showToast(err.message || '检测 GCP 状态失败', 'error');
    } finally {
      setManualCheckingGcpIds((prev) => {
        const next = new Set(prev);
        next.delete(acc.id);
        return next;
      });
    }
  };

  const handleCheckSingleOpenAi = async (acc: AccountDto) => {
    if (checkingOpenAiIds.has(acc.id)) return;
    setCheckingOpenAiIds((prev) => new Set(prev).add(acc.id));
    try {
      const res = await callRpc<OpenAiInspectResult>('inspectOpenAiAccount', {
        accountId: acc.id,
      });
      if (res.updatedAccount) {
        setAccounts((prev) =>
          prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
        );
      }
      if (res.isValid) {
        const planLbl = OPENAI_PLAN_MAP[res.detectedPlan]?.label || res.detectedPlan;
        showToast(
          `🤖 ${acc.email} 测活通过：${planLbl}${res.apiStatusNote ? ` · ${res.apiStatusNote}` : ''}`,
          'success'
        );
      } else {
        showToast(res.errorMessage || 'OpenAI 凭证校验未通过', 'warning');
      }
    } catch (err: any) {
      showToast(err.message || '检测 ChatGPT/OpenAI 凭证失败', 'error');
    } finally {
      setCheckingOpenAiIds((prev) => {
        const next = new Set(prev);
        next.delete(acc.id);
        return next;
      });
    }
  };

  const handleCheckAllEligibleGcp = async () => {
    if (batchCheckingGcp) return;
    const eligibleCount = accounts.filter(
      (a) =>
        normalizePlatformClient(a.platform) !== 'chatgpt' &&
        Boolean(a.rtToken || a.rtJson || a.browserProfileExists)
    ).length;
    if (eligibleCount === 0) {
      showToast('当前还没有已开启过浏览器或已录入 RT 的 Google 账号可检测', 'warning');
      return;
    }
    setBatchCheckingGcp(true);
    showToast(`开始后台自动检测 ${eligibleCount} 个 Google 账号的 GCP 与 403 状态...`, 'success');
    try {
      const res = await callRpc<BatchGcpInspectResult>('inspectAllEligibleGcp');
      await reloadAccounts();
      const skipMsg = res.loginRequiredCount > 0 ? `，未登录跳过 ${res.loginRequiredCount} 个` : '';
      const timeoutMsg = (res.timeoutCount ?? 0) > 0 ? `，超时 ${res.timeoutCount} 个 (已保留原状态)` : '';
      const failMsg = res.failedCount > 0 ? `，失败 ${res.failedCount} 个` : '';
      showToast(
        `GCP 检测完成：成功同步 ${res.successCount} 个${skipMsg}${timeoutMsg}${failMsg}`,
        res.successCount > 0 ? 'success' : 'warning'
      );
    } catch (err: any) {
      showToast(err.message || '一键检测 GCP 状态失败', 'error');
    } finally {
      setBatchCheckingGcp(false);
    }
  };

  const handleBatchCheckGcp = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || batchCheckingGcp) return;
    setBatchCheckingGcp(true);
    showToast(`开始后台依次检测 ${ids.length} 个账号的 GCP 状态...`, 'success');
    try {
      const res = await callRpc<BatchGcpInspectResult>('batchInspectGcp', {
        accountIds: ids,
      });
      await reloadAccounts();
      const parts = [`成功同步 ${res.successCount} 个`];
      if (res.timeoutCount) parts.push(`超时 ${res.timeoutCount} 个`);
      if (res.loginRequiredCount) parts.push(`未登录跳过 ${res.loginRequiredCount} 个`);
      if (res.failedCount) parts.push(`失败 ${res.failedCount} 个`);
      showToast(
        `GCP 批量检测完成：${parts.join('，')}`,
        res.successCount > 0 ? 'success' : 'warning'
      );
    } catch (err: any) {
      showToast(err.message || '批量检测 GCP 失败', 'error');
    } finally {
      setBatchCheckingGcp(false);
    }
  };

  const handleQuickOAuthLaunch = async (acc: AccountDto) => {
    try {
      const res = await callRpc<{
        launched: boolean;
        needsUrlInput: boolean;
        launchInfo?: BrowserLaunchResult;
      }>('launchAccountBrowser', {
        accountId: acc.id,
        useClipboardUrl: true,
      });

      if (res.needsUrlInput) {
        setBrowserModalAccount(acc);
        setBrowserModalTab('external_oauth');
        setBrowserModalOpen(true);
        return;
      }

      if (res.launchInfo?.updatedAccount) {
        const updated = { ...res.launchInfo.updatedAccount, browserRunning: true };
        setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
      }
      setActiveBrowserAccountId(acc.id);
      showToast(`已在 ${acc.email} 的隔离浏览器打开剪贴板 OAuth 授权链接！`, 'success');
    } catch (err: any) {
      showToast(err.message || '打开 OAuth 链接失败', 'error');
    }
  };

  const openBrowserModal = (
    acc: AccountDto,
    tab: 'external_oauth' | 'builtin_oauth' | 'env_config' = 'external_oauth'
  ) => {
    setBrowserModalAccount(acc);
    setBrowserModalTab(tab);
    setBrowserModalOpen(true);
  };

  const handleQuickMarkSecured = async (acc: AccountDto) => {
    try {
      const updated = await callRpc<AccountDto>('quickUpdateSecurity', {
        id: acc.id,
        securityStatus: 'secured',
        secPwdChanged: true,
        secRecoveryChanged: true,
        sec2faReset: true,
        secDevicesCleared: true,
      });
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
      showToast(`已标记 ${acc.email} 为「已改安全」`);
    } catch (err: any) {
      showToast(err.message || '更新状态失败', 'error');
    }
  };

  const selectedAccountsList = useMemo(
    () => accounts.filter((a) => selectedIds.has(a.id)),
    [accounts, selectedIds]
  );

  const selectedFinancialStats = useMemo(() => {
    let totalCost = 0;
    let totalSale = 0;
    for (const a of selectedAccountsList) {
      if (a.costPrice !== null && a.costPrice !== undefined) totalCost += a.costPrice;
      if (a.salePrice !== null && a.salePrice !== undefined) totalSale += a.salePrice;
    }
    return {
      totalCost: Number(totalCost.toFixed(2)),
      totalSale: Number(totalSale.toFixed(2)),
    };
  }, [selectedAccountsList]);

  const filteredFinancialStats = useMemo(() => {
    let totalCost = 0;
    let totalSale = 0;
    for (const a of filteredAccounts) {
      if (a.costPrice !== null && a.costPrice !== undefined) totalCost += a.costPrice;
      if (a.salePrice !== null && a.salePrice !== undefined) totalSale += a.salePrice;
    }
    return {
      totalCost: Number(totalCost.toFixed(2)),
      totalSale: Number(totalSale.toFixed(2)),
    };
  }, [filteredAccounts]);

  const topRecoveryEmails = useMemo(() => {
    const pinnedLower = PINNED_RECOVERY_EMAIL.toLowerCase();
    const freq = new Map<string, number>();
    for (const a of accounts) {
      const r = (a.recoveryEmail || '').trim().toLowerCase();
      if (!r || !r.includes('@') || r === pinnedLower) continue;
      freq.set(r, (freq.get(r) || 0) + (a.secRecoveryChanged ? 3 : 1));
    }
    const others = Array.from(freq.entries())
      .sort((x, y) => y[1] - x[1])
      .slice(0, 3)
      .map(([em]) => em);
    return [PINNED_RECOVERY_EMAIL, ...others];
  }, [accounts]);

  const handleOpenBatchEditWorkbench = () => {
    if (selectedIds.size === 0) {
      if (filteredAccounts.length === 0) {
        showToast('当前列表没有可批量修改的账号', 'warning');
        return;
      }
      setSelectedIds(new Set(filteredAccounts.map((a) => a.id)));
      showToast(`已自动全选当前列表的 ${filteredAccounts.length} 个账号进行批量修改`, 'success');
    }
    setBatchEditOpen(true);
  };

  const handleBatchUpdateAdvancedSubmit = async (req: AdvancedBatchUpdateRequest) => {
    const res = await callRpc<{ updatedCount: number; accounts?: AccountDto[] }>(
      'batchUpdateAdvanced',
      req as any
    );
    if (res.accounts) {
      setAccounts(res.accounts);
    } else {
      await reloadAccounts();
    }
    setBatchEditOpen(false);
    showToast(`✅ 已成功批量修改 ${res.updatedCount} 个账号！`, 'success');
  };

  const handleBatchCopySelectedStrings = async () => {
    if (selectedAccountsList.length === 0) return;
    const tmpl = settings.defaultExportTemplate || '{email}----{password}----{twoFaSecret}';
    const text = selectedAccountsList.map((a) => formatAccountLine(a, tmpl)).join('\n');
    await copyToClipboard(text);
    showToast(`📋 已复制 ${selectedAccountsList.length} 个选中账号的导出文本串`, 'success');
  };

  const handleSkipCurrentBatchOAuth = async () => {
    if (!batchOAuthState?.running) return;
    batchOAuthSkipRef.current = true;
    const targetId = batchOAuthState.currentAccountId ?? 0;
    try {
      await callRpc('cancelBuiltInOAuth', { accountId: targetId });
    } catch {
      // ignore
    }
    showToast(`⏭ 已跳过 ${batchOAuthState.currentEmail}`, 'warning');
  };

  const handleStopBatchOAuth = async () => {
    if (!batchOAuthState?.running) return;
    batchOAuthAbortRef.current = true;
    try {
      await callRpc('cancelBuiltInOAuth', { accountId: 0 });
    } catch {
      // ignore
    }
    showToast('⏹ 正在停止批量自动取 RT...', 'warning');
  };

  const handleBatchAutoExtractRt = async () => {
    if (batchOAuthState?.running) return;
    const targets = selectedAccountsList.filter(
      (a) => !a.platform || a.platform.toLowerCase() === 'google'
    );
    if (targets.length === 0) {
      showToast('请先勾选至少 1 个 Google 账号再执行批量自动取 RT', 'warning');
      return;
    }

    if (quickOAuthId !== null) {
      try {
        await callRpc('cancelBuiltInOAuth', { accountId: 0 });
      } catch {
        // ignore
      }
      setQuickOAuthId(null);
    }

    batchOAuthAbortRef.current = false;
    batchOAuthSkipRef.current = false;
    let succeeded = 0;
    let failed = 0;
    let skipped = 0;

    setBatchOAuthState({
      running: true,
      total: targets.length,
      currentIndex: 1,
      currentAccountId: targets[0].id,
      currentEmail: targets[0].email,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      liveMessage: '🕶 正在启动后台静默批量登录与提取 RT（不控制鼠标）...',
    });

    try {
      for (let i = 0; i < targets.length; i++) {
        if (batchOAuthAbortRef.current) break;

        const acc = targets[i];
        batchOAuthSkipRef.current = false;
        setQuickOAuthId(acc.id);
        setActiveBrowserAccountId(acc.id);
        setOauthLiveStatus({
          accountId: acc.id,
          email: acc.email,
          message: '🕶 正在后台静默登录并提取 RT（不控制鼠标）...',
        });
        setBatchOAuthState({
          running: true,
          total: targets.length,
          currentIndex: i + 1,
          currentAccountId: acc.id,
          currentEmail: acc.email,
          succeeded,
          failed,
          skipped,
          liveMessage: '🕶 正在后台静默登录并提取 RT（不控制鼠标）...',
        });

        try {
          const res = await callRpc<BuiltInOAuthResult>('startBuiltInOAuth', {
            accountId: acc.id,
            clientId: '',
            clientSecret: '',
            scopes: '',
            autoLogin: true,
            closeBrowserOnSuccess: true,
            fallbackToVisibleOnManual: false,
          });

          if (res.success && res.updatedAccount) {
            succeeded++;
            setAccounts((prev) =>
              prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
            );
          } else if (res.canceled && batchOAuthAbortRef.current) {
            break;
          } else if (res.canceled && batchOAuthSkipRef.current) {
            skipped++;
          } else {
            failed++;
            if (res.errorMessage) {
              showToast(`${acc.email}: ${res.errorMessage}`, 'warning');
            }
          }
        } catch (err: any) {
          if (batchOAuthAbortRef.current) break;
          failed++;
          showToast(`${acc.email}: ${err?.message || '自动取 RT 异常'}`, 'warning');
        }

        if (batchOAuthAbortRef.current) break;

        setBatchOAuthState({
          running: true,
          total: targets.length,
          currentIndex: i + 1,
          currentAccountId: acc.id,
          currentEmail: acc.email,
          succeeded,
          failed,
          skipped,
          liveMessage: '⏳ 准备处理下一个账号...',
        });

        if (i + 1 < targets.length) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    } finally {
      setQuickOAuthId(null);
      setOauthLiveStatus(null);
      setBatchOAuthState(null);
      showToast(
        `${batchOAuthAbortRef.current ? '⏹ 批量自动取 RT 已停止' : '⚡ 批量自动取 RT 完成'}：成功 ${succeeded}，失败 ${failed}，跳过 ${skipped}`,
        failed > 0 ? 'warning' : 'success'
      );
    }
  };

  const handleCancelFetchRegion = async (targetAccountId?: number) => {
    regionReqSeqRef.current += 1;
    const cancelId = targetAccountId ?? fetchingRegionId ?? 0;
    setFetchingRegionId(null);
    setRegionLiveStatus((prev) => (prev && (!cancelId || prev.accountId === cancelId) ? null : prev));
    try {
      await callRpc('cancelFetchAccountRegion', { accountId: cancelId });
    } catch {
      // ignore
    }
    showToast('⏹ 已中断后台查地区', 'warning');
  };

  const handleFetchSingleRegion = async (acc: AccountDto) => {
    if (batchRegionState?.running) {
      showToast('当前正在执行批量查地区，请先等待完成或停止批量任务', 'warning');
      return;
    }

    const reqSeq = ++regionReqSeqRef.current;
    if (fetchingRegionId !== null) {
      try {
        await callRpc('cancelFetchAccountRegion', { accountId: 0 });
      } catch {
        // ignore
      }
    }

    setFetchingRegionId(acc.id);
    setRegionLiveStatus({
      accountId: acc.id,
      email: acc.email,
      message: '🕶 正在后台查询 Google Terms 归属地...',
    });
    showToast(`🌍 正为 ${acc.email} 后台自动查询账号归属地...`, 'success');

    try {
      const res = await callRpc<FetchAccountRegionResult>('fetchAccountRegion', {
        accountId: acc.id,
        preemptOtherSessions: true,
      });
      if (regionReqSeqRef.current !== reqSeq) return;
      if (res.updatedAccount) {
        setAccounts((prev) =>
          prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
        );
        setEditingAccount((prev) =>
          prev && prev.id === res.updatedAccount!.id ? res.updatedAccount! : prev
        );
      }

      if (res.success && res.detectedRegion) {
        if (res.isUnsupportedAntigravityRegion) {
          showToast(
            `⚠️ ${acc.email} 归属地为「${res.detectedRegion}」（${res.canonicalUnsupportedRegion || res.detectedRegion} 不支持反重力）`,
            'warning'
          );
        } else {
          showToast(`🌍 ${acc.email} 归属地已更新：${res.detectedRegion}`, 'success');
        }
      } else if (res.canceled) {
        showToast(res.errorMessage || '已中断后台查地区', 'warning');
      } else {
        showToast(res.errorMessage || '未能获取账号地区', 'warning');
      }
    } catch (err: any) {
      if (regionReqSeqRef.current === reqSeq) {
        showToast(err?.message || '自动获取账号地区失败', 'error');
      }
    } finally {
      if (regionReqSeqRef.current === reqSeq) {
        setFetchingRegionId(null);
        setRegionLiveStatus((prev) => (prev?.accountId === acc.id ? null : prev));
      }
    }
  };

  const handleSkipCurrentBatchRegion = async () => {
    if (!batchRegionState?.running) return;
    batchRegionSkipRef.current = true;
    const targetId = batchRegionState.currentAccountId ?? 0;
    try {
      await callRpc('cancelFetchAccountRegion', { accountId: targetId });
    } catch {
      // ignore
    }
    showToast(`⏭ 已跳过 ${batchRegionState.currentEmail}`, 'warning');
  };

  const handleStopBatchRegion = async () => {
    if (!batchRegionState?.running) return;
    batchRegionAbortRef.current = true;
    try {
      await callRpc('cancelFetchAccountRegion', { accountId: 0 });
    } catch {
      // ignore
    }
    showToast('⏹ 正在停止批量查地区...', 'warning');
  };

  const handleBatchFetchRegion = async () => {
    if (batchRegionState?.running) return;
    const targets = selectedAccountsList.filter(
      (a) => !a.platform || a.platform.toLowerCase() === 'google'
    );
    if (targets.length === 0) {
      showToast('请先勾选至少 1 个 Google 账号再执行批量查地区', 'warning');
      return;
    }

    if (fetchingRegionId !== null) {
      try {
        await callRpc('cancelFetchAccountRegion', { accountId: 0 });
      } catch {
        // ignore
      }
      setFetchingRegionId(null);
    }

    batchRegionAbortRef.current = false;
    batchRegionSkipRef.current = false;
    let succeeded = 0;
    let failed = 0;
    let skipped = 0;

    setBatchRegionState({
      running: true,
      total: targets.length,
      currentIndex: 1,
      currentAccountId: targets[0].id,
      currentEmail: targets[0].email,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      liveMessage: '🕶 正在启动后台静默批量查询账号归属地...',
    });

    try {
      for (let i = 0; i < targets.length; i++) {
        if (batchRegionAbortRef.current) break;

        const acc = targets[i];
        batchRegionSkipRef.current = false;
        setFetchingRegionId(acc.id);
        setRegionLiveStatus({
          accountId: acc.id,
          email: acc.email,
          message: '🕶 正在后台查询 Google Terms 归属地...',
        });
        setBatchRegionState({
          running: true,
          total: targets.length,
          currentIndex: i + 1,
          currentAccountId: acc.id,
          currentEmail: acc.email,
          succeeded,
          failed,
          skipped,
          liveMessage: '🕶 正在后台查询 Google Terms 归属地...',
        });

        try {
          const res = await callRpc<FetchAccountRegionResult>('fetchAccountRegion', {
            accountId: acc.id,
            preemptOtherSessions: true,
          });

          if (res.success && res.updatedAccount) {
            succeeded++;
            setAccounts((prev) =>
              prev.map((a) => (a.id === res.updatedAccount!.id ? res.updatedAccount! : a))
            );
            setEditingAccount((prev) =>
              prev && prev.id === res.updatedAccount!.id ? res.updatedAccount! : prev
            );
          } else if (res.canceled && batchRegionAbortRef.current) {
            break;
          } else if (res.canceled && batchRegionSkipRef.current) {
            skipped++;
          } else {
            failed++;
            if (res.errorMessage) {
              showToast(`${acc.email}: ${res.errorMessage}`, 'warning');
            }
          }
        } catch (err: any) {
          if (batchRegionAbortRef.current) break;
          failed++;
          showToast(`${acc.email}: ${err?.message || '自动查地区异常'}`, 'warning');
        }

        if (batchRegionAbortRef.current) break;

        setBatchRegionState({
          running: true,
          total: targets.length,
          currentIndex: i + 1,
          currentAccountId: acc.id,
          currentEmail: acc.email,
          succeeded,
          failed,
          skipped,
          liveMessage: '⏳ 准备查询下一个账号...',
        });

        if (i + 1 < targets.length) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    } finally {
      setFetchingRegionId(null);
      setRegionLiveStatus(null);
      setBatchRegionState(null);
      showToast(
        `${batchRegionAbortRef.current ? '⏹ 批量查地区已停止' : '🌍 批量查地区完成'}：成功 ${succeeded}，失败 ${failed}，跳过 ${skipped}`,
        failed > 0 ? 'warning' : 'success'
      );
    }
  };

  const handleBatchUpdate = async (patch: Record<string, string>) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    try {
      await callRpc('batchUpdateFields', { ids, ...patch });
      await reloadAccounts();
      showToast(`已批量更新 ${ids.length} 个账号`);
    } catch (err: any) {
      showToast(err.message || '批量更新失败', 'error');
    }
  };

  const handleSaveRowStatus = async (
    id: number,
    accountStatus: string,
    gameTags: string,
    issueNotes: string
  ) => {
    try {
      const updated = await callRpc<AccountDto>('quickUpdateAccountStatus', {
        id,
        accountStatus,
        gameTags: gameTags.trim(),
        issueNotes: issueNotes.trim(),
      });
      setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, ...updated } : a)));
      const meta = ACCOUNT_STATUS_MAP[accountStatus] || ACCOUNT_STATUS_MAP.normal;
      const riskHint = accountStatus === 'risk' ? '，养号时间已重新起算（从0天开始）' : '';
      showToast(
        `已标记 ${updated.email} 为：${meta.label}${riskHint}`,
        accountStatus === 'banned' || accountStatus === 'stolen' ? 'warning' : 'success'
      );
    } catch (err: any) {
      showToast(err.message || '标记状态失败', 'error');
    }
  };

  const handleBatchSetAccountStatus = async (status: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    let issueNotes: string | undefined;
    if (status === 'banned' || status === 'stolen' || status === 'game_issue') {
      const noteInput = window.prompt(
        `是否为选中的 ${ids.length} 个账号填写「异常/封号/被盗说明」（选填，留空直接保存）：`,
        ''
      );
      if (noteInput === null) return;
      if (noteInput.trim()) issueNotes = noteInput.trim();
    }
    await handleBatchUpdate({ accountStatus: status, ...(issueNotes ? { issueNotes } : {}) });
    if (status === 'risk') {
      showToast(`批量标记 ${ids.length} 个账号为风控需验证，养号时间已全部重新起算！`);
    }
  };

  const handleBatchDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `确定要彻底删除选中的 ${ids.length} 个账号记录吗？\n（删除 3 条以上时系统会自动创建恢复备份）`
      )
    ) {
      return;
    }
    try {
      await callRpc('deleteAccounts', { ids });
      setSelectedIds(new Set());
      await reloadAccounts();
      showToast(`已删除 ${ids.length} 个账号记录`);
    } catch (err: any) {
      showToast(err.message || '删除失败', 'error');
    }
  };

  const toggleMaskQuick = async () => {
    const nextMask = !settings.maskSensitiveFields;
    setSettings((prev) => ({ ...prev, maskSensitiveFields: nextMask }));
    if (nextMask) setRevealedPwdIds(new Set());
    try {
      await callRpc('savePreferences', {
        totpOffsetSeconds: settings.totpOffsetSeconds,
        defaultExportTemplate: settings.defaultExportTemplate,
        smartTotpCopy: settings.smartTotpCopy,
        maskSensitiveFields: nextMask,
        maskEmailAccount: settings.maskEmailAccount ?? false,
      });
    } catch {
      // ignore
    }
  };

  const toggleMaskEmailQuick = async () => {
    const next = !settings.maskEmailAccount;
    setSettings((prev) => ({ ...prev, maskEmailAccount: next }));
    if (next) setRevealedEmailIds(new Set());
    try {
      await callRpc('savePreferences', {
        totpOffsetSeconds: settings.totpOffsetSeconds,
        defaultExportTemplate: settings.defaultExportTemplate,
        smartTotpCopy: settings.smartTotpCopy,
        maskSensitiveFields: settings.maskSensitiveFields,
        maskEmailAccount: next,
      });
    } catch {
      // ignore
    }
    showToast(
      next
        ? '✓ 已开启截图防窥模式：隐藏邮箱账号（前缀已打码，一键复制仍复制真实明文）'
        : '已恢复显示完整邮箱明文',
      'success'
    );
  };

  const openAccountDrawer = (acc: AccountDto | null, tab: DrawerTab = 'basic') => {
    setEditingAccount(acc);
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const openSingleSale = (acc: AccountDto) => {
    setExportTargetAccounts([acc]);
    setExportSaleMode('sale');
    setExportSaleOpen(true);
  };

  const openSettings = (
    tab: 'prefs' | 'browser' | 'backup' | 'security' | 'subscriptions' = 'prefs'
  ) => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  };

  const openRowStatusEditor = (acc: AccountDto) => {
    setEditingStatusAccountId(acc.id);
    setRowStatusDraft({
      status: acc.accountStatus || 'normal',
      gameTags: acc.gameTags || '',
      issueNotes: acc.issueNotes || '',
    });
  };

  // Circular SVG 2FA Ring Geometry
  const ringRadius = 7;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - totpRemaining / 30);

  // Lock Screen if Master Password is active
  if (!loading && !settings.isUnlocked) {
    return (
      <div className="h-full w-full bg-[#090d16] flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm bg-[#101727]/95 border border-white/[0.08] rounded-2xl p-6 shadow-2xl space-y-5 backdrop-blur-xl"
        >
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center text-indigo-400 mb-3">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-semibold text-slate-100">
              Google · ChatGPT · Claude 账号管家
            </h1>
            <p className="text-xs text-slate-400 mt-1">当前已启用主密码加密保护，请输入密码解锁</p>
          </div>

          <input
            type="password"
            autoFocus
            value={unlockInput}
            onChange={(e) => setUnlockInput(e.target.value)}
            placeholder="请输入启动主密码..."
            className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] px-4 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
          />

          <button
            type="submit"
            disabled={unlocking || !unlockInput}
            className="w-full py-2.5 rounded-xl text-sm font-medium text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 transition"
          >
            {unlocking ? '正在解密数据库...' : '解锁进入'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col bg-[#090d16] text-slate-100 overflow-hidden">
      {/* ==================== LAYER 1: STREAMLINED HEADER BAR ==================== */}
      <HeaderBar
        runningBrowserCount={platformCounts.runningBrowsers}
        runningOnly={runningOnly}
        onToggleRunningOnly={() => setRunningOnly((v) => !v)}
        searchQuery={rawSearchQuery}
        onSearchChange={setRawSearchQuery}
        searchInputRef={searchInputRef}
        totpRemaining={totpRemaining}
        platformFilter={platformFilter}
        platformCounts={platformCounts}
        onPlatformChange={handlePlatformSwitch}
        isEmbedded={embeddedHost}
        onOpenGenerator={() => setGeneratorOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onOpenNew={() =>
          openAccountDrawer(
            null,
            platformFilter === 'chatgpt' || platformFilter === 'claude' ? 'openai' : 'basic'
          )
        }
        onSyncLocalRt={handleQuickSyncLocalAntigravity}
        syncingLocalRt={syncingLocalRt}
        onOpenRtBatch={() => setRtBatchOpen(true)}
        onCheckAllGcp={handleBatchCheckGcp}
        batchCheckingGcp={batchCheckingGcp}
        exportCount={filteredAccounts.length}
        onOpenExport={() => {
          setExportTargetAccounts(
            selectedAccountsList.length > 0 ? selectedAccountsList : filteredAccounts
          );
          setExportSaleMode('export');
          setExportSaleOpen(true);
        }}
        maskSensitive={settings.maskSensitiveFields}
        onToggleMask={toggleMaskQuick}
        maskEmail={Boolean(settings.maskEmailAccount)}
        onToggleMaskEmail={toggleMaskEmailQuick}
        onOpenSettings={(tab) => {
          setSettingsInitialTab(tab || 'prefs');
          setSettingsOpen(true);
        }}
        onOpenAppealModal={() => handleOpenAppealModal(null)}
        isMobile={isMobileEnvironment}
        mobileFiltersOpen={mobileFiltersOpen}
        hasActiveFilters={hasAnyActiveFilter}
        onToggleMobileFilters={() => setMobileFiltersOpen((v) => !v)}
      />

      {/* ==================== LAYER 2: UNIFIED 2-IN-1 FILTER BAR ==================== */}
      <UnifiedFilterBar
        inventoryFilter={inventoryFilter}
        onInventoryFilterChange={setInventoryFilter}
        inventoryStats={inventoryStats}
        activeGroup={groupFilter}
        onActiveGroupChange={setGroupFilter}
        groups={groupListWithCounts}
        groupCounts={groupCountsRecord}
        onOpenGroupManager={(initNew) => {
          setGroupModalMode('manage');
          setGroupModalOpen(true);
        }}
        onCleanEmptyGroups={handleCleanEmptyGroups}
        hasEmptyGroups={groupListWithCounts.some((g) => (g.totalCount ?? g.count) === 0)}
        viewMode={desktopViewMode}
        onViewModeChange={switchDesktopView}
        tableDensity={tableDensity}
        onToggleDensity={toggleTableDensity}
        sortBy={sortBy}
        onSortChange={setSortBy}
        securityFilter={securityFilter}
        onSecurityFilterChange={setSecurityFilter}
        healthFilter={healthFilter}
        onHealthFilterChange={setHealthFilter}
        googleCapFilter={googleCapFilter}
        onGoogleCapFilterChange={setGoogleCapFilter}
        chatGptCapFilter={chatGptCapFilter}
        onChatGptCapFilterChange={setChatGptCapFilter}
        timeFilter={timeFilter}
        onTimeFilterChange={setTimeFilter}
        subscriptionFilter={subscriptionFilter}
        onSubscriptionFilterChange={setSubscriptionFilter}
        subscriptionCounts={subscriptionCounts}
        customSubscriptionOptions={customSubscriptionOptions}
        onOpenSubscriptionManager={() => openSettings('subscriptions')}
        attributeStats={attributeStats}
        platformFilter={platformFilter}
        platformCounts={platformCounts}
        onOpenBatchEdit={handleOpenBatchEditWorkbench}
        selectedCount={selectedIds.size}
        hasActiveFilters={hasAnyActiveFilter}
        onResetFilters={resetFilters}
      />

      {/* ==================== COMPACT ACTIVE ACCOUNT WORKBAR (NO GIANT MIDDLE GAP!) ==================== */}
      {activeHelperAccount && !isMobileEnvironment && (
        <section className="relative z-20 shrink-0 mx-3 md:mx-5 mt-2 px-3 py-1.5 rounded-xl bg-[#0e1526] border border-cyan-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Left: Account Identity + Adjacent Copy Pills (Zero 700px mouse travel!) */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 font-medium whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>当前作业</span>
            </span>

            <span className="font-mono text-slate-100 font-semibold truncate max-w-64">
              {settings.maskEmailAccount && !revealedEmailIds.has(activeHelperAccount.id)
                ? formatMaskedEmail(activeHelperAccount.email)
                : activeHelperAccount.email}
            </span>

            <button
              type="button"
              onClick={() => {
                copyToClipboard(activeHelperAccount.email);
                showToast('已复制邮箱账号');
              }}
              className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap"
            >
              拷邮箱
            </button>

            {activeHelperAccount.password && (
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(activeHelperAccount.password);
                  showToast('已复制密码');
                }}
                className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap"
              >
                拷密码
              </button>
            )}

            {activeHelperAccount.currentTotp && (
              <button
                type="button"
                onClick={() => handleCopyTotp(activeHelperAccount)}
                className="px-2 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 font-mono font-bold tabular-nums whitespace-nowrap"
              >
                2FA: {activeHelperAccount.currentTotp.slice(0, 3)}{' '}
                {activeHelperAccount.currentTotp.slice(3)} ({totpRemaining}s)
              </button>
            )}
          </div>

          {/* Right: Security Hardening & OAuth/GCP Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleLaunchWarmupBrowser(activeHelperAccount)}
              className="px-2 py-0.5 rounded-md bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border border-violet-500/35 whitespace-nowrap"
            >
              唤起窗口
            </button>
            <button
              type="button"
              onClick={() => openQuickCred(activeHelperAccount, 'password')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium whitespace-nowrap"
            >
              <Zap className="w-3 h-3" />
              极速改密/换2FA
            </button>
            <button
              type="button"
              onClick={() => handleInstantPaste2faAndCopyCode(activeHelperAccount)}
              className="px-2 py-0.5 rounded-md bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/35 font-medium whitespace-nowrap"
            >
              粘新2FA并拷码
            </button>
            {normalizePlatformClient(activeHelperAccount.platform) !== 'chatgpt' && (
              <>
                <button
                  type="button"
                  onClick={() => openBrowserModal(activeHelperAccount, 'external_oauth')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-600/30 hover:bg-cyan-600/45 text-cyan-100 border border-cyan-500/40 font-medium whitespace-nowrap"
                >
                  <KeyRound className="w-3 h-3" />
                  OAuth
                </button>
                <button
                  type="button"
                  onClick={() => handleCheckSingleGcp(activeHelperAccount)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 hover:bg-cyan-600/30 text-cyan-200 border border-cyan-500/30 whitespace-nowrap"
                >
                  <Cloud className="w-3 h-3" />
                  测GCP
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setActiveBrowserAccountId(null)}
              className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              title="隐藏当前作业条"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* ==================== BATCH AUTO-LOGIN & RT PROGRESS BANNER ==================== */}
      {batchOAuthState?.running && (
        <section className="relative z-20 shrink-0 mx-3 md:mx-5 mt-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-950/90 via-indigo-950/85 to-slate-900/90 border border-cyan-500/45 flex flex-wrap items-center justify-between gap-2 text-xs shadow-lg shadow-cyan-950/30">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <RefreshCw className="w-3.5 h-3.5 text-cyan-300 animate-spin shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-500/35 font-mono text-[11px] shrink-0">
                  批量取RT ({batchOAuthState.currentIndex}/{batchOAuthState.total})
                </span>
                <strong className="font-mono text-white truncate max-w-xs">
                  {batchOAuthState.currentEmail}
                </strong>
                <span className="text-[11px] font-mono text-slate-300 shrink-0">
                  ✓{batchOAuthState.succeeded} · ✗{batchOAuthState.failed} · ⏭{batchOAuthState.skipped}
                </span>
              </div>
              <div
                className={`text-[11px] mt-0.5 truncate ${
                  batchOAuthState.isWarning ? 'text-amber-300 font-medium' : 'text-cyan-200/90'
                }`}
              >
                {batchOAuthState.liveMessage}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSkipCurrentBatchOAuth}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600/30 hover:bg-amber-600/45 text-amber-200 border border-amber-500/40 font-medium"
            >
              跳过当前
            </button>
            <button
              type="button"
              onClick={handleStopBatchOAuth}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold"
            >
              <X className="w-3.5 h-3.5" />
              停止批量
            </button>
          </div>
        </section>
      )}

      {/* ==================== ACTIVE BUILT-IN OAUTH WAITING BANNER ==================== */}
      {!batchOAuthState?.running && quickOAuthId !== null && (
        <section className="relative z-20 shrink-0 mx-3 md:mx-5 mt-2 px-3.5 py-2 rounded-xl bg-cyan-950/75 border border-cyan-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-cyan-200 min-w-0 flex-1">
            <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />
            <span className="truncate">
              <strong className="font-mono text-white">
                {quickOAuthAccount?.email || `账号 #${quickOAuthId}`}
              </strong>{' '}
              ·{' '}
              <span
                className={
                  oauthLiveStatus?.accountId === quickOAuthId && oauthLiveStatus.isWarning
                    ? 'text-amber-300 font-medium'
                    : 'text-cyan-200'
                }
              >
                {oauthLiveStatus?.accountId === quickOAuthId
                  ? oauthLiveStatus.message
                  : '正在后台静默登录、过 2FA 并提取 RT（全程不控制鼠标，遇扫码/手机验证才打开窗口手动确认）'}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {quickOAuthAccount && (
              <button
                type="button"
                onClick={() => handleOneClickExtractRtAndCheck(quickOAuthAccount)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-600/30 hover:bg-cyan-600/45 text-cyan-200 border border-cyan-500/40 font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                重发授权
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCancelQuickOAuth(quickOAuthId)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold"
            >
              <X className="w-3.5 h-3.5" />
              中断等待
            </button>
          </div>
        </section>
      )}

      {/* ==================== BATCH REGION FETCH PROGRESS BANNER ==================== */}
      {batchRegionState?.running && (
        <section className="relative z-20 shrink-0 mx-3 md:mx-5 mt-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-950/90 via-teal-950/85 to-slate-900/90 border border-emerald-500/45 flex flex-wrap items-center justify-between gap-2 text-xs shadow-lg shadow-emerald-950/30">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Globe className="w-3.5 h-3.5 text-emerald-300 animate-pulse shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/35 font-mono text-[11px] shrink-0">
                  批量查地区 ({batchRegionState.currentIndex}/{batchRegionState.total})
                </span>
                <strong className="font-mono text-white truncate max-w-xs">
                  {batchRegionState.currentEmail}
                </strong>
                <span className="text-[11px] font-mono text-slate-300 shrink-0">
                  ✓{batchRegionState.succeeded} · ✗{batchRegionState.failed} · ⏭{batchRegionState.skipped}
                </span>
              </div>
              <div
                className={`text-[11px] mt-0.5 truncate ${
                  batchRegionState.isWarning ? 'text-amber-300 font-medium' : 'text-emerald-200/90'
                }`}
              >
                {batchRegionState.liveMessage}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSkipCurrentBatchRegion}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600/30 hover:bg-amber-600/45 text-amber-200 border border-amber-500/40 font-medium"
            >
              跳过当前
            </button>
            <button
              type="button"
              onClick={handleStopBatchRegion}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold"
            >
              <X className="w-3.5 h-3.5" />
              停止批量
            </button>
          </div>
        </section>
      )}

      {/* ==================== ACTIVE SINGLE REGION FETCH BANNER ==================== */}
      {!batchRegionState?.running && fetchingRegionId !== null && (
        <section className="relative z-20 shrink-0 mx-3 md:mx-5 mt-2 px-3.5 py-2 rounded-xl bg-emerald-950/75 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-200 min-w-0 flex-1">
            <RefreshCw className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
            <span className="truncate">
              <strong className="font-mono text-white">
                {accounts.find((a) => a.id === fetchingRegionId)?.email ||
                  regionLiveStatus?.email ||
                  `账号 #${fetchingRegionId}`}
              </strong>{' '}
              ·{' '}
              <span
                className={
                  regionLiveStatus?.accountId === fetchingRegionId && regionLiveStatus.isWarning
                    ? 'text-amber-300 font-medium'
                    : 'text-emerald-200'
                }
              >
                {regionLiveStatus?.accountId === fetchingRegionId
                  ? regionLiveStatus.message
                  : '正在后台无头浏览器自动查询 Google Terms 归属地...'}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleCancelFetchRegion(fetchingRegionId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            中断查区
          </button>
        </section>
      )}

      {/* ==================== MAIN ACCOUNT VIEWPORT ==================== */}
      <main className="relative z-10 flex-1 min-h-0 px-2.5 md:px-4 2xl:px-5 pt-2.5 pb-2 md:pb-3 overflow-hidden flex flex-col">
        <div
          className={`flex-1 min-h-0 border border-white/[0.07] rounded-2xl bg-[#0d1322]/75 shadow-xl shadow-black/25 ${
            !loading && filteredAccounts.length > 0 && desktopViewMode === 'table'
              ? 'overflow-y-auto overflow-x-hidden md:overflow-hidden md:flex md:flex-col'
              : 'overflow-y-auto overflow-x-hidden'
          }`}
        >
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              正在加载加密账号库...
            </div>
          ) : filteredAccounts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500 mb-3">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="text-sm font-medium text-slate-200">
                {accounts.length === 0
                  ? '账号库还是空的，开始添加你的 Google、ChatGPT 或 Claude 账号吧'
                  : '没有匹配当前筛选条件的账号'}
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-md leading-relaxed">
                {accounts.length === 0
                  ? '支持批量粘贴 Google 账号、ChatGPT Plus/Pro、Claude Pro/Max 账号、sk- / sk-ant- API Key 或导入 .agbak 备份包'
                  : '可以点击下方按钮重置筛选查看全部账号'}
              </p>
              {accounts.length === 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500"
                  >
                    <Upload className="w-4 h-4" />
                    批量智能添加/粘贴
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlatformFilter('chatgpt');
                      openAccountDrawer(null, 'openai');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-emerald-200 bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40"
                  >
                    <Plus className="w-4 h-4" />
                    新增 ChatGPT 账号
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlatformFilter('claude');
                      openAccountDrawer(null, 'openai');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-orange-200 bg-orange-600/20 hover:bg-orange-600/35 border border-orange-500/40"
                  >
                    <Plus className="w-4 h-4" />
                    新增 Claude 账号
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重置全部筛选条件
                </button>
              )}
            </div>
          ) : (
            <>
               {/* Mobile Always Cards (< md) */}
              <div className="md:hidden">
                <CompactAccountCardGrid
                  accounts={filteredAccounts}
                  selectedIds={selectedIds}
                  revealedPwdIds={revealedPwdIds}
                  maskSensitiveFields={settings.maskSensitiveFields}
                  maskEmail={Boolean(settings.maskEmailAccount)}
                  revealedEmailIds={revealedEmailIds}
                  onToggleRevealEmail={toggleRevealEmail}
                  defaultExportTemplate={settings.defaultExportTemplate}
                  totpRemaining={totpRemaining}
                  quickOAuthId={quickOAuthId}
                  oauthLiveStatus={oauthLiveStatus}
                  manualCheckingGcpIds={manualCheckingGcpIds}
                  checkingOpenAiIds={checkingOpenAiIds}
                  groupColorMap={groupColorMap}
                  customSubscriptions={mergedCustomSubscriptions}
                  onToggleSelect={toggleSelectOne}
                  onToggleRevealPwd={toggleRevealPwd}
                  onCopyTotp={handleCopyTotp}
                  onOpenQuickCred={openQuickCred}
                  onQuickChangeSaleStatus={handleQuickChangeSaleStatus}
                  onOpenRowStatus={openRowStatusEditor}
                  onOpenQuickSubscription={(acc) => setQuickSubAccount(acc)}
                  onOpenAssignGroup={openAssignGroupForOne}
                  onOpenQuickMeta={openQuickMetaEditor}
                  onOpenDrawer={openAccountDrawer}
                  onOpenSale={openSingleSale}
                  onLaunchBrowser={handleLaunchWarmupBrowser}
                  onQuickOAuthLaunch={handleQuickOAuthLaunch}
                  onOpenEnvConfig={(acc) => openBrowserModal(acc, 'env_config')}
                  onExtractRtAndCheck={handleOneClickExtractRtAndCheck}
                  onCancelQuickOAuth={handleCancelQuickOAuth}
                  onCheckSingleGcp={handleCheckSingleGcp}
                  onCheckSingleOpenAi={handleCheckSingleOpenAi}
                  onOpenAppealModal={handleOpenAppealModal}
                  onOpenVerifyUrl={handleLaunchAccountBrowserWithUrl}
                  showToast={showToast}
                />
              </div>

              {/* Desktop View: Compact Cards OR High-Density Table */}
              {desktopViewMode === 'cards' ? (
                <div className="hidden md:block">
                  <CompactAccountCardGrid
                    accounts={filteredAccounts}
                    selectedIds={selectedIds}
                    revealedPwdIds={revealedPwdIds}
                    maskSensitiveFields={settings.maskSensitiveFields}
                    maskEmail={Boolean(settings.maskEmailAccount)}
                    revealedEmailIds={revealedEmailIds}
                    onToggleRevealEmail={toggleRevealEmail}
                    defaultExportTemplate={settings.defaultExportTemplate}
                    totpRemaining={totpRemaining}
                    quickOAuthId={quickOAuthId}
                    oauthLiveStatus={oauthLiveStatus}
                    manualCheckingGcpIds={manualCheckingGcpIds}
                    checkingOpenAiIds={checkingOpenAiIds}
                    groupColorMap={groupColorMap}
                    customSubscriptions={mergedCustomSubscriptions}
                    onToggleSelect={toggleSelectOne}
                    onToggleRevealPwd={toggleRevealPwd}
                    onCopyTotp={handleCopyTotp}
                    onOpenQuickCred={openQuickCred}
                    onQuickChangeSaleStatus={handleQuickChangeSaleStatus}
                    onOpenRowStatus={openRowStatusEditor}
                    onOpenQuickSubscription={(acc) => setQuickSubAccount(acc)}
                    onOpenAssignGroup={openAssignGroupForOne}
                    onOpenQuickMeta={openQuickMetaEditor}
                    onOpenDrawer={openAccountDrawer}
                    onOpenSale={openSingleSale}
                    onLaunchBrowser={handleLaunchWarmupBrowser}
                    onQuickOAuthLaunch={handleQuickOAuthLaunch}
                    onOpenEnvConfig={(acc) => openBrowserModal(acc, 'env_config')}
                    onExtractRtAndCheck={handleOneClickExtractRtAndCheck}
                    onCancelQuickOAuth={handleCancelQuickOAuth}
                    onCheckSingleGcp={handleCheckSingleGcp}
                    onCheckSingleOpenAi={handleCheckSingleOpenAi}
                    onOpenAppealModal={handleOpenAppealModal}
                    onOpenVerifyUrl={handleLaunchAccountBrowserWithUrl}
                    fetchingRegionId={fetchingRegionId}
                    regionLiveStatus={regionLiveStatus}
                    onFetchSingleRegion={handleFetchSingleRegion}
                    onCancelFetchRegion={handleCancelFetchRegion}
                    showToast={showToast}
                  />
                </div>
              ) : (
                <DenseAccountTable
                  accounts={filteredAccounts}
                  selectedIds={selectedIds}
                  revealedPwdIds={revealedPwdIds}
                  maskSensitiveFields={settings.maskSensitiveFields}
                  maskEmail={Boolean(settings.maskEmailAccount)}
                  revealedEmailIds={revealedEmailIds}
                  onToggleRevealEmail={toggleRevealEmail}
                  defaultExportTemplate={settings.defaultExportTemplate}
                  totpRemaining={totpRemaining}
                  quickOAuthId={quickOAuthId}
                  oauthLiveStatus={oauthLiveStatus}
                  manualCheckingGcpIds={manualCheckingGcpIds}
                  checkingOpenAiIds={checkingOpenAiIds}
                  groupColorMap={groupColorMap}
                  customSubscriptions={mergedCustomSubscriptions}
                  sortBy={sortBy}
                  density={tableDensity}
                  onChangeSortBy={(next) => setSortBy(next as SortOption)}
                  onToggleSelectAll={toggleSelectAllVisible}
                  onToggleSelectOne={toggleSelectOne}
                  onToggleRevealPwd={toggleRevealPwd}
                  onCopyTotp={handleCopyTotp}
                  onOpenQuickCred={openQuickCred}
                  onQuickMarkSecured={handleQuickMarkSecured}
                  onQuickChangeSaleStatus={handleQuickChangeSaleStatus}
                  onOpenRowStatus={openRowStatusEditor}
                  onOpenQuickSubscription={(acc) => setQuickSubAccount(acc)}
                  onOpenAssignGroup={openAssignGroupForOne}
                  onOpenQuickMeta={openQuickMetaEditor}
                  onOpenDrawer={openAccountDrawer}
                  onOpenSale={openSingleSale}
                  onLaunchBrowser={handleLaunchWarmupBrowser}
                  onQuickOAuthLaunch={handleQuickOAuthLaunch}
                  onOpenEnvConfig={(acc) => openBrowserModal(acc, 'env_config')}
                  onExtractRtAndCheck={handleOneClickExtractRtAndCheck}
                  onCancelQuickOAuth={handleCancelQuickOAuth}
                  onCheckSingleGcp={handleCheckSingleGcp}
                  onCheckSingleOpenAi={handleCheckSingleOpenAi}
                  onOpenAppealModal={handleOpenAppealModal}
                  onOpenVerifyUrl={handleLaunchAccountBrowserWithUrl}
                  fetchingRegionId={fetchingRegionId}
                  regionLiveStatus={regionLiveStatus}
                  onFetchSingleRegion={handleFetchSingleRegion}
                  onCancelFetchRegion={handleCancelFetchRegion}
                  showToast={showToast}
                />
              )}
            </>
          )}
        </div>

        {/* Status Footer */}
        <footer className="shrink-0 pt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 overflow-hidden px-0.5">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="truncate">
              显示 <strong className="text-slate-300">{filteredAccounts.length}</strong> / 共{' '}
              <strong className="text-slate-400">{accounts.length}</strong> 个账号
            </span>
            <span className="hidden sm:inline text-slate-600">
              · Google {platformCounts.google} · ChatGPT {platformCounts.chatgpt} · Claude {platformCounts.claude}
              {platformCounts.other > 0 ? ` · 其它 ${platformCounts.other}` : ''}
            </span>
            {(filteredFinancialStats.totalCost > 0 ||
              filteredFinancialStats.totalSale > 0 ||
              inventoryStats.totalProfit !== 0) && (
              <span className="hidden md:inline font-mono text-slate-400 tabular-nums">
                {filteredFinancialStats.totalCost > 0
                  ? `· 进价 ¥${filteredFinancialStats.totalCost}`
                  : ''}
                {filteredFinancialStats.totalSale > 0
                  ? ` · 标价 ¥${filteredFinancialStats.totalSale}`
                  : ''}
                {inventoryStats.totalProfit !== 0
                  ? ` · 累计净利 ${inventoryStats.totalProfit >= 0 ? '+' : ''}¥${inventoryStats.totalProfit}`
                  : ''}
              </span>
            )}
          </div>
          <div className="hidden sm:flex items-center gap-2 truncate shrink-0 max-w-[200px] xl:max-w-xs text-right">
            <span>拷串模板：<span className="font-mono text-slate-400">{settings.defaultExportTemplate}</span></span>
          </div>
        </footer>
      </main>

      {/* ==================== QUICK ROW STATUS & GAME TAGGING MODAL ==================== */}
      {editingStatusAccount && (
        <QuickStatusModal
          account={editingStatusAccount}
          rowStatusDraft={rowStatusDraft}
          onDraftChange={setRowStatusDraft}
          onClose={() => setEditingStatusAccountId(null)}
          onSave={handleSaveRowStatus}
          onOpenFullDrawer={openAccountDrawer}
        />
      )}

      {/* ==================== QUICK SOURCE / PRICE / NOTES MODAL (一级列表直改来源·进售价·备注) ==================== */}
      {editingMetaAccount && (
        <QuickMetaModal
          account={editingMetaAccount}
          metaDraft={metaDraft}
          onDraftChange={setMetaDraft}
          savingMeta={savingMeta}
          onSave={handleSaveQuickMeta}
          onClose={() => setEditingMetaAccountId(null)}
          onOpenFullDrawer={openAccountDrawer}
          recentBatchTags={recentBatchTags}
        />
      )}

      {/* ==================== FLOATING BULK DOCK ==================== */}
      <FloatingBulkDock
        selectedCount={selectedIds.size}
        totalFilteredCount={filteredAccounts.length}
        financialStats={selectedFinancialStats}
        onSelectAllVisible={toggleSelectAllVisible}
        onInvertSelection={invertVisibleSelection}
        onSelectFirstN={selectFirstNVisible}
        onClearSelection={() => setSelectedIds(new Set())}
        onOpenBatchEdit={handleOpenBatchEditWorkbench}
        onBatchCopyStrings={handleBatchCopySelectedStrings}
        onOpenBatchAssignGroup={openAssignGroupForSelected}
        onOpenBatchSale={() => {
          setExportTargetAccounts(selectedAccountsList);
          setExportSaleMode('sale');
          setExportSaleOpen(true);
        }}
        onOpenBatchExport={() => {
          setExportTargetAccounts(selectedAccountsList);
          setExportSaleMode('export');
          setExportSaleOpen(true);
        }}
        onBatchSetAccountStatus={(status) => handleBatchSetAccountStatus(status as any)}
        onBatchUpdateSaleStatus={(saleStatus) => handleBatchUpdate({ saleStatus })}
        onBatchMarkSecured={() => handleBatchUpdate({ securityStatus: 'secured' })}
        onBatchDelete={handleBatchDelete}
        onBatchAutoExtractRt={handleBatchAutoExtractRt}
        batchOAuthRunning={Boolean(batchOAuthState?.running)}
        onBatchFetchRegion={handleBatchFetchRegion}
        batchRegionRunning={Boolean(batchRegionState?.running)}
        selectedAccounts={selectedAccountsList}
      />

      {/* ==================== MODALS & DRAWERS ==================== */}
      <GroupManagerModal
        isOpen={groupModalOpen}
        mode={groupModalMode}
        assignTargetIds={groupAssignTargetIds}
        assignTargetLabel={groupAssignLabel}
        currentAssignedGroup={groupAssignCurrent}
        groups={groupListWithCounts}
        customGroups={mergedGroupDefs}
        onClose={() => setGroupModalOpen(false)}
        onGroupsUpdated={handleGroupsUpdated}
        onAssigned={handleAssignGroupCommit}
        showToast={showToast}
      />

      <AccountGeneratorModal
        isOpen={generatorOpen}
        onClose={() => setGeneratorOpen(false)}
        groups={groupListWithCounts}
        existingProxies={existingProxies}
        defaultPlatform={
          platformFilter === 'chatgpt'
            ? 'chatgpt'
            : platformFilter === 'claude'
            ? 'claude'
            : 'google'
        }
        onAccountCreated={() => {
          reloadAccounts();
        }}
        onBatchCreated={() => {
          reloadAccounts();
        }}
        showToast={showToast}
      />

      <ImportModal
        isOpen={importOpen}
        customGroups={groupListWithCounts}
        recentBatchTags={recentBatchTags}
        defaultPlatformHint={platformFilter === 'all' ? 'auto' : platformFilter}
        onClose={() => setImportOpen(false)}
        onImported={(res: BatchImportResult) => {
          reloadAccounts();
          showToast(
            `导入完成：新增 ${res.inserted} 条，更新 ${res.updated} 条，跳过重复 ${res.skipped} 条`,
            'success'
          );
        }}
        onGroupsUpdated={handleGroupsUpdated}
        showToast={showToast}
      />

      {batchEditOpen && selectedAccountsList.length > 0 && (
        <BatchEditModal
          selectedAccounts={selectedAccountsList}
          customGroups={groupListWithCounts}
          customSubscriptions={mergedCustomSubscriptions}
          recentBatchTags={recentBatchTags}
          topRecoveryEmails={topRecoveryEmails}
          recentBuyers={recentBuyers}
          onClose={() => setBatchEditOpen(false)}
          onSubmit={handleBatchUpdateAdvancedSubmit}
          onGroupsUpdated={handleGroupsUpdated}
          showToast={showToast}
        />
      )}

      <AccountDrawer
        isOpen={drawerOpen}
        account={liveEditingAccount}
        allAccounts={accounts}
        recentBuyers={recentBuyers}
        initialTab={drawerTab}
        defaultNewPlatform={
          platformFilter === 'chatgpt'
            ? 'chatgpt'
            : platformFilter === 'claude'
            ? 'claude'
            : platformFilter === 'other'
            ? 'other'
            : 'google'
        }
        customGroups={groupListWithCounts}
        customSubscriptions={mergedCustomSubscriptions}
        totpRemaining={totpRemaining}
        globalGoogleProxyEnabled={Boolean(settings.googleProxyEnabled)}
        defaultExportTemplate={settings.defaultExportTemplate}
        onOpenSale={openSingleSale}
        onClose={() => setDrawerOpen(false)}
        onSaved={(saved) => {
          setAccounts((prev) => {
            const exists = prev.some((a) => a.id === saved.id);
            if (exists) return prev.map((a) => (a.id === saved.id ? { ...a, ...saved } : a));
            return [{ ...saved }, ...prev];
          });
          void refreshLiveStatusRef.current();
          notifyParentHostDataChanged();
        }}
        onGroupsUpdated={handleGroupsUpdated}
        onOpenAppealModal={handleOpenAppealModal}
        onOpenVerifyUrl={handleLaunchAccountBrowserWithUrl}
        showToast={showToast}
      />

      <QuickCredentialModal
        isOpen={quickCredOpen}
        account={quickCredAccount}
        allAccounts={accounts}
        focusField={quickCredFocus}
        totpRemaining={totpRemaining}
        smartTotpCopy={settings.smartTotpCopy}
        onClose={() => setQuickCredOpen(false)}
        onSaved={(saved) => {
          setAccounts((prev) => prev.map((a) => (a.id === saved.id ? { ...a, ...saved } : a)));
          void refreshLiveStatusRef.current();
        }}
        onOpenFullDrawer={(acc) => openAccountDrawer(acc, 'basic')}
        showToast={showToast}
      />

      <QuickSubscriptionModal
        account={quickSubAccount}
        isOpen={Boolean(quickSubAccount)}
        customSubscriptions={mergedCustomSubscriptions}
        onClose={() => setQuickSubAccount(null)}
        onSave={handleSaveQuickSubscription}
        onCustomSubscriptionsUpdated={(next) =>
          setSettings((s) => ({ ...s, customSubscriptions: next }))
        }
        showToast={showToast}
      />

      <ExportAndSaleModal
        isOpen={exportSaleOpen}
        mode={exportSaleMode}
        accounts={exportTargetAccounts}
        allAccounts={accounts}
        recentBuyers={recentBuyers}
        defaultTemplate={settings.defaultExportTemplate}
        onClose={() => setExportSaleOpen(false)}
        onSaleCompleted={() => {
          setSelectedIds(new Set());
          reloadAccounts();
        }}
        showToast={showToast}
      />

      <RtBatchModal
        isOpen={rtBatchOpen}
        onClose={() => setRtBatchOpen(false)}
        onImported={reloadAccounts}
        showToast={showToast}
      />

      <SettingsBackupModal
        isOpen={settingsOpen}
        settings={settings}
        accounts={accounts}
        initialTab={settingsInitialTab}
        onClose={() => setSettingsOpen(false)}
        onFilterBySubscription={(planKey) => {
          setSubscriptionFilter(planKey === 'all' ? [] : [planKey]);
          showToast(`已按订阅种类「${planKey}」筛选账号`, 'success');
        }}
        onSettingsChanged={(s) => {
          setSettings(s);
          reloadAccounts();
          try {
            (window.parent as any)?.__kvOnGoogleSettingsSynced?.(s);
          } catch {
            // ignore
          }
        }}
        onDataRestored={() => {
          void reloadAllState();
          notifyParentHostDataChanged();
        }}
        showToast={showToast}
      />

      <BrowserOAuthModal
        isOpen={browserModalOpen}
        account={browserModalAccount}
        settings={settings}
        initialTab={browserModalTab}
        onClose={() => setBrowserModalOpen(false)}
        onAccountUpdated={(updated) => {
          setAccounts((prev) => prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)));
      void refreshLiveStatusRef.current();
          setBrowserModalAccount(updated);
          notifyParentHostDataChanged();
        }}
        onSettingsUpdated={(s) => {
          setSettings(s);
          try {
            (window.parent as any)?.__kvOnGoogleSettingsSynced?.(s);
          } catch {
            // ignore
          }
        }}
        onBrowserLaunched={(acc) => setActiveBrowserAccountId(acc.id)}
        showToast={showToast}
      />

      <MobileFilterDrawer
        isOpen={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        platformFilter={platformFilter}
        onPlatformChange={handlePlatformSwitch}
        platformCounts={platformCounts}
        inventoryFilter={inventoryFilter}
        onInventoryFilterChange={setInventoryFilter}
        inventoryStats={inventoryStats}
        activeGroup={groupFilter}
        onActiveGroupChange={setGroupFilter}
        groups={groupListWithCounts}
        groupCounts={groupCountsRecord}
        subscriptionFilter={subscriptionFilter}
        onSubscriptionFilterChange={setSubscriptionFilter}
        subscriptionCounts={subscriptionCounts}
        customSubscriptionOptions={customSubscriptionOptions}
        timeFilter={timeFilter}
        onTimeFilterChange={setTimeFilter}
        securityFilter={securityFilter}
        onSecurityFilterChange={setSecurityFilter}
        healthFilter={healthFilter}
        onHealthFilterChange={setHealthFilter}
        googleCapFilter={googleCapFilter}
        onGoogleCapFilterChange={setGoogleCapFilter}
        chatGptCapFilter={chatGptCapFilter}
        onChatGptCapFilterChange={setChatGptCapFilter}
        sortBy={sortBy}
        onSortChange={setSortBy}
        totalFilteredCount={filteredAccounts.length}
        hasActiveFilters={hasAnyActiveFilter}
        onResetFilters={resetFilters}
      />

      <GcpAppealModal
        open={appealModalOpen}
        onClose={() => setAppealModalOpen(false)}
        targetAccount={appealTargetAccount}
        onLaunchAccountBrowser={handleLaunchAccountBrowserWithUrl}
        onOpenExternalUrl={handleOpenExternalUrl}
        onCopyText={(text) => {
          copyToClipboard(text);
          showToast('已复制申诉网址到剪贴板', 'success');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          key={toast.id}
          className={`toast-enter fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:bottom-5 z-50 px-4 py-2.5 rounded-xl text-xs font-medium shadow-2xl border transition-all text-center sm:text-left flex items-center justify-between gap-3 ${
            toast.type === 'error'
              ? 'bg-rose-950/95 text-rose-200 border-rose-500/40'
              : toast.type === 'warning'
              ? 'bg-amber-950/95 text-amber-200 border-amber-500/40'
              : 'bg-slate-900/95 text-emerald-300 border-emerald-500/40'
          }`}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            onClick={() => dismissToast()}
            className="shrink-0 p-0.5 rounded hover:bg-white/10 transition-colors text-current opacity-60 hover:opacity-100"
            aria-label="关闭"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
