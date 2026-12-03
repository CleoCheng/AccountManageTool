import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  ShieldCheck,
  ShieldAlert,
  Copy,
  ClipboardPaste,
  Wand2,
  Eye,
  EyeOff,
  History,
  FileJson,
  Cloud,
  ShoppingBag,
  Check,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  Gamepad2,
  Ban,
  Skull,
  Zap,
  Trash2,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
   Dice5,
  ChevronDown,
  Settings,
  Globe,
} from 'lucide-react';
import { generateAccountPersona, generateCleanRandomUsername } from '../services/accountGenerator';
import {
  AccountDto,
  AccountGroupDto,
  BuiltInOAuthResult,
  CredentialHistoryDto,
  FetchAccountRegionResult,
  GcpInspectResult,
  OpenAiInspectResult,
  RtJsonInspectResult,
  TotpPreviewResult,
  buildAgyTokenJson,
  GCP_STATUS_MAP,
  CLAUDE_AUTH_MAP,
  CLAUDE_PLAN_MAP,
  OPENAI_AUTH_MAP,
  OPENAI_PLAN_MAP,
  PLATFORM_MAP,
  RT_STATUS_MAP,
  SALE_STATUS_MAP,
  SECURITY_STATUS_MAP,
  ACCOUNT_STATUS_MAP,
  COMMON_GAME_PRESETS,
  PINNED_PHONE,
  PINNED_RECOVERY_EMAIL,
  SUBSCRIPTION_PLAN_PRESETS,
  SubscriptionPlanPreset,
  getSubscriptionPlanMeta,
  getAccountWarmingTargetDays,
  isAccountIssueStatus,
  isGcpIssueStatus,
  isRegionUnsupportedAccount,
  getUnsupportedAntigravityRegion,
  isValidationRequiredAccount,
  isRtExpiredAccount,
  needsGcpAppealAction,
  computeAutoSecurityStatus,
  createEmptyAccount,
  extractBackupCodesClient,
  formatLocalDateTime,
  normalizePlatformClient,
  normalizeTwoFaClient,
  getExportTemplateExplanation,
  generateCustomerDeliveryCard,
  EXPORT_TEMPLATE_PRESETS,
} from '../types';
import { callRpc, copyToClipboard, formatAccountLine, generateStrongPassword, isMobileEnvironment } from '../rpc';
import { GroupSelectField } from './GroupSelectField';
import { BuyerSelectField } from './BuyerSelectField';

export type DrawerTab = 'basic' | 'openai' | 'game' | 'rt' | 'gcp' | 'sale';

interface AccountDrawerProps {
  isOpen: boolean;
  account: AccountDto | null; // null means creating new
  allAccounts?: AccountDto[];
  recentBuyers?: string[];
  initialTab?: DrawerTab;
  defaultNewPlatform?: 'google' | 'chatgpt' | 'claude' | 'other';
  defaultExportTemplate?: string;
  customGroups?: Array<AccountGroupDto & { count?: number }>;
  customSubscriptions?: SubscriptionPlanPreset[];
  totpRemaining: number;
  globalGoogleProxyEnabled?: boolean;
  onClose: () => void;
  onSaved: (saved: AccountDto) => void;
  onOpenSale?: (account: AccountDto) => void;
  onGroupsUpdated?: (nextCustomGroups: AccountGroupDto[], nextAccounts?: AccountDto[]) => void;
  onOpenAppealModal?: (account: AccountDto) => void;
  onOpenVerifyUrl?: (account: AccountDto, url: string) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const FIELD_LABELS: Record<string, string> = {
  password: '登录密码',
  recovery_email: '辅助邮箱',
  recovery_password: '辅邮密码',
  two_fa_secret: '2FA 密钥',
  backup_codes: '备用安全码',
};

export const AccountDrawer: React.FC<AccountDrawerProps> = ({
  isOpen,
  account,
  allAccounts = [],
  recentBuyers,
  initialTab = 'basic',
  defaultNewPlatform = 'google',
  defaultExportTemplate,
  customGroups = [],
  customSubscriptions = [],
  totpRemaining,
  globalGoogleProxyEnabled = false,
  onClose,
  onSaved,
  onOpenSale,
  onGroupsUpdated,
  onOpenAppealModal,
  onOpenVerifyUrl,
  showToast,
}) => {
  const [form, setForm] = useState<AccountDto>(createEmptyAccount(defaultNewPlatform));
  const [activeTab, setActiveTab] = useState<DrawerTab>('basic');
  const [changeNote, setChangeNote] = useState('');
  const [showPwd, setShowPwd] = useState(true);
  const [saving, setSaving] = useState(false);

  const effectiveRecentBuyers = useMemo(() => {
    if (recentBuyers && recentBuyers.length > 0) return recentBuyers;
    if (!allAccounts || allAccounts.length === 0) return [];
    const freq = new Map<string, number>();
    for (const a of allAccounts) {
      const b = (a.buyerInfo || '').trim();
      if (!b) continue;
      freq.set(b, (freq.get(b) || 0) + 1);
    }
    return Array.from(freq.entries())
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8)
      .map(([k]) => k);
  }, [recentBuyers, allAccounts]);

  const [history, setHistory] = useState<CredentialHistoryDto[]>([]);
  const [rtInspect, setRtInspect] = useState<RtJsonInspectResult | null>(null);
  const [openAiInspect, setOpenAiInspect] = useState<OpenAiInspectResult | null>(null);
  const [checkingOpenAi, setCheckingOpenAi] = useState(false);
  const [totpPreview, setTotpPreview] = useState<TotpPreviewResult | null>(null);
  const [checkingGcp, setCheckingGcp] = useState(false);
  const [fetchingRegion, setFetchingRegion] = useState(false);
  const [fetchingRtOAuth, setFetchingRtOAuth] = useState(false);
  const [autoLoginOAuth, setAutoLoginOAuth] = useState(true);
  const [urlInterceptionActive, setUrlInterceptionActive] = useState(false);
  const [togglingInterception, setTogglingInterception] = useState(false);
  const [injectingRt, setInjectingRt] = useState(false);
  const drawerOAuthSeqRef = useRef<number>(0);
  const origAccountRef = useRef<AccountDto | null>(null);

  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [exportTemplate, setExportTemplate] = useState<string>(() => {
    return defaultExportTemplate || '{email}----{password}----{twoFaSecret}';
  });
  const [fillEmptyPlaceholder, setFillEmptyPlaceholder] = useState<boolean>(true);
  const [showFormatConfig, setShowFormatConfig] = useState<boolean>(false);

  useEffect(() => {
    if (defaultExportTemplate) {
      setExportTemplate(defaultExportTemplate);
    }
  }, [defaultExportTemplate]);

  const liveDeliveryLine = useMemo(() => {
    return formatAccountLine(form, exportTemplate, {
      emptyPlaceholder: fillEmptyPlaceholder ? '无' : '',
      collapseDelimiters: true,
    });
  }, [form, exportTemplate, fillEmptyPlaceholder]);

  const liveDeliveryCard = useMemo(() => {
    return generateCustomerDeliveryCard(liveDeliveryLine, exportTemplate);
  }, [liveDeliveryLine, exportTemplate]);

  const liveFormatExplanation = useMemo(() => {
    return getExportTemplateExplanation(exportTemplate);
  }, [exportTemplate]);

  const handleCopyDeliveryLine = async () => {
    await copyToClipboard(liveDeliveryLine);
    showToast(`已复制出号卡密: ${form.email}`, 'success');
  };

  const handleCopyDeliveryCard = async () => {
    await copyToClipboard(liveDeliveryCard);
    showToast('已复制【卡密+格式说明】！可直接发给买家', 'success');
  };

  const handleCopyFormatExplanation = async () => {
    await copyToClipboard(liveFormatExplanation);
    showToast('已复制格式说明指南！', 'success');
  };

  const handleSaveAsDefaultTemplate = async () => {
    try {
      await callRpc('savePreferences', {
        defaultExportTemplate: exportTemplate,
      });
      showToast('已将当前模板设为系统默认出号格式！', 'success');
    } catch (err: any) {
      showToast(err.message || '保存默认格式失败', 'error');
    }
  };

  const handleOpenSaleModalFromDrawer = () => {
    if (onOpenSale) {
      onOpenSale(form);
    }
  };

  useEffect(() => {
    if (isOpen) {
      callRpc<{ enabled: boolean }>('getUrlInterceptionStatus')
        .then((res) => setUrlInterceptionActive(res?.enabled ?? false))
        .catch(() => {});
    }
  }, [isOpen]);

  // Draggable / Resizable drawer width (persisted in localStorage)
  const [drawerWidth, setDrawerWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('account_drawer_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (val >= 600 && val <= 1920) return val;
      }
    } catch {}
    return 940; // Default wide comfortable width (fits all tabs cleanly)
  });
  const [isMaximized, setIsMaximized] = useState(false);
  const isResizingRef = useRef(false);

  // Tab bar horizontal scroll & drag refs
  const tabsRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const isDraggingTabs = useRef(false);
  const dragStartX = useRef(0);
  const dragScrollLeft = useRef(0);
  const hasMovedRef = useRef(false);

  const checkTabScroll = () => {
    if (!tabsRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = tabsRef.current;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 4);
  };

  useEffect(() => {
    checkTabScroll();
    const el = tabsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(checkTabScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [form.platform, drawerWidth, isMaximized]);

  const handleTabsWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (tabsRef.current && e.deltaY !== 0) {
      tabsRef.current.scrollLeft += e.deltaY;
      checkTabScroll();
    }
  };

  const handleTabsMouseDown = (e: React.MouseEvent) => {
    if (!tabsRef.current) return;
    isDraggingTabs.current = true;
    hasMovedRef.current = false;
    dragStartX.current = e.pageX - tabsRef.current.offsetLeft;
    dragScrollLeft.current = tabsRef.current.scrollLeft;
  };

  const handleTabsMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingTabs.current || !tabsRef.current) return;
    const x = e.pageX - tabsRef.current.offsetLeft;
    const walk = (x - dragStartX.current) * 1.3;
    if (Math.abs(walk) > 3) {
      hasMovedRef.current = true;
    }
    tabsRef.current.scrollLeft = dragScrollLeft.current - walk;
    checkTabScroll();
  };

  const handleTabsMouseUp = () => {
    isDraggingTabs.current = false;
  };

  const scrollTabs = (dir: 'left' | 'right') => {
    if (!tabsRef.current) return;
    tabsRef.current.scrollBy({ left: dir === 'left' ? -220 : 220, behavior: 'smooth' });
    setTimeout(checkTabScroll, 220);
  };

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const newWidth = Math.max(620, Math.min(window.innerWidth - 30, window.innerWidth - moveEvent.clientX));
      setDrawerWidth(newWidth);
      setIsMaximized(false);
      try {
        localStorage.setItem('account_drawer_width', String(newWidth));
      } catch {}
    };

    const handleMouseUp = () => {
      if (isResizingRef.current) {
        isResizingRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Initialize ONLY when drawer opens or switches account ID — never wiped by background TOTP refreshes!
  useEffect(() => {
    if (!isOpen) return;
    const base = account
      ? { ...account, platform: normalizePlatformClient(account.platform) }
      : createEmptyAccount(defaultNewPlatform);
    origAccountRef.current = account ? { ...account } : null;
    setForm(base);
    setActiveTab(initialTab);
    setChangeNote('');
    setShowPwd(true);
    setRtInspect(null);
    setOpenAiInspect(null);
    setTotpPreview(null);

    if (account && account.id > 0) {
      callRpc<CredentialHistoryDto[]>('getCredentialHistory', { accountId: account.id })
        .then(setHistory)
        .catch(() => setHistory([]));
    } else {
      setHistory([]);
    }
  }, [isOpen, account?.id, initialTab]);

  // Live preview of 2FA secret whenever edited or when 30s TOTP window rolls over
  const windowBucket = Math.floor(Date.now() / 30000);
  useEffect(() => {
    if (!isOpen) return;
    const raw = (form.twoFaSecret || '').trim();
    if (!raw) {
      setTotpPreview(null);
      return;
    }

    let cancelled = false;
    callRpc<TotpPreviewResult>('previewTotp', { secret: raw })
      .then((res) => {
        if (!cancelled) {
          setTotpPreview(res);
          if (res.isValid) {
            setForm((prev) => ({
              ...prev,
              currentTotp: res.currentTotp,
              nextTotp: res.nextTotp,
            }));
          }
        }
      })
      .catch(() => {
        if (!cancelled) setTotpPreview(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, form.twoFaSecret, windowBucket]);

  if (!isOpen) return null;

  const setField = <K extends keyof AccountDto>(key: K, val: AccountDto[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: val };
      const orig = origAccountRef.current;

      if (
        orig &&
        orig.id > 0 &&
        (key === 'password' || key === 'recoveryEmail' || key === 'twoFaSecret')
      ) {
        const pwdEdited = Boolean(next.password.trim()) && next.password.trim() !== orig.password;
        const recEdited =
          Boolean(next.recoveryEmail.trim()) &&
          next.recoveryEmail.trim().toLowerCase() !== (orig.recoveryEmail || '').trim().toLowerCase();
        const normTfa = normalizeTwoFaClient(next.twoFaSecret);
        const origNormTfa = normalizeTwoFaClient(orig.twoFaSecret || '');
        const tfaEdited = Boolean(normTfa) && normTfa !== origNormTfa;

        next.secPwdChanged = orig.secPwdChanged || pwdEdited;
        next.secRecoveryChanged = orig.secRecoveryChanged || recEdited;
        next.sec2faReset = orig.sec2faReset || tfaEdited;
        next.securityStatus = computeAutoSecurityStatus(
          next.secPwdChanged,
          next.secRecoveryChanged,
          next.sec2faReset,
          next.secDevicesCleared,
          Boolean(normTfa),
          orig.securityStatus
        );
      }

      return next;
    });
  };

  const handlePasteIntoField = async (key: 'password' | 'recoveryEmail' | 'twoFaSecret') => {
    try {
      const res = await callRpc<{ text: string }>('getClipboardText');
      const clip = (res.text || '').trim();
      if (!clip) {
        showToast('剪贴板为空', 'warning');
        return;
      }
      setField(key, clip);
      if (key === 'password') setShowPwd(true);
    } catch {
      showToast('读取剪贴板失败，请按 Ctrl+V 粘贴', 'warning');
    }
  };

  const handleGeneratePassword = async () => {
    const newPwd = generateStrongPassword(14);
    setField('password', newPwd);
    setShowPwd(true);
    await copyToClipboard(newPwd);
    showToast('已生成 14 位强密码并复制到剪贴板！保存后自动更新安全加固状态', 'success');
  };

  const handleGenerateRandomCleanEmail = () => {
    const cleanUser = generateCleanRandomUsername(form.email);
    const domain = form.email.includes('@') ? form.email.slice(form.email.indexOf('@')) : '@gmail.com';
    const nextEmail = `${cleanUser}${domain}`;
    setField('email', nextEmail);
    showToast(`🎲 已生成无符号随机账号：${nextEmail}`, 'success');
  };

  const handleMarkAllSecured = () => {
    setForm((prev) => ({
      ...prev,
      securityStatus: 'secured',
      secPwdChanged: true,
      secRecoveryChanged: true,
      sec2faReset: true,
      secDevicesCleared: true,
    }));
  };

  const handleToggleChecklist = (
    field: 'secPwdChanged' | 'secRecoveryChanged' | 'sec2faReset' | 'secDevicesCleared',
    checked: boolean
  ) => {
    setForm((prev) => {
      const next = { ...prev, [field]: checked };
      const hasTfa = Boolean(normalizeTwoFaClient(next.twoFaSecret));
      next.securityStatus = computeAutoSecurityStatus(
        next.secPwdChanged,
        next.secRecoveryChanged,
        next.sec2faReset,
        next.secDevicesCleared,
        hasTfa,
        'unmodified'
      );
      return next;
    });
  };

  const handleInspectAndFormatRt = async () => {
    if (!form.rtJson.trim()) {
      setRtInspect(null);
      return;
    }
    try {
      const res = await callRpc<RtJsonInspectResult>('inspectRtJson', { rawJson: form.rtJson });
      setRtInspect(res);
      if (res.isValidJson) {
        setForm((prev) => ({
          ...prev,
          rtJson: res.formattedJson,
          rtToken: res.extractedToken || prev.rtToken,
          rtEmailMatch: res.extractedEmail,
          rtTier: prev.rtTier || res.extractedTier,
          rtStatus: prev.rtStatus === 'none' ? 'valid' : prev.rtStatus,
        }));
        showToast('JSON 语法校验通过并已格式化', 'success');
      } else {
        showToast(res.errorMessage, 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'JSON 校验失败', 'error');
    }
  };

  const handleInspectOpenAi = async () => {
    try {
      const res = await callRpc<OpenAiInspectResult>('inspectOpenAiCredential', {
        rawTokenOrJson: form.openaiAccessToken || '',
        rawApiKey: form.openaiApiKey || '',
      });
      setOpenAiInspect(res);
      if (res.isValid) {
        setForm((prev) => ({
          ...prev,
          email: prev.email || res.extractedEmail || '',
          openaiPlan: res.detectedPlan || prev.openaiPlan || 'free',
          openaiPlanExpireAt: res.expireAt || prev.openaiPlanExpireAt || '',
        }));
        showToast(
          `解析成功：套餐 ${OPENAI_PLAN_MAP[res.detectedPlan]?.label || res.detectedPlan}${
            res.expireAt ? ` · 到期 ${res.expireAt}` : ''
          }`,
          'success'
        );
      } else {
        showToast(res.errorMessage || '未能解析出有效的 JWT 或 API Key', 'warning');
      }
    } catch (err: any) {
      showToast(err.message || '解析 OpenAI 凭证失败', 'error');
    }
  };

  const handleLiveProbeOpenAi = async () => {
    if (!form.id || form.id <= 0) {
      await handleInspectOpenAi();
      return;
    }
    setCheckingOpenAi(true);
    try {
      await callRpc<AccountDto>('saveAccount', {
        account: form,
        changeNote: '实测 OpenAI 凭证前保存',
      });
      const res = await callRpc<OpenAiInspectResult>('inspectOpenAiAccount', {
        accountId: form.id,
      });
      setOpenAiInspect(res);
      if (res.updatedAccount) {
        setForm(res.updatedAccount);
        onSaved(res.updatedAccount);
      }
      showToast(
        res.apiStatusNote ||
          `实测完成：套餐 ${OPENAI_PLAN_MAP[res.detectedPlan]?.label || res.detectedPlan}`,
        res.isValid ? 'success' : 'warning'
      );
    } catch (err: any) {
      showToast(err.message || '实测 OpenAI 账号状态失败', 'error');
    } finally {
      setCheckingOpenAi(false);
    }
  };

  const handleSave = async () => {
    if (!form.email.trim()) {
      showToast('请填写账号邮箱地址', 'warning');
      setActiveTab('basic');
      return;
    }

    setSaving(true);
    try {
      const saved = await callRpc<AccountDto>('saveAccount', {
        account: form,
        changeNote: changeNote.trim(),
      });
      onSaved(saved);
      showToast(form.id > 0 ? '账号信息已保存更新' : '新账号已添加', 'success');
      onClose();
    } catch (err: any) {
      showToast(err.message || '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDrawerFetchRegion = async () => {
    if (!form.id || form.id <= 0) {
      showToast('请先保存账号后再自动查询归属地', 'warning');
      return;
    }
    if (form.platform && form.platform.toLowerCase() !== 'google') {
      showToast('仅 Google 账号支持从 Google Terms 自动查询归属地', 'warning');
      return;
    }
    if (fetchingRegion) return;
    setFetchingRegion(true);
    try {
      const res = await callRpc<FetchAccountRegionResult>('fetchAccountRegion', {
        accountId: form.id,
        preemptOtherSessions: true,
      });
      if (res.updatedAccount) {
        setForm((prev) => ({
          ...prev,
          region: res.updatedAccount!.region,
          gcpStatus: res.updatedAccount!.gcpStatus,
          gcpNotes: res.updatedAccount!.gcpNotes,
          updatedAt: res.updatedAccount!.updatedAt,
        }));
        onSaved(res.updatedAccount);
      } else if (res.detectedRegion) {
        setField('region', res.detectedRegion);
      }

      if (res.success && res.detectedRegion) {
        if (res.isUnsupportedAntigravityRegion) {
          showToast(
            `⚠️ 已获取账号地区「${res.detectedRegion}」（${res.canonicalUnsupportedRegion || res.detectedRegion} 不支持反重力）`,
            'warning'
          );
        } else {
          showToast(`🌍 已获取并保存账号归属地：${res.detectedRegion}`, 'success');
        }
      } else if (!res.canceled) {
        showToast(res.errorMessage || '未能获取账号地区', 'warning');
      }
    } catch (err: any) {
      showToast(err?.message || '自动获取账号地区失败', 'error');
    } finally {
      setFetchingRegion(false);
    }
  };

  const handleQuickGeneratePersona = () => {
    const persona = generateAccountPersona({
      platform: (form.platform || 'google') as any,
      region: form.region || 'US',
      groupName: form.groupName,
      batchTag: form.batchTag,
    });
    setForm((prev) => ({
      ...prev,
      accountTitle: persona.account.accountTitle,
      email: persona.account.email,
      password: persona.account.password,
      twoFaSecret: persona.account.twoFaSecret,
      recoveryEmail: persona.account.recoveryEmail,
      region: persona.account.region,
      notes: prev.notes ? `${prev.notes}\n${persona.account.notes}` : persona.account.notes,
      browserLang: 'match_region',
      groupName: prev.groupName ? prev.groupName : '自建养号',
      saleStatus: prev.id > 0 ? prev.saleStatus : 'self_use',
      tags: prev.tags ? prev.tags : '自建,养号中,纯净原生',
    }));
    showToast(
      `🎲 已随机生成账号与强密码（2FA 待注册后在谷歌页面生成并绑定）！`,
      'success'
    );
  };

  const emailMismatch =
    Boolean(form.rtEmailMatch || rtInspect?.extractedEmail) &&
    Boolean(form.email.trim()) &&
    (rtInspect?.extractedEmail || form.rtEmailMatch).toLowerCase() !== form.email.trim().toLowerCase();

  const profit =
    form.salePrice !== null && form.costPrice !== null
      ? Number((form.salePrice - form.costPrice).toFixed(2))
      : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
      {/* Draggable left border resize handle */}
      <div
        onMouseDown={handleResizeMouseDown}
        onDoubleClick={() => setIsMaximized(!isMaximized)}
        className="w-2.5 hover:w-3 cursor-col-resize bg-transparent hover:bg-indigo-500/50 active:bg-indigo-500 transition-colors z-10 flex items-center justify-center group shrink-0"
        title="按住鼠标左键左右拖动调节抽屉宽度，双击快速最大化/恢复"
      >
        <div className="w-1 h-12 bg-slate-600/70 group-hover:bg-indigo-300 rounded-full transition-colors" />
      </div>

      <div
        className="bg-slate-900 border-l border-slate-700/80 h-full flex flex-col shadow-2xl transition-[width] duration-75"
        style={{
          width: isMaximized ? 'calc(100vw - 32px)' : `${drawerWidth}px`,
          maxWidth: '100vw',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-800 bg-slate-950/60 gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
              {form.id > 0
                ? `编辑 ${PLATFORM_MAP[form.platform || 'google']?.shortLabel || 'Google'} 账号：${form.email}`
                : `新增 ${PLATFORM_MAP[form.platform || 'google']?.shortLabel || 'Google'} 账号记录`}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 line-clamp-1">
              {form.id > 0 && form.createdAt
                ? `🕒 入库时间: ${form.createdAt}${form.updatedAt ? ` · 🔄 最后更新: ${form.updatedAt}` : ''} · 修改密码/辅邮/2FA自动归档历史`
                : '修改密码、辅助邮箱或 2FA 密钥时，系统会自动将原凭证归档至下方历史记录'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {form.id > 0 && form.email && (
              <div className="relative inline-flex items-center rounded-lg bg-indigo-600 shadow-sm shadow-indigo-600/30 text-white text-xs font-semibold">
                <button
                  type="button"
                  onClick={handleCopyDeliveryLine}
                  title={`点击直接复制出号卡密串：\n${liveDeliveryLine}\n右键直接复制买家卡密+格式说明`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleCopyDeliveryCard();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 hover:bg-indigo-500 rounded-l-lg transition active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制出号信息</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCopyMenuOpen((prev) => !prev)}
                  title="选择复制格式 / 出号选项"
                  className="px-1.5 py-1.5 border-l border-indigo-400/30 hover:bg-indigo-500 rounded-r-lg transition cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {copyMenuOpen && (
                  <div
                    className="absolute right-0 top-full mt-1.5 w-64 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-1.5 z-50 text-xs space-y-1"
                    onClick={() => setCopyMenuOpen(false)}
                  >
                    <button
                      type="button"
                      onClick={handleCopyDeliveryLine}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-800 text-slate-200 transition text-left cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-100">仅复制卡密串</div>
                        <div className="text-[11px] text-slate-400 font-mono truncate">{liveDeliveryLine}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyDeliveryCard}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-800 text-slate-200 transition text-left cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-emerald-300">复制卡密 + 格式说明</div>
                        <div className="text-[11px] text-slate-400">直发买家，含各段中文对照</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyFormatExplanation}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-800 text-slate-200 transition text-left cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-cyan-300">仅复制格式说明</div>
                        <div className="text-[11px] text-slate-400">买家询问每段代表什么时发</div>
                      </div>
                    </button>
                    {onOpenSale && form.saleStatus !== 'sold' && (
                      <button
                        type="button"
                        onClick={handleOpenSaleModalFromDrawer}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-emerald-950/40 text-emerald-300 border-t border-slate-800 transition text-left mt-1 cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium">打开出号登记弹窗...</div>
                          <div className="text-[11px] text-emerald-400/70">登记买家/售价并标为已售</div>
                        </div>
                      </button>
                    )}

                    {/* Quick Format Template Switcher in Menu */}
                    <div className="pt-1.5 border-t border-slate-800/80">
                      <div className="px-2 pb-1 text-[10px] font-semibold text-slate-400">切换常用出号格式：</div>
                      <div className="flex flex-col gap-0.5">
                        {EXPORT_TEMPLATE_PRESETS.slice(0, 4).map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExportTemplate(p.value);
                              showToast(`已切换为: ${p.label}`);
                            }}
                            className={`w-full text-left px-2 py-1 rounded text-[11px] truncate transition cursor-pointer ${
                              exportTemplate === p.value
                                ? 'bg-indigo-600/30 text-indigo-300 font-semibold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            {exportTemplate === p.value ? '✓ ' : '  '}{p.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowFormatConfig(true);
                          setCopyMenuOpen(false);
                          setActiveTab('basic');
                        }}
                        className="w-full text-left px-2 py-1.5 mt-1 rounded text-[11px] text-amber-300 hover:bg-slate-800 flex items-center gap-1.5 font-medium transition cursor-pointer"
                      >
                        <Settings className="w-3 h-3 text-amber-400" />
                        <span>自定义更多格式占位符...</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={handleQuickGeneratePersona}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-semibold shadow-sm transition active:scale-95 cursor-pointer shrink-0"
              title="随机生成真实姓名、强密码、出厂有效 2FA 动态码与适龄生日资料"
            >
              <Dice5 className="w-3.5 h-3.5 text-amber-300 animate-pulse" />
              <span>随机生成养号资料</span>
            </button>
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
              title={isMaximized ? '恢复默认宽度' : '最大化抽屉宽度'}
            >
              {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tabs Bar with horizontal drag, wheel scroll, and arrow buttons */}
        <div className="relative border-b border-slate-800 bg-slate-900 flex items-center">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollTabs('left')}
              className="absolute left-0 z-10 h-full px-1.5 bg-gradient-to-r from-slate-900 via-slate-900/90 to-transparent text-slate-300 hover:text-white flex items-center justify-center transition"
              title="向左滚动标签"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          <div
            ref={tabsRef}
            onWheel={handleTabsWheel}
            onMouseDown={handleTabsMouseDown}
            onMouseMove={handleTabsMouseMove}
            onMouseUp={handleTabsMouseUp}
            onMouseLeave={handleTabsMouseUp}
            onScroll={checkTabScroll}
            className="flex px-3 sm:px-6 gap-1 overflow-x-auto select-none cursor-grab active:cursor-grabbing scrollbar-thin scrollbar-thumb-slate-700/80 scrollbar-track-slate-900/40"
            style={{ scrollbarWidth: 'thin' }}
          >
            {(form.platform === 'chatgpt'
              ? [
                  { id: 'basic', label: '基础凭证 & 安全', icon: ShieldCheck },
                  { id: 'openai', label: '🤖 ChatGPT / OpenAI', icon: Sparkles },
                  { id: 'game', label: '🎮 状态与标记', icon: Gamepad2 },
                  { id: 'sale', label: '🛍️ 售出 & 快照', icon: ShoppingBag },
                ]
              : form.platform === 'claude'
              ? [
                  { id: 'basic', label: '基础凭证 & 安全', icon: ShieldCheck },
                  { id: 'openai', label: '✴️ Claude / Anthropic', icon: Sparkles },
                  { id: 'game', label: '🎮 状态与标记', icon: Gamepad2 },
                  { id: 'sale', label: '🛍️ 售出 & 快照', icon: ShoppingBag },
                ]
              : [
                  { id: 'basic', label: '基础凭证 & 改安全', icon: ShieldCheck },
                  { id: 'rt', label: '⚡ 反重力 RT', icon: FileJson },
                  { id: 'gcp', label: '⚙️ GCP 状态', icon: Cloud },
                  { id: 'openai', label: '🤖 GPT / Claude 关联', icon: Sparkles },
                  { id: 'game', label: '🎮 游戏与状态', icon: Gamepad2 },
                  { id: 'sale', label: '🛍️ 售出 & 快照', icon: ShoppingBag },
                ]
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (!hasMovedRef.current) {
                      setActiveTab(tab.id as DrawerTab);
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 transition ${
                    active
                      ? 'border-indigo-500 text-indigo-300 bg-indigo-500/5'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollTabs('right')}
              className="absolute right-0 z-10 h-full px-1.5 bg-gradient-to-l from-slate-900 via-slate-900/90 to-transparent text-slate-300 hover:text-white flex items-center justify-center transition"
              title="向右滚动标签"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5">
          {activeTab === 'basic' && (
            <>
              {/* Random Account Generator Quick Bar */}
              <div className="rounded-xl bg-gradient-to-r from-violet-950/40 via-indigo-950/30 to-purple-950/40 border border-violet-500/30 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-violet-600/30 text-violet-300">
                    <Dice5 className="w-4 h-4 animate-pulse" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                      <span>自建养号快速填充</span>
                      <span className="text-[11px] px-1.5 py-0.2 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
                        仅账号 + 强密码 + 适龄生日 (2FA待谷歌生成)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      一键填入建议账号与强密码及真实姓名/生日（2FA两步验证需在注册成功后由谷歌安全中心生成再填入）
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleQuickGeneratePersona}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-bold shadow-md shadow-violet-600/20 transition-all active:scale-95 cursor-pointer ml-auto"
                >
                  <Dice5 className="w-3.5 h-3.5 text-amber-300" />
                  <span>随机生成养号资料</span>
                </button>
              </div>

              {/* Account / Game Status Quick Strip */}
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Gamepad2 className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span className="text-xs text-slate-300">账号/游戏状态：</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs border font-medium ${
                      ACCOUNT_STATUS_MAP[form.accountStatus || 'normal']?.badgeClass ||
                      ACCOUNT_STATUS_MAP.normal.badgeClass
                    }`}
                  >
                    {ACCOUNT_STATUS_MAP[form.accountStatus || 'normal']?.label || '正常可用'}
                  </span>
                  {form.gameTags && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] bg-slate-800 text-slate-300 border border-slate-700">
                      🎮 {form.gameTags}
                    </span>
                  )}
                  {form.issueNotes && (
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] bg-rose-500/10 text-rose-300 border border-rose-500/25 truncate max-w-56"
                      title={form.issueNotes}
                    >
                      ⚠️ {form.issueNotes}
                    </span>
                  )}
                  {form.subscriptionPlan && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] border font-medium inline-flex items-center gap-1 ${
                        getSubscriptionPlanMeta(form.subscriptionPlan, customSubscriptions)?.badgeClass ||
                        'bg-purple-500/15 text-purple-300 border-purple-500/35'
                      }`}
                      title={`订阅计划: ${getSubscriptionPlanMeta(form.subscriptionPlan, customSubscriptions)?.label || form.subscriptionPlan}`}
                    >
                      <span>{getSubscriptionPlanMeta(form.subscriptionPlan, customSubscriptions)?.icon || '⭐'}</span>
                      <span>{getSubscriptionPlanMeta(form.subscriptionPlan, customSubscriptions)?.label || form.subscriptionPlan}</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('game')}
                  className="text-xs text-indigo-400 hover:text-indigo-300 hover:underline flex items-center gap-1 font-medium"
                >
                  去标记游戏/封号/被盗 &rarr;
                </button>
              </div>

              {/* Live Delivery / Export Quick Strip (随时一键复制出号信息) */}
              {form.id > 0 && form.email && (
                <div className="rounded-xl bg-gradient-to-r from-slate-950 via-indigo-950/20 to-slate-950 border border-indigo-500/35 p-3 sm:p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
                      <Copy className="w-4 h-4 text-indigo-400" />
                      <span>出号交付卡密（随时一键复制发给顾客）：</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCopyDeliveryLine}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600/30 hover:bg-indigo-600/50 text-[11px] font-semibold text-indigo-200 border border-indigo-500/40 transition active:scale-95 cursor-pointer"
                        title="复制单行卡密串"
                      >
                        <Copy className="w-3 h-3" />
                        复制卡密串
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyDeliveryCard}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600/30 hover:bg-emerald-600/50 text-[11px] font-semibold text-emerald-200 border border-emerald-500/40 transition active:scale-95 cursor-pointer"
                        title="复制卡密+极简格式说明（直发买家）"
                      >
                        <ShoppingBag className="w-3 h-3" />
                        复制发货卡片
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyFormatExplanation}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-300 border border-slate-700 transition cursor-pointer"
                        title="复制分段格式说明"
                      >
                        <Copy className="w-3 h-3" />
                        复制格式说明
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowFormatConfig((prev) => !prev)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                          showFormatConfig
                            ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                        }`}
                        title="点击展开修改出号格式模版、切换预设或自定义占位符"
                      >
                        <Settings className="w-3 h-3 text-amber-400" />
                        <span>修改格式 ▾</span>
                      </button>
                      {onOpenSale && form.saleStatus !== 'sold' && (
                        <button
                          type="button"
                          onClick={handleOpenSaleModalFromDrawer}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/30 text-[11px] font-medium text-emerald-300 border border-emerald-500/30 transition cursor-pointer"
                          title="登记售出并复制买家交付串"
                        >
                          <ShoppingBag className="w-3 h-3" />
                          出号登记
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2">
                    <code className="text-xs font-mono text-indigo-300 break-all select-all flex-1">
                      {liveDeliveryLine}
                    </code>
                  </div>

                  {/* Format Template Editor / Customizer */}
                  {showFormatConfig && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">快速预设：</span>
                        {EXPORT_TEMPLATE_PRESETS.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            onClick={() => setExportTemplate(p.value)}
                            className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                              exportTemplate === p.value
                                ? 'bg-indigo-500/25 text-indigo-300 border-indigo-500/50 font-medium'
                                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={exportTemplate}
                          onChange={(e) => setExportTemplate(e.target.value)}
                          placeholder="{email}----{password}----{twoFaSecret}"
                          className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-indigo-200 focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={handleSaveAsDefaultTemplate}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] whitespace-nowrap transition cursor-pointer"
                          title="将当前格式保存为系统全局默认拷串模板"
                        >
                          设为全局默认
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500 font-mono">
                          <span>常用变量：</span>
                          {[
                            '{email}',
                            '{password}',
                            '{recoveryEmail}',
                            '{twoFaSecret}',
                            '{rtToken}',
                            '{agyJson}',
                            '{openaiPlan}',
                            '{openaiApiKey}',
                            '{regYear}',
                            '{region}',
                            '{notes}',
                            '{buyerInfo}',
                            '{salePrice}',
                          ].map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() =>
                                setExportTemplate((prev) => (prev ? `${prev}----${v}` : v))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-indigo-950/60 text-slate-400 hover:text-indigo-300 border border-slate-800 transition cursor-pointer"
                            >
                              +{v}
                            </button>
                          ))}
                        </div>

                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={fillEmptyPlaceholder}
                            onChange={(e) => setFillEmptyPlaceholder(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-950 text-indigo-500"
                          />
                          <span>缺失项补“无”防错位</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Platform + Alias + Group Bar */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">所属平台 *</label>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { id: 'google', label: 'Google' },
                      { id: 'chatgpt', label: 'ChatGPT' },
                      { id: 'claude', label: 'Claude' },
                      { id: 'other', label: '其它' },
                    ].map((pl) => {
                      const active = (form.platform || 'google') === pl.id;
                      const meta = PLATFORM_MAP[pl.id] || PLATFORM_MAP.google;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => setField('platform', pl.id)}
                          className={`py-1.5 px-1.5 rounded-lg text-xs font-medium border transition ${
                            active
                              ? meta.badgeClass
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {pl.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    所属分组（顶部彩色标签筛选）
                  </label>
                  <GroupSelectField
                    value={form.groupName || ''}
                    onChange={(nextGrp) => setField('groupName', nextGrp)}
                    groups={customGroups}
                    onGroupsMutated={onGroupsUpdated}
                    showToast={showToast}
                    placeholder="不设分组（留空未分组）"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    账号别名 / 编号（选填）
                  </label>
                  <input
                    type="text"
                    value={form.accountTitle || ''}
                    onChange={(e) => setField('accountTitle', e.target.value)}
                    placeholder="如：Plus主力1 / Jio号3"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Credentials Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {form.platform === 'chatgpt'
                      ? 'ChatGPT 登录邮箱账号 *'
                      : form.platform === 'claude'
                      ? 'Claude 登录邮箱账号 *'
                      : 'Google 邮箱账号 *'}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setField('email', e.target.value)}
                      placeholder="example@gmail.com"
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={handleGenerateRandomCleanEmail}
                      className="px-2.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer shrink-0"
                      title="随机生成无符号邮箱账号（纯字母+高防重数字）"
                    >
                      <Dice5 className="w-3.5 h-3.5" />
                      <span>换随机号</span>
                    </button>
                    {form.email && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.email);
                          showToast('已复制邮箱账号');
                        }}
                        className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 shrink-0"
                        title="复制邮箱"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-300">当前登录密码 *</label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleGeneratePassword}
                        className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                      >
                        <Wand2 className="w-3 h-3" />
                        生成强密码并复制
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePasteIntoField('password')}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        粘贴
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showPwd ? 'text' : 'password'}
                        value={form.password}
                        onChange={(e) => setField('password', e.target.value)}
                        placeholder="输入密码"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 pl-3 pr-8 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd(!showPwd)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {form.password && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.password);
                          showToast('已复制登录密码');
                        }}
                        className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                        title="复制密码"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-300">辅助邮箱</label>
                    <button
                      type="button"
                      onClick={() => handlePasteIntoField('recoveryEmail')}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      粘贴
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={form.recoveryEmail}
                      onChange={(e) => setField('recoveryEmail', e.target.value)}
                      placeholder="recovery@fastmailapp.com"
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                    {form.recoveryEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.recoveryEmail);
                          showToast('已复制辅助邮箱');
                        }}
                        className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setField('recoveryEmail', PINNED_RECOVERY_EMAIL);
                        copyToClipboard(PINNED_RECOVERY_EMAIL);
                        showToast(`已填入并复制常用邮箱: ${PINNED_RECOVERY_EMAIL}`);
                      }}
                      className="px-2 py-0.5 rounded bg-indigo-600/20 hover:bg-indigo-600/35 text-[11px] font-mono text-indigo-200 border border-indigo-500/35"
                    >
                      📌 填常用邮箱: {PINNED_RECOVERY_EMAIL}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    辅助邮箱密码（选填）
                  </label>
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={form.recoveryPassword}
                    onChange={(e) => setField('recoveryPassword', e.target.value)}
                    placeholder="若号商附带辅邮密码可存此处"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* 2FA Secret & Live Code */}
              <div className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">
                    2FA 密钥（支持手输、带空格密钥或 otpauth://，自动实时计算验证码）
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePasteIntoField('twoFaSecret')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      粘贴新密钥
                    </button>
                    {totpPreview?.isValid && totpPreview.currentTotp && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(totpPreview.currentTotp);
                          showToast(`已复制 2FA 验证码: ${totpPreview.currentTotp}`);
                        }}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-mono hover:bg-emerald-500/25 transition"
                      >
                        <span>实时验证码: {totpPreview.currentTotp}</span>
                        <span className="text-[11px] text-emerald-400/80">({totpRemaining}s)</span>
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={form.twoFaSecret}
                    onChange={(e) => setField('twoFaSecret', e.target.value)}
                    placeholder="例如：znnhmcak73tuk2zjzuy5uo47mgeq45po"
                    className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                  {form.twoFaSecret && (
                    <button
                      type="button"
                      onClick={() => {
                        copyToClipboard(form.twoFaSecret);
                        showToast('已复制 2FA 原始密钥');
                      }}
                      className="px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700"
                    >
                      拷密钥
                    </button>
                  )}
                </div>
                {form.twoFaSecret.trim() && totpPreview && !totpPreview.isValid && (
                  <div className="flex items-center gap-1.5 text-xs text-rose-300">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>{totpPreview.errorMessage}</span>
                  </div>
                )}
              </div>

              {/* Security Hardening Checklist Card */}
              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {form.securityStatus === 'secured' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-400" />
                    )}
                    <span className="text-xs font-semibold text-slate-200">
                      买号安全性修改记录（防号商找回清单）
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleMarkAllSecured}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 transition"
                  >
                    <Check className="w-3.5 h-3.5" />
                    一键全勾标记「已改安全」
                  </button>
                </div>

                <div className="flex gap-2">
                  {(['unmodified', 'partial', 'secured'] as const).map((st) => {
                    const meta = SECURITY_STATUS_MAP[st];
                    const selected = form.securityStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setField('securityStatus', st)}
                        className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-medium border transition ${
                          selected
                            ? meta.badgeClass
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  {[
                    { key: 'secPwdChanged', label: '已修改 Google 登录密码' },
                    { key: 'secRecoveryChanged', label: '已更换为自己的辅助邮箱' },
                    { key: 'sec2faReset', label: '已重置 2FA 密钥（防原密钥盗登）' },
                    { key: 'secDevicesCleared', label: '已踢出其他登录设备 & 检查 Passkey' },
                  ].map((chk) => (
                    <label
                      key={chk.key}
                      className="flex items-center gap-2 p-2 rounded-lg bg-slate-900/80 border border-slate-800/80 cursor-pointer hover:border-slate-700 text-xs text-slate-300"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean((form as any)[chk.key])}
                        onChange={(e) => handleToggleChecklist(chk.key as any, e.target.checked)}
                        className="rounded border-slate-600 bg-slate-950 text-indigo-500 focus:ring-0"
                      />
                      <span>{chk.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Source, Price & Account Notes Card (Surfaced directly on Primary Tab!) */}
              <div className="p-3.5 rounded-xl bg-slate-950/85 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    来源渠道 · 进销价格 · 账号备注（一级列表直显）
                  </span>
                  {profit !== null && (
                    <span
                      className={`text-xs font-mono ${
                        profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      净利: {profit >= 0 ? `+¥${profit}` : `-¥${Math.abs(profit)}`}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">来源渠道 / 批次</label>
                    <input
                      type="text"
                      value={form.batchTag}
                      onChange={(e) => setField('batchTag', e.target.value)}
                      placeholder="如：小狮综合服务站 / 11月德国批"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">进价成本（元）</label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.costPrice ?? ''}
                      onChange={(e) =>
                        setField(
                          'costPrice',
                          e.target.value === '' ? null : parseFloat(e.target.value)
                        )
                      }
                      placeholder="如 12.5"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono text-amber-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">标价 / 售价（元）</label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.salePrice ?? ''}
                      onChange={(e) =>
                        setField(
                          'salePrice',
                          e.target.value === '' ? null : parseFloat(e.target.value)
                        )
                      }
                      placeholder="如 35"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono text-emerald-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">🕒 入库时间</label>
                    <input
                      type="text"
                      value={form.createdAt || ''}
                      onChange={(e) => setField('createdAt', e.target.value)}
                      placeholder="自动记录当前入库时间"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono text-sky-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">账号备注（主界面直接显示）</label>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setField('notes', e.target.value)}
                    placeholder="记录号商来源说明、账号特殊用途、常用代理节点等..."
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Account Subscription Plan (Pixel / Jio / Student / Ultra) */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <span className="text-amber-400">⭐</span>
                    <span>账号订阅计划 (如 Pixel / Jio / 学生免费 / Ultra 订阅)</span>
                  </div>
                  {form.subscriptionPlan && (
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                        getSubscriptionPlanMeta(form.subscriptionPlan, customSubscriptions)?.badgeClass ||
                        'bg-purple-500/15 text-purple-300 border-purple-500/35'
                      }`}
                    >
                      当前: {getSubscriptionPlanMeta(form.subscriptionPlan, customSubscriptions)?.label || form.subscriptionPlan}
                    </span>
                  )}
                </div>

                {/* Preset Fast Selection Pills */}
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-400">点击一键选择常见订阅预设：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SUBSCRIPTION_PLAN_PRESETS.map((p) => {
                      const isSelected =
                        form.subscriptionPlan === p.key ||
                        form.subscriptionPlan === p.label ||
                        form.subscriptionPlan?.toLowerCase() === p.key.toLowerCase();
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => setField('subscriptionPlan', isSelected ? '' : p.key)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition inline-flex items-center gap-1.5 ${
                            isSelected
                              ? `${p.badgeClass} ring-1 ring-indigo-400/50 shadow-sm`
                              : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                          }`}
                        >
                          <span>{p.icon}</span>
                          <span>{p.label}</span>
                        </button>
                      );
                    })}

                    {customSubscriptions && customSubscriptions.length > 0 && (
                      <>
                        <div className="w-full text-[10.5px] text-indigo-400/90 font-medium pt-1">
                          我的自定义订阅种类：
                        </div>
                        {customSubscriptions.map((c) => {
                          const isSelected =
                            form.subscriptionPlan === c.key ||
                            form.subscriptionPlan === c.label ||
                            form.subscriptionPlan?.toLowerCase() === c.key.toLowerCase();
                          return (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => setField('subscriptionPlan', isSelected ? '' : c.key)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition inline-flex items-center gap-1.5 ${
                                isSelected
                                  ? `${c.badgeClass} ring-1 ring-indigo-400/50 shadow-sm`
                                  : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                              }`}
                            >
                              <span>{c.icon || '⭐'}</span>
                              <span>{c.label}</span>
                            </button>
                          );
                        })}
                      </>
                    )}

                    {form.subscriptionPlan && (
                      <button
                        type="button"
                        onClick={() => setField('subscriptionPlan', '')}
                        className="px-2 py-1 rounded-lg text-xs text-rose-400 hover:text-rose-300 bg-rose-950/20 hover:bg-rose-950/40 border border-rose-800/40 transition"
                      >
                        清空订阅
                      </button>
                    )}
                  </div>
                </div>

                {/* Custom input */}
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    自定义订阅名称 / 备注说明（也可直接在上方点击预设）
                  </label>
                  <input
                    type="text"
                    value={form.subscriptionPlan}
                    onChange={(e) => setField('subscriptionPlan', e.target.value)}
                    placeholder="如：6个月的pixel订阅、12个月pixel、18个月jio、ultra订阅..."
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>
              </div>

              {/* Profile & Origin Info */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">注册年份</label>
                  <input
                    type="text"
                    value={form.regYear}
                    onChange={(e) => setField('regYear', e.target.value)}
                    placeholder="如 2024"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">注册国家/地区</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={form.region}
                      onChange={(e) => setField('region', e.target.value)}
                      placeholder="如 Germany / US"
                      className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                    {!isMobileEnvironment &&
                      form.id > 0 &&
                      (!form.platform || form.platform.toLowerCase() === 'google') && (
                        <button
                          type="button"
                          disabled={fetchingRegion}
                          onClick={handleDrawerFetchRegion}
                          title="后台静默打开 policies.google.com/terms（未登录时自动登录+2FA）获取账号关联国家/地区"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/35 text-xs font-medium whitespace-nowrap shrink-0 transition disabled:opacity-50"
                        >
                          {fetchingRegion ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Globe className="w-3.5 h-3.5" />
                          )}
                          <span>{fetchingRegion ? '获取中...' : '自动获取'}</span>
                        </button>
                      )}
                  </div>
                  {(() => {
                    const unsup = getUnsupportedAntigravityRegion(form.region);
                    if (!unsup) return null;
                    return (
                      <div className="mt-1 text-[10.5px] text-orange-300">
                        ⚠️ 「{unsup}」不在反重力支持地区内，建议查 Terms 或申请改区
                      </div>
                    );
                  })()}
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">绑定手机（如有）</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setField('phone', e.target.value)}
                      placeholder="选填"
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                    {form.phone && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.phone);
                          showToast('已复制绑定手机');
                        }}
                        className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                        title="复制绑定手机"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setField('phone', PINNED_PHONE);
                        copyToClipboard(PINNED_PHONE);
                        showToast(`已填入并复制常用手机: ${PINNED_PHONE}`);
                      }}
                      className="px-2 py-0.5 rounded bg-teal-600/20 hover:bg-teal-600/35 text-[11px] font-mono text-teal-200 border border-teal-500/35"
                    >
                      📌 填常用手机: {PINNED_PHONE}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {(!form.platform || form.platform.toLowerCase() === 'google') && (
                  <div className="p-2.5 rounded-lg bg-sky-950/20 border border-sky-500/25 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(form.googleProxyEnabled)}
                        onChange={(e) => setField('googleProxyEnabled', e.target.checked)}
                        className="rounded border-slate-600 bg-slate-950 text-sky-500"
                      />
                      <span>
                        🌐 为该 Google 账号手动启用浏览器代理
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] border ${
                          form.googleProxyEnabled || globalGoogleProxyEnabled
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {form.googleProxyEnabled
                          ? '本号已手动开启'
                          : globalGoogleProxyEnabled
                          ? '全局代理已开启'
                          : '默认直连（未开代理）'}
                      </span>
                    </label>
                    {!isMobileEnvironment &&
                      form.id > 0 &&
                      typeof (window.parent as any)?.openNodeModal === 'function' && (
                        <button
                          type="button"
                          onClick={() => (window.parent as any).openNodeModal(form.id)}
                          className="px-2.5 py-1 rounded-md text-[11px] bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border border-sky-500/35 transition"
                        >
                          🌐 从订阅节点池选择
                        </button>
                      )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-xs text-slate-400 mb-1">
                      独立养号浏览器专属代理（支持 127.0.0.1:7890 / socks5://... / ip:port:账号:密码）
                    </label>
                    <input
                      type="text"
                      value={form.browserProxy}
                      onChange={(e) => setField('browserProxy', e.target.value)}
                      placeholder="留空则直连；仅当上方手动启用代理或全局开启 Google 代理时生效"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-cyan-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">独立浏览器语言</label>
                    <select
                      value={form.browserLang}
                      onChange={(e) => setField('browserLang', e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">跟随全局默认</option>
                      <option value="en-US">英文 en-US</option>
                      <option value="match_region">按账号国家匹配</option>
                      <option value="zh-CN">简体中文 zh-CN</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                {(() => {
                  const drawerCodes = extractBackupCodesClient(form.backupCodes);
                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                        <div className="flex items-center gap-2">
                          <label className="text-xs text-slate-400">
                            Google 8位备用安全码（Backup Codes，选填）
                          </label>
                          {drawerCodes.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] font-mono">
                              已存 {drawerCodes.length} 组
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!isMobileEnvironment && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await callRpc<{
                                    found: boolean;
                                    fileName: string;
                                    formatted: string;
                                    count: number;
                                  }>('importBackupCodesFromDownloads', {
                                    accountId: form.id,
                                    save: false,
                                  });
                                  if (res.found && res.formatted) {
                                    setField('backupCodes', res.formatted);
                                    showToast(`已从「${res.fileName}」提取 ${res.count} 组安全码，点底部保存即可入库`, 'success');
                                  } else {
                                    showToast('下载目录中未找到匹配的 Backup-codes-*.txt 文件', 'warning');
                                  }
                                } catch (err: any) {
                                  showToast(err.message || '读取下载文件失败', 'error');
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/35 text-[11px]"
                            >
                              📂 读取下载的 Backup-codes.txt
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await callRpc<{ text: string }>('getClipboardText');
                                const parsed = extractBackupCodesClient(res.text || '');
                                if (parsed.length === 0) {
                                  showToast('剪贴板中未识别到 8 位 Google 备用安全码', 'warning');
                                  return;
                                }
                                setField('backupCodes', parsed.join('\n'));
                                showToast(`已提取 ${parsed.length} 组 8 位备用安全码`, 'success');
                              } catch {
                                showToast('读取剪贴板失败', 'warning');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                          >
                            <ClipboardPaste className="w-3 h-3" />
                            粘贴并提取
                          </button>
                          {form.backupCodes.trim() && (
                            <button
                              type="button"
                              onClick={() => {
                                copyToClipboard(form.backupCodes.trim());
                                showToast(`已复制 ${drawerCodes.length || ''} 组备用安全码`);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                            >
                              <Copy className="w-3 h-3" />
                              复制全部
                            </button>
                          )}
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={form.backupCodes}
                        onChange={(e) => setField('backupCodes', e.target.value)}
                        placeholder="保存生成的10组8位安全码，防止2FA意外丢失（支持直接粘贴文件或网页文本自动提取）"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-emerald-200 focus:outline-none focus:border-indigo-500"
                      />
                      {drawerCodes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {drawerCodes.map((code) => (
                            <button
                              key={code}
                              type="button"
                              onClick={() => {
                                copyToClipboard(code);
                                showToast(`已复制单组安全码: ${code}`);
                              }}
                              className="px-2 py-0.5 rounded bg-slate-900 hover:bg-emerald-950/60 text-[11px] font-mono text-emerald-300 border border-slate-700 hover:border-emerald-500/40 transition"
                              title="点击复制此 8 位安全码"
                            >
                              {code}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {form.id > 0 && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    本次修改备注（若修改了密码/2FA，将一并记入历史记录）
                  </label>
                  <input
                    type="text"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="例如：买号首次改密并换绑自建域名邮箱"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {/* Credential History Archive */}
              {history.length > 0 && (
                <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <History className="w-4 h-4" />
                    历史原始凭证归档（共 {history.length} 条，申诉或回溯时可一键复制）
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {history.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[11px]">
                              {FIELD_LABELS[h.fieldName] || h.fieldName}
                            </span>
                            <span className="text-slate-500 text-[11px]">{h.changedAt}</span>
                            {h.changeNote && (
                              <span className="text-indigo-400 text-[11px] truncate">
                                ({h.changeNote})
                              </span>
                            )}
                          </div>
                          <div className="mt-1 font-mono text-slate-300 truncate">
                            旧值: <span className="text-amber-200">{h.oldValue}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            copyToClipboard(h.oldValue);
                            showToast(`已复制历史${FIELD_LABELS[h.fieldName] || '凭证'}`);
                          }}
                          className="shrink-0 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                        >
                          复制旧值
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'game' && (
            <div className="space-y-5">
              {/* Account Health / Status Selection */}
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Gamepad2 className="w-4 h-4 text-indigo-400" />
                    账号与游戏业务状态标记
                  </label>
                  <span className="text-[11px] text-slate-400">标记游戏是否正常、被封号或被盗找回</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {[
                    {
                      key: 'normal',
                      label: '🟢 正常可用',
                      desc: '账号良好、游戏无异常',
                      border: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300',
                    },
                    {
                      key: 'banned',
                      label: '🚫 已封号 / 封禁',
                      desc: '游戏封禁或 Google 账号封号',
                      border: 'border-rose-500/50 bg-rose-500/15 text-rose-300',
                    },
                    {
                      key: 'stolen',
                      label: '🦹 被盗 / 被找回',
                      desc: '被原号主申诉找回或被盗',
                      border: 'border-purple-500/50 bg-purple-500/15 text-purple-300',
                    },
                    {
                      key: 'game_issue',
                      label: '🎮 游戏异常 / 有问题',
                      desc: '密码错误、区服受限等问题',
                      border: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
                    },
                    {
                      key: 'risk',
                      label: '⚠️ 风控需验证',
                      desc: '需手机短信或二级验证',
                      border: 'border-orange-500/50 bg-orange-500/15 text-orange-300',
                    },
                  ].map((item) => {
                    const selected = (form.accountStatus || 'normal') === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setField('accountStatus', item.key);
                          if (item.key === 'risk') {
                            const nowStr = formatLocalDateTime();
                            setField('createdAt', nowStr);
                          }
                          if ((item.key === 'banned' || item.key === 'stolen') && form.saleStatus === 'in_stock') {
                            setField('saleStatus', 'disabled');
                          } else if (item.key === 'normal' && form.saleStatus === 'disabled') {
                            setField('saleStatus', 'in_stock');
                          }
                        }}
                        className={`p-3 rounded-lg border text-left transition flex flex-col justify-between ${
                          selected
                            ? `${item.border} ring-1 ring-indigo-400 font-semibold shadow-xs`
                            : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs">{item.label}</div>
                        <div className="text-[11px] text-slate-400 mt-1">{item.desc}</div>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2.5 px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] flex items-center justify-between">
                  <span className="text-slate-400">
                    联动库存状态：
                    <strong className="text-slate-200 ml-1">
                      {form.saleStatus === 'in_stock'
                        ? '🟢 库存待售'
                        : form.saleStatus === 'warming'
                        ? '⏳ 风控养号中'
                        : form.saleStatus === 'sold'
                        ? '已售出'
                        : form.saleStatus === 'self_use'
                        ? '自用留存'
                        : '🚫 不可售/封号报废'}
                    </strong>
                  </span>
                  <span className="text-amber-400/90 text-[11px]">
                    {form.accountStatus !== 'normal' ? '⚠️ 已自动移出待售状态' : '正常号可正常待售'}
                  </span>
                </div>

                {form.accountStatus === 'risk' && (() => {
                  const warmingTargetDays = getAccountWarmingTargetDays(form);
                  const cycleLabel = warmingTargetDays === 30 ? '30 天 / 1 个月' : '7 天';
                  return (
                  <div className="mt-2.5 px-3 py-2.5 rounded-lg bg-orange-950/40 border border-orange-500/40 text-[11px] text-orange-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-base shrink-0">🛡️</span>
                      <div>
                        <strong className="text-orange-300">风控重养模式已激活（观察期 {cycleLabel}）：</strong>
                        <span>所有养号观察期重置归零。基准起算时间：<code className="text-orange-200 font-mono">{form.createdAt || '即时'}</code></span>
                      </div>
                    </div>
                    {form.id > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const nowStr = formatLocalDateTime();
                            await callRpc('resetAccountWarmingTime', { id: form.id });
                            setField('createdAt', nowStr);
                            showToast(`已重新起算该账号的养号时间（从今天开始计算 ${cycleLabel} 观察期）！`);
                          } catch (err: any) {
                            showToast('重置养号时间失败: ' + (err?.message || err), 'error');
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-orange-600/30 hover:bg-orange-600/50 text-orange-100 border border-orange-500/40 text-[10.5px] font-semibold whitespace-nowrap transition self-start sm:self-center cursor-pointer"
                        title={`点击重置当前账号的入库起算时间为今天，重新计算 ${cycleLabel} 观察期`}
                      >
                        🔄 重新起算养号时间 (重置为今天)
                      </button>
                    )}
                  </div>
                  );
                })()}
              </div>

              {/* Bound Games / Services */}
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
                <label className="text-xs font-semibold text-slate-200 block">
                  🎮 绑定游戏 / 业务名称 (支持多游戏，英文逗号分隔)
                </label>
                <input
                  type="text"
                  value={form.gameTags}
                  onChange={(e) => setField('gameTags', e.target.value)}
                  placeholder="例如：部落冲突(COC) 14本, 荒野乱斗, Steam..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                />
                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5">
                    常用热门游戏快速添加（点击添加/追加标签）：
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_GAME_PRESETS.map((game) => (
                      <button
                        key={game}
                        type="button"
                        onClick={() => {
                          const current = (form.gameTags || '')
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          if (!current.includes(game)) {
                            setField('gameTags', current.length ? `${form.gameTags}, ${game}` : game);
                          }
                        }}
                        className="px-2 py-1 rounded-md text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                      >
                        + {game}
                      </button>
                    ))}
                    {form.gameTags && (
                      <button
                        type="button"
                        onClick={() => setField('gameTags', '')}
                        className="px-2 py-1 rounded-md text-[11px] bg-slate-800/60 hover:bg-rose-500/20 text-rose-300 border border-slate-700 transition"
                      >
                        清空游戏
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Game Issue / Ban / Hijack Notes */}
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-200 block">
                    📝 游戏异常 / 封号 / 被盗找回详细说明
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nowStamp = formatLocalDateTime().slice(0, 16);
                      const prefix = `[${nowStamp}] `;
                      setField('issueNotes', form.issueNotes ? `${prefix}${form.issueNotes}` : prefix);
                    }}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    + 插入时间戳
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={form.issueNotes}
                  onChange={(e) => setField('issueNotes', e.target.value)}
                  placeholder="详细记录具体问题，例如：&#10;• 2026-11 原号主通过申诉找回，密码已失效&#10;• COC 游戏内封号至 2030 年，Google 账号本身正常&#10;• 登录游戏需要二级安全密码&#10;• 区服受限无法充值..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {activeTab === 'rt' && (
            <div className="space-y-4">
              {form.id > 0 && !isMobileEnvironment && (
                <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/30 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="text-slate-300 leading-relaxed flex-1 min-w-56">
                    <span className="font-semibold text-cyan-200">
                      JSON 缺失、报错或 RT 失效？
                    </span>{' '}
                    点击右侧按钮在独立浏览器一键重新授权，自动获取最新完整 RT JSON 覆盖保存并实测 200/403。
                    <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-cyan-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoLoginOAuth}
                        onChange={(e) => setAutoLoginOAuth(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-950 text-cyan-500"
                      />
                      🕶 后台静默完成 Google 登录、2FA 与权限允许（不控制鼠标；遇扫码/手机验证再打开窗口）
                    </label>
                  </div>
                  {fetchingRtOAuth ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-200 border border-cyan-500/35">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        后台获取RT中...
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          drawerOAuthSeqRef.current += 1;
                          setFetchingRtOAuth(false);
                          try {
                            await callRpc('cancelBuiltInOAuth', { accountId: form.id });
                          } catch {
                            // ignore
                          }
                          showToast('⏹ 已中断该账号的 OAuth 授权等待', 'warning');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold transition"
                      >
                        <X className="w-3.5 h-3.5" />
                        中断等待
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        const seq = ++drawerOAuthSeqRef.current;
                        setFetchingRtOAuth(true);
                        showToast(
                          autoLoginOAuth
                            ? `🕶 已在后台为 ${form.email} 静默发起登录与 OAuth 授权（不控制鼠标）`
                            : `⚡ 已在 ${form.email} 的独立浏览器发起授权，点击「允许」即自动写入最新 RT JSON`,
                          'success'
                        );
                        try {
                          const res = await callRpc<BuiltInOAuthResult>('startBuiltInOAuth', {
                            accountId: form.id,
                            clientId: '',
                            clientSecret: '',
                            scopes: '',
                            autoLogin: autoLoginOAuth,
                            closeBrowserOnSuccess: false,
                            fallbackToVisibleOnManual: true,
                          });
                          if (drawerOAuthSeqRef.current !== seq) return;
                          if (res.success && res.updatedAccount) {
                            const u = res.updatedAccount;
                            setForm((prev) => ({
                              ...prev,
                              rtJson: u.rtJson,
                              rtToken: u.rtToken,
                              rtStatus: u.rtStatus,
                              rtTier: u.rtTier,
                              rtEmailMatch: u.rtEmailMatch,
                              gcpStatus: u.gcpStatus,
                              gcpProjectId: u.gcpProjectId,
                              gcpExpiryDate: u.gcpExpiryDate,
                              gcpNotes: u.gcpNotes,
                            }));
                            onSaved(u);
                            const gcpLabel = GCP_STATUS_MAP[u.gcpStatus]?.label || u.gcpStatus;
                            showToast(`✅ 已成功重新获取完整 RT JSON 并实测：${gcpLabel}`, 'success');
                          } else {
                            showToast(
                              res.errorMessage || 'OAuth 授权未完成或已中断',
                              'warning'
                            );
                          }
                        } catch (err: any) {
                          if (drawerOAuthSeqRef.current === seq) {
                            showToast(err.message || '重新获取 RT JSON 失败', 'error');
                          }
                        } finally {
                          if (drawerOAuthSeqRef.current === seq) {
                            setFetchingRtOAuth(false);
                          }
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold shadow-sm shrink-0 transition"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      重新授权获取 RT JSON
                    </button>
                  )}
                </div>
              )}

              {form.id > 0 && !isMobileEnvironment && (
                <div className="p-3 rounded-xl bg-slate-900/90 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="text-slate-300 leading-relaxed flex-1 min-w-56">
                    <span className="font-semibold text-indigo-300">
                      ⚡ 反重力首次登录扫码与 [Verify] 外链接管
                    </span>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      反重力弹出的 [Verify] 默认会打开系统 Edge 导致一次性扫码凭据失效。开启接管后，所有验证外链将直达当前账号独立指纹浏览器，完整呈现手机扫码与通行密钥验证！
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={togglingInterception}
                      onClick={async () => {
                        setTogglingInterception(true);
                        try {
                          const res = await callRpc<{ success: boolean; enabled: boolean }>('toggleUrlInterception', {
                            enable: !urlInterceptionActive,
                          });
                          setUrlInterceptionActive(res?.enabled ?? false);
                          if (res?.enabled) {
                            showToast(
                              '🎉 反重力外链接管已开启：在反重力点击 [Verify] 将直接在此隔离浏览器打开，阻止 Edge 消耗一次性票据！',
                              'success'
                            );
                          } else {
                            showToast('已关闭反重力外链接管，已恢复系统默认浏览器', 'warning');
                          }
                        } catch (err: any) {
                          showToast(err.message || '切换外链接管状态失败', 'error');
                        } finally {
                          setTogglingInterception(false);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                        urlInterceptionActive
                          ? 'bg-emerald-600/25 text-emerald-300 border-emerald-500/40 hover:bg-emerald-600/35'
                          : 'bg-amber-600/20 text-amber-200 border-amber-500/40 hover:bg-amber-600/30'
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {urlInterceptionActive ? '反重力外链接管：已开启 ✓' : '一键开启反重力 [Verify] 外链接管'}
                    </button>
                  </div>
                </div>
              )}

              {form.id > 0 && !isMobileEnvironment && (form.rtJson || form.rtToken) && (
                <div className="p-3 rounded-xl bg-slate-900/90 border border-blue-500/30 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="text-slate-300 leading-relaxed flex-1 min-w-56">
                    <span className="font-semibold text-blue-300">
                      🔄 一键注入 RT → 切换反重力账号
                    </span>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      直接将此账号的 RT 写入反重力凭据文件，完全绕过 Verify/webapproval 流程，不触发 Google 风控。注入后重启 Antigravity 即可自动使用此账号。
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={injectingRt}
                      onClick={async () => {
                        setInjectingRt(true);
                        try {
                          const res = await callRpc<{ success: boolean; message: string }>('injectRtIntoAntigravity', {
                            accountId: form.id,
                          });
                          if (res?.success) {
                            showToast(res.message.split('\n')[0], 'success');
                          } else {
                            showToast(res?.message || '注入失败', 'error');
                          }
                        } catch (err: any) {
                          showToast(err.message || '注入 RT 到反重力失败', 'error');
                        } finally {
                          setInjectingRt(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition bg-blue-600/25 text-blue-300 border-blue-500/40 hover:bg-blue-600/35"
                    >
                      {injectingRt ? (
                        <span className="animate-pulse">注入中...</span>
                      ) : (
                        <>🔄 注入 RT 到反重力</>
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    反重力（Antigravity）RT 状态
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(RT_STATUS_MAP).map(([key, meta]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setField('rtStatus', key)}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium border transition ${
                          form.rtStatus === key
                            ? meta.badgeClass
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {meta.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    账号套餐 / 额度等级
                  </label>
                  <div className="flex gap-1.5 mb-2">
                    {['Free', 'Pro', 'Ultra', 'Trial'].map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setField('rtTier', tier)}
                        className={`flex-1 py-1.5 rounded-lg text-xs border transition ${
                          form.rtTier === tier
                            ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40 font-medium'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={form.rtTier}
                    onChange={(e) => setField('rtTier', e.target.value)}
                    placeholder="或自定义填写等级/配额说明..."
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {emailMismatch && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">串号警告：JSON 内的邮箱与当前账号不一致！</div>
                    <div className="text-rose-300/90 mt-0.5">
                      JSON 内识别到邮箱{' '}
                      <span className="font-mono underline">
                        {rtInspect?.extractedEmail || form.rtEmailMatch}
                      </span>
                      ，而当前编辑账号为 <span className="font-mono underline">{form.email}</span>。
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    反重力登录 RT JSON 内容
                  </label>
                  <div className="flex items-center gap-2">
                    {form.id > 0 && (form.rtJson || form.rtToken) && (
                      <button
                        type="button"
                        disabled={checkingGcp}
                        onClick={async () => {
                          setCheckingGcp(true);
                          try {
                            const res = await callRpc<GcpInspectResult>('inspectAccountGcp', {
                              accountId: form.id,
                            });
                            if (res.updatedAccount) {
                              setForm((prev) => ({
                                ...prev,
                                rtStatus: res.updatedAccount!.rtStatus,
                                rtTier: res.updatedAccount!.rtTier,
                                gcpStatus: res.updatedAccount!.gcpStatus,
                                gcpProjectId: res.updatedAccount!.gcpProjectId,
                                gcpExpiryDate: res.updatedAccount!.gcpExpiryDate,
                                gcpNotes: res.updatedAccount!.gcpNotes,
                              }));
                              onSaved(res.updatedAccount);
                            }
                            if (res.success) {
                              const label =
                                GCP_STATUS_MAP[res.detectedStatus]?.label || res.detectedStatus;
                              showToast(`RT 实测完成：${label} (${res.summaryNote})`, 'success');
                            } else {
                              showToast(res.errorMessage || 'RT 实测未通过', 'warning');
                            }
                          } catch (err: any) {
                            showToast(err.message || '实测 RT 失败', 'error');
                          } finally {
                            setCheckingGcp(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-cyan-600/25 hover:bg-cyan-600/40 disabled:opacity-50 text-cyan-200 border border-cyan-500/35"
                        title="直接调用反重力 loadCodeAssist 接口实测该 RT 返回 200 可用还是 403 GCP被封"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checkingGcp ? 'animate-spin' : ''}`} />
                        {checkingGcp ? '实测中...' : '实测 RT (200/403)'}
                      </button>
                    )}
                    {(form.rtToken.trim() || form.rtJson.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          const agy = buildAgyTokenJson(
                            form.rtToken,
                            form.rtJson,
                            form.email,
                            true
                          );
                          if (agy) {
                            copyToClipboard(agy);
                            showToast(
                              '已复制 agy/Magpie 导入 JSON（可直接粘贴到 Magpie 导入框）',
                              'success'
                            );
                          } else {
                            showToast('未检测到有效的 refresh_token', 'warning');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-500/40"
                        title="按新版 agy/Magpie 令牌 JSON 格式一键复制（可直接粘贴到 Magpie「导入…」框）"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        复制 agy/Magpie JSON
                      </button>
                    )}
                    {form.rtToken.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          const rebuilt = JSON.stringify(
                            {
                              email: form.email,
                              refresh_token: form.rtToken.trim(),
                              client_id:
                                '1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com',
                              client_secret: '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',
                              ...(form.rtTier ? { tier: form.rtTier } : {}),
                            },
                            null,
                            2
                          );
                          setField('rtJson', rebuilt);
                          showToast('已用当前 Refresh Token 重建标准 RT JSON，点击底部保存即可生效', 'success');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35"
                        title="当仅有 refresh_token 或旧 JSON 损坏时，用现有 RT 一键重建标准 JSON 结构"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        用RT重建JSON
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleInspectAndFormatRt}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      校验并格式化 JSON
                    </button>
                    {form.rtToken && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.rtToken);
                          showToast('已单独复制 refresh_token');
                        }}
                        className="px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        仅复制 RT 值
                      </button>
                    )}
                    {form.rtJson && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.rtJson);
                          showToast('已复制完整 RT JSON');
                        }}
                        className="px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        复制完整 JSON
                      </button>
                    )}
                    {(form.rtJson || form.rtToken || form.rtStatus !== 'none') && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({
                            ...prev,
                            rtJson: '',
                            rtToken: '',
                            rtEmailMatch: '',
                            rtStatus: 'none',
                          }));
                          setRtInspect(null);
                          showToast('已清空 RT 与 JSON 字段，点击底部「保存修改」即彻底清除', 'warning');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30"
                        title="同时清空 RT JSON 和下方 Refresh Token，重置为未提取状态"
                      >
                        <Trash2 className="w-3 h-3" />
                        清空RT
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={13}
                  value={form.rtJson}
                  onChange={(e) => setField('rtJson', e.target.value)}
                  placeholder={`在此粘贴 agy/Magpie 或标准反重力 RT JSON（或直接粘贴裸 1//... token 后点校验），例如：\n{\n  "token": {\n    "refresh_token": "1//0g..."\n  },\n  "id_token_email": "${form.email || 'user@gmail.com'}"\n}`}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3.5 text-xs font-mono text-emerald-200/95 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  提取出的 Refresh Token（保存时会自动从上方 JSON 提取，也可单独粘贴）
                </label>
                <input
                  type="text"
                  value={form.rtToken}
                  onChange={(e) => setField('rtToken', e.target.value)}
                  placeholder="1//0g..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-300 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {activeTab === 'gcp' && (
            <div className="space-y-4">
              {form.id > 0 && (
                <div className="p-3.5 rounded-xl bg-cyan-950/25 border border-cyan-500/30 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-300 leading-relaxed">
                    <div className="font-semibold text-cyan-200">
                      双通道自动获取 GCP 与反重力受限状态（RT 直测 200/403 + 浏览器服务受限检测）
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      ① 若已录入或同步反重力 RT，将秒级直连 <code className="text-cyan-300">loadCodeAssist</code> + <code className="text-cyan-300">onboardUser</code> + <code className="text-cyan-300">fetchAvailableModels</code> 全链路实测返回 200（正常可用+识别套餐）还是 403/UNKNOWN（账号无权限/GCP被封）；② 若仅登录过独立养号浏览器但尚未提取 RT，未绑卡账号会标记为「待RT测403」，避免把反重力 403 号误判为正常可用。
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={checkingGcp}
                    onClick={async () => {
                      setCheckingGcp(true);
                      try {
                        const res = await callRpc<GcpInspectResult>('inspectAccountGcp', {
                          accountId: form.id,
                        });
                        if (res.updatedAccount) {
                          setForm((prev) => ({
                            ...prev,
                            rtStatus: res.updatedAccount!.rtStatus,
                            rtTier: res.updatedAccount!.rtTier,
                            gcpStatus: res.updatedAccount!.gcpStatus,
                            gcpProjectId: res.updatedAccount!.gcpProjectId,
                            gcpExpiryDate: res.updatedAccount!.gcpExpiryDate,
                            gcpNotes: res.updatedAccount!.gcpNotes,
                          }));
                          onSaved(res.updatedAccount);
                        }
                        if (res.success && res.updatedAccount) {
                          const label =
                            GCP_STATUS_MAP[res.detectedStatus]?.label || res.detectedStatus;
                          showToast(`已自动检测并保存 GCP 状态：${label}`, 'success');
                        } else {
                          showToast(res.errorMessage || '未能获取 GCP 状态', 'warning');
                        }
                      } catch (err: any) {
                        showToast(err.message || '检测 GCP 状态失败', 'error');
                      } finally {
                        setCheckingGcp(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white shrink-0 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingGcp ? 'animate-spin' : ''}`} />
                    {checkingGcp ? '正在后台检测...' : '立即自动检测 GCP'}
                  </button>
                </div>
              )}

              {/* 扫码验证 / GCP 官方申诉入口 */}
              {isValidationRequiredAccount(form) ? (
                <div className="p-3.5 rounded-xl border bg-amber-950/30 border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
                    <div className="text-xs text-slate-300">
                      <div className="font-semibold text-amber-200 flex items-center gap-2">
                        <span>该账号需完成谷歌扫码 / 手机二次验证（无需申诉）</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                        Google 返回 VALIDATION_REQUIRED（Verify your account to continue），并非封号或封 GCP。点击右侧将优先实时提取该号的一次性{' '}
                        <code className="text-amber-300">continue?plt=...</code> 验证直链并在隔离浏览器打开（含二维码/手机验证）；完成后点「测GCP」即可恢复。
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {onOpenVerifyUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenVerifyUrl(form, 'https://g.co/verifyaccount')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white shadow-sm shadow-amber-600/30 transition"
                        >
                          <span>📱 获取实时验证页 / 去扫码</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenVerifyUrl(form, 'https://myaccount.google.com/security-checkup')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                        >
                          <span>⚡ 安全检查</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : isRtExpiredAccount(form) ? (
                <div className="p-3.5 rounded-xl border bg-cyan-950/30 border-cyan-500/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Zap className="w-5 h-5 shrink-0 mt-0.5 text-cyan-400" />
                    <div className="text-xs text-slate-300">
                      <div className="font-semibold text-cyan-200 flex items-center gap-2">
                        <span>反重力 RT 已失效或被撤销（无需申诉）</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        OAuth 凭证提示 invalid_grant 或 Token 已过期，并非 GCP 违规封禁；请在「反重力RT」标签页点击「独立浏览器授权提取」即可秒级更新。
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('rt')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm shadow-cyan-600/30 transition"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>转到 RT 标签页重新授权</span>
                    </button>
                  </div>
                </div>
              ) : isRegionUnsupportedAccount(form) && !needsGcpAppealAction(form) ? (
                <div className="p-3.5 rounded-xl border bg-orange-950/30 border-orange-500/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-orange-400" />
                    <div className="text-xs text-slate-300">
                      <div className="font-semibold text-orange-200 flex items-center gap-2">
                        <span>该账号归属地或当前节点不被反重力支持（无需申诉）</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                        {getUnsupportedAntigravityRegion(form.region)
                          ? `当前标记地区为「${getUnsupportedAntigravityRegion(form.region)}」（反重力不支持中国大陆/香港/澳门/俄罗斯/白俄罗斯等地区）。`
                          : 'Google 返回地区受限（UNSUPPORTED_LOCATION）。'}
                        请确认账号 Terms 归属地，或通过下方提交关联国家改区申请（亦或切换欧美/日/新住宅代理后重测）。
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {onOpenVerifyUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenVerifyUrl(form, 'https://policies.google.com/country-association-form')
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-orange-600 hover:bg-orange-500 text-white shadow-sm shadow-orange-600/30 transition"
                        >
                          <span>🌍 申请关联国家改区</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenVerifyUrl(form, 'https://policies.google.com/terms')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                        >
                          <span>📜 查看Terms归属地</span>
                        </button>
                        {!isMobileEnvironment && form.id > 0 && (
                          <button
                            type="button"
                            disabled={fetchingRegion}
                            onClick={handleDrawerFetchRegion}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/40 transition disabled:opacity-50"
                          >
                            {fetchingRegion ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Globe className="w-3.5 h-3.5" />
                            )}
                            <span>{fetchingRegion ? '后台查询中...' : '🌍 后台自动查地区'}</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ) : onOpenAppealModal ? (
                <div
                  className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                    needsGcpAppealAction(form)
                      ? 'bg-rose-950/30 border-rose-500/40'
                      : 'bg-slate-950/80 border-slate-800'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        needsGcpAppealAction(form)
                          ? 'text-rose-400'
                          : 'text-amber-400'
                      }`}
                    />
                    <div className="text-xs text-slate-300">
                      <div className="font-semibold text-slate-100 flex items-center gap-2">
                        <span>GCP 与反重力官方解封申诉通道</span>
                        {needsGcpAppealAction(form) && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35">
                            当前账号存在异常/受限
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        支持在当前账号独立隔离浏览器（带登录态免重新输入密码）或本机默认浏览器中直接打开官方申诉表单。
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenAppealModal(form)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white shadow-sm shadow-rose-600/30 transition shrink-0"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>打开封禁申诉网页...</span>
                  </button>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  GCP（Google Cloud）当前状态
                </label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {Object.entries(GCP_STATUS_MAP).map(([key, meta]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setField('gcpStatus', key)}
                      className={`py-2 px-3 rounded-lg text-xs font-medium border transition text-left flex items-center gap-2 ${
                        form.gcpStatus === key
                          ? meta.badgeClass
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                      <span className="truncate">{meta.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">GCP 项目 ID (Project ID)</label>
                  <input
                    type="text"
                    value={form.gcpProjectId}
                    onChange={(e) => setField('gcpProjectId', e.target.value)}
                    placeholder="如 my-gen-lang-client-01234"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">赠金 / 试用预计到期日</label>
                  <input
                    type="date"
                    value={form.gcpExpiryDate}
                    onChange={(e) => setField('gcpExpiryDate', e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  GCP 问题详情 / 风控申诉记录 / 绑卡尾号备注
                </label>
                <textarea
                  rows={6}
                  value={form.gcpNotes}
                  onChange={(e) => setField('gcpNotes', e.target.value)}
                  placeholder="记录具体问题，例如：绑虚拟卡尾号 4821 触发结算账户风控需提交账单申诉 / Vertex AI 配额为 0 / API 403 等..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {activeTab === 'openai' && (
            <div className="space-y-4">
              <div
                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  form.platform === 'claude'
                    ? 'bg-orange-950/25 border-orange-500/30'
                    : 'bg-emerald-950/25 border-emerald-500/30'
                }`}
              >
                <div
                  className={`text-xs ${
                    form.platform === 'claude' ? 'text-orange-200' : 'text-emerald-200'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <Sparkles
                      className={`w-4 h-4 ${
                        form.platform === 'claude' ? 'text-orange-400' : 'text-emerald-400'
                      }`}
                    />
                    <span>
                      {form.platform === 'claude'
                        ? '✴️ Claude / Anthropic 专属套餐、SessionKey 与 API Key 管理'
                        : 'OpenAI / ChatGPT 专属套餐与凭证管理'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {form.platform === 'claude'
                      ? '支持管理 Claude Pro ($20) / Claude Max (5x/20x) / Team 套餐、sk-ant-sid01-... 网页 SessionKey 及 sk-ant-api03-... API Key 联网验活'
                      : '支持管理 Plus / Pro ($200) / Team 套餐、到期提醒、Session AccessToken (JWT) 自动解析与 sk-... API Key 联网验活'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={checkingOpenAi}
                  onClick={handleLiveProbeOpenAi}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg disabled:opacity-50 text-white text-xs font-medium transition shadow-md ${
                    form.platform === 'claude'
                      ? 'bg-orange-600 hover:bg-orange-500 shadow-orange-600/20'
                      : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingOpenAi ? 'animate-spin' : ''}`} />
                  {checkingOpenAi ? '实测凭证中...' : '⚡ 实测凭证/API Key'}
                </button>
              </div>

              {/* Subscription Plan */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  {form.platform === 'claude' ? 'Claude 订阅套餐等级' : 'ChatGPT 订阅套餐等级'}
                </label>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {Object.entries(
                    form.platform === 'claude' ? CLAUDE_PLAN_MAP : OPENAI_PLAN_MAP
                  ).map(([key, meta]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setField('openaiPlan', key)}
                      className={`py-2 px-3 rounded-lg text-xs font-medium border text-left transition flex items-center gap-2 ${
                        (form.openaiPlan || 'free') === key
                          ? meta.badgeClass
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                      <span>{meta.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">登录授权方式</label>
                  <select
                    value={
                      form.openaiAuthType ||
                      (form.platform === 'claude' ? 'google_sso' : 'password')
                    }
                    onChange={(e) => setField('openaiAuthType', e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    {Object.entries(
                      form.platform === 'claude' ? CLAUDE_AUTH_MAP : OPENAI_AUTH_MAP
                    ).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {form.platform === 'claude'
                      ? 'Claude Pro / Max / Team 订阅到期日（选填）'
                      : 'Plus / Pro / Team 订阅到期日（选填）'}
                  </label>
                  <input
                    type="date"
                    value={form.openaiPlanExpireAt || ''}
                    onChange={(e) => setField('openaiPlanExpireAt', e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* OpenAI / Claude API Key */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-300">
                    {form.platform === 'claude'
                      ? 'Anthropic API Key（sk-ant-api03-...，选填）'
                      : 'OpenAI API Key（sk-proj-... / sk-...，选填）'}
                  </label>
                  {form.openaiApiKey && (
                    <button
                      type="button"
                      onClick={() => {
                        copyToClipboard(form.openaiApiKey);
                        showToast('已复制 API Key');
                      }}
                      className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
                    >
                      <Copy className="w-3 h-3" />
                      复制 API Key
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={form.openaiApiKey || ''}
                  onChange={(e) => setField('openaiApiKey', e.target.value)}
                  placeholder={
                    form.platform === 'claude'
                      ? '粘贴 sk-ant-api03-... 密钥（AES-256 加密存储，支持直连 api.anthropic.com 一键验活）'
                      : '粘贴 sk-... 密钥（AES-256 加密存储，支持一键测活）'
                  }
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-emerald-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* AccessToken / SessionKey / Session JSON */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-medium text-slate-300">
                    {form.platform === 'claude'
                      ? 'Claude 网页 SessionKey（sk-ant-sid01-...）或 OAuth Token'
                      : 'ChatGPT AccessToken (JWT) 或 Session JSON（chatgpt.com/api/auth/session）'}
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleInspectOpenAi}
                      className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs transition"
                    >
                      {form.platform === 'claude' ? '校验 SessionKey / 凭证' : '解析 JWT 套餐与到期日'}
                    </button>
                    {form.openaiAccessToken && (
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.openaiAccessToken);
                          showToast(
                            form.platform === 'claude'
                              ? '已复制 Claude SessionKey'
                              : '已复制 AccessToken'
                          );
                        }}
                        className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
                      >
                        <Copy className="w-3 h-3" />
                        复制
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={form.openaiAccessToken || ''}
                  onChange={(e) => setField('openaiAccessToken', e.target.value)}
                  placeholder={
                    form.platform === 'claude'
                      ? '支持直接粘贴 claude.ai Cookie 中的 sessionKey (sk-ant-sid01-...) 或 Claude Code OAuth Token'
                      : '支持直接粘贴 eyJhbGci... 格式 AccessToken，或粘贴 https://chatgpt.com/api/auth/session 完整 JSON（点击上方「解析」自动提取套餐等级与过期时间）'
                  }
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                {openAiInspect && (
                  <div
                    className={`mt-2 p-2.5 rounded-lg border text-xs ${
                      openAiInspect.isValid
                        ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
                        : 'bg-rose-950/30 border-rose-500/35 text-rose-200'
                    }`}
                  >
                    {openAiInspect.isValid ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          ✓ 识别套餐：
                          <strong>
                            {OPENAI_PLAN_MAP[openAiInspect.detectedPlan]?.label ||
                              openAiInspect.detectedPlan}
                          </strong>
                        </span>
                        {openAiInspect.extractedEmail && (
                          <span>邮箱：{openAiInspect.extractedEmail}</span>
                        )}
                        {openAiInspect.expireAt && <span>到期：{openAiInspect.expireAt}</span>}
                        {openAiInspect.apiStatusNote && (
                          <span>实测：{openAiInspect.apiStatusNote}</span>
                        )}
                      </div>
                    ) : (
                      <span>⚠️ {openAiInspect.errorMessage}</span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  ChatGPT / OpenAI 专属备注（如：绑卡信息、Team 工作区名称、API 额度）
                </label>
                <textarea
                  rows={3}
                  value={form.openaiNotes || ''}
                  onChange={(e) => setField('openaiNotes', e.target.value)}
                  placeholder="记录如：美区 Apple 内购 Plus / Team 母号邀请席位 / Tier-4 API 账单额度..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}

          {activeTab === 'sale' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  账号库存 / 流转状态
                </label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {Object.entries(SALE_STATUS_MAP).map(([key, meta]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setField('saleStatus', key)}
                      className={`py-2 px-3 rounded-lg text-xs font-medium border transition ${
                        form.saleStatus === key
                          ? meta.badgeClass
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {meta.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">售出类型</label>
                  <select
                    value={form.saleType}
                    onChange={(e) => setField('saleType', e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">未选择</option>
                    <option value="full">整号售出</option>
                    <option value="rt_only">仅售反重力 RT</option>
                    <option value="gcp_only">仅售 GCP</option>
                    <option value="bundle">整号 + RT + GCP 打包</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <BuyerSelectField
                    value={form.buyerInfo}
                    onChange={(val) => setField('buyerInfo', val)}
                    recentBuyers={effectiveRecentBuyers}
                    label="买家联系平台与买家 ID（QQ、微信、闲鱼、卡网等）"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">进价成本（元）</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.costPrice ?? ''}
                    onChange={(e) =>
                      setField('costPrice', e.target.value === '' ? null : parseFloat(e.target.value))
                    }
                    placeholder="0.00"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs text-slate-400">售出价格（元）</label>
                    {profit !== null && (
                      <span
                        className={`text-xs font-mono ${
                          profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        单号净利: {profit >= 0 ? `+¥${profit}` : `-¥${Math.abs(profit)}`}
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    value={form.salePrice ?? ''}
                    onChange={(e) =>
                      setField('salePrice', e.target.value === '' ? null : parseFloat(e.target.value))
                    }
                    placeholder="0.00"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">售后质保约定 / 出号备注</label>
                <textarea
                  rows={3}
                  value={form.saleNotes}
                  onChange={(e) => setField('saleNotes', e.target.value)}
                  placeholder="例如：首登包活24小时，买家自备德国住宅IP..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Live Delivery Preview on Sale Tab */}
              {form.id > 0 && form.email && (
                <div className="p-3.5 rounded-xl bg-slate-950 border border-indigo-500/30 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-indigo-200 flex items-center gap-1.5">
                      <ShoppingBag className="w-3.5 h-3.5 text-indigo-400" />
                      <span>实时出号交付卡密（随时一键复制）：</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCopyDeliveryLine}
                        className="px-2.5 py-1 rounded-md bg-indigo-600/30 hover:bg-indigo-600/50 text-[11px] font-semibold text-indigo-200 border border-indigo-500/40 transition active:scale-95 cursor-pointer"
                        title="仅复制卡密串"
                      >
                        复制卡密
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyDeliveryCard}
                        className="px-2.5 py-1 rounded-md bg-emerald-600/30 hover:bg-emerald-600/50 text-[11px] font-semibold text-emerald-200 border border-emerald-500/40 transition active:scale-95 cursor-pointer"
                        title="复制卡密+格式说明"
                      >
                        复制卡密+说明
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyFormatExplanation}
                        className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-300 border border-slate-700 transition cursor-pointer"
                        title="复制格式说明"
                      >
                        复制格式说明
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowFormatConfig((prev) => !prev)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                          showFormatConfig
                            ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                        }`}
                        title="切换预设格式或自定义修改字段占位符"
                      >
                        <Settings className="w-3 h-3 text-amber-400" />
                        <span>修改格式 ▾</span>
                      </button>
                      {onOpenSale && form.saleStatus !== 'sold' && (
                        <button
                          type="button"
                          onClick={handleOpenSaleModalFromDrawer}
                          className="px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 text-[11px] font-semibold text-emerald-300 border border-emerald-500/30 transition cursor-pointer"
                        >
                          立即登记出号
                        </button>
                      )}
                    </div>
                  </div>
                  <pre className="text-xs font-mono text-indigo-300 whitespace-pre-wrap break-all bg-slate-900 p-2.5 rounded-lg border border-slate-800 select-all">
                    {liveDeliveryLine}
                  </pre>

                  {/* Format Template Editor / Customizer on Sale Tab */}
                  {showFormatConfig && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">快速预设：</span>
                        {EXPORT_TEMPLATE_PRESETS.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            onClick={() => setExportTemplate(p.value)}
                            className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                              exportTemplate === p.value
                                ? 'bg-indigo-500/25 text-indigo-300 border-indigo-500/50 font-medium'
                                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={exportTemplate}
                          onChange={(e) => setExportTemplate(e.target.value)}
                          placeholder="{email}----{password}----{twoFaSecret}"
                          className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-indigo-200 focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={handleSaveAsDefaultTemplate}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] whitespace-nowrap transition cursor-pointer"
                          title="将当前格式保存为系统全局默认拷串模板"
                        >
                          设为全局默认
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500 font-mono">
                          <span>常用变量：</span>
                          {[
                            '{email}',
                            '{password}',
                            '{recoveryEmail}',
                            '{twoFaSecret}',
                            '{rtToken}',
                            '{agyJson}',
                            '{openaiPlan}',
                            '{openaiApiKey}',
                            '{regYear}',
                            '{region}',
                            '{notes}',
                            '{buyerInfo}',
                            '{salePrice}',
                          ].map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() =>
                                setExportTemplate((prev) => (prev ? `${prev}----${v}` : v))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-indigo-950/60 text-slate-400 hover:text-indigo-300 border border-slate-800 transition cursor-pointer"
                            >
                              +{v}
                            </button>
                          ))}
                        </div>

                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={fillEmptyPlaceholder}
                            onChange={(e) => setFillEmptyPlaceholder(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-950 text-indigo-500"
                          />
                          <span>缺失项补“无”防错位</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {form.deliverySnapshot && (
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      历史出号交付快照（售出时间：{form.soldAt || '已记录'}）
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const exp = getExportTemplateExplanation(form.deliverySnapshot || '');
                          copyToClipboard(exp);
                          showToast('已复制买家格式说明指南！', 'success');
                        }}
                        className="text-xs text-indigo-400 hover:text-indigo-300 transition cursor-pointer"
                        title="复制发给顾客的格式说明"
                      >
                        📖 格式说明
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const card = generateCustomerDeliveryCard(form.deliverySnapshot || '', '{email}----{password}----{twoFaSecret}');
                          copyToClipboard(card);
                          showToast('已复制买家完整交付卡片！', 'success');
                        }}
                        className="text-xs text-emerald-400 hover:text-emerald-300 transition cursor-pointer"
                        title="复制带格式说明的买家完整交付卡"
                      >
                        💌 完整交付卡
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          copyToClipboard(form.deliverySnapshot);
                          showToast('已复制交付快照');
                        }}
                        className="text-xs text-slate-400 hover:text-slate-300 cursor-pointer"
                      >
                        复制快照
                      </button>
                    </div>
                  </div>
                  <pre className="text-xs font-mono text-slate-400 whitespace-pre-wrap break-all bg-slate-900 p-2.5 rounded-lg border border-slate-800">
                    {form.deliverySnapshot}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-800 bg-slate-950/80">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span className="text-[11px] sm:text-xs text-slate-500 truncate">
              {form.updatedAt ? `更新: ${form.updatedAt}` : '新建记录'}
            </span>
            {form.id > 0 && form.email && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyDeliveryLine}
                  title={`点击直接复制出号卡密串：\n${liveDeliveryLine}\n右键直接复制买家卡密+格式说明`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleCopyDeliveryCard();
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-300 bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-700/50 transition cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制出号信息</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyDeliveryCard}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-300 bg-emerald-950/50 hover:bg-emerald-900/50 border border-emerald-700/40 transition cursor-pointer"
                  title="复制买家卡密+格式说明"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>发货卡片</span>
                </button>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 transition whitespace-nowrap cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-5 py-2 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 transition shadow-lg shadow-indigo-600/20 whitespace-nowrap cursor-pointer"
            >
              {saving ? '保存中...' : '保存修改'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
