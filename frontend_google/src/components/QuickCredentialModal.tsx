import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Zap,
  Wand2,
  ClipboardPaste,
  Copy,
  ShieldCheck,
  ShieldAlert,
  Eye,
  EyeOff,
  Check,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import {
  AccountDto,
  PINNED_PHONE,
  PINNED_RECOVERY_EMAIL,
  SECURITY_STATUS_MAP,
  TotpPreviewResult,
  computeAutoSecurityStatus,
  extractBackupCodesClient,
  normalizeTwoFaClient,
} from '../types';
import { callRpc, copyToClipboard, generateStrongPassword, isMobileEnvironment } from '../rpc';

export type QuickFocusField = 'password' | 'twoFaSecret' | 'recoveryEmail';

interface QuickCredentialModalProps {
  isOpen: boolean;
  account: AccountDto | null;
  allAccounts: AccountDto[];
  focusField?: QuickFocusField;
  totpRemaining: number;
  smartTotpCopy: boolean;
  onClose: () => void;
  onSaved: (updated: AccountDto) => void;
  onOpenFullDrawer: (acc: AccountDto) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const RECENT_REC_KEY = 'ag_recent_recovery_emails_v1';

function loadSavedRecentRecoveries(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_REC_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.includes('@')) : [];
  } catch {
    return [];
  }
}

function recordRecentRecovery(email: string) {
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) return;
  try {
    const prev = loadSavedRecentRecoveries().filter((x) => x.toLowerCase() !== clean);
    localStorage.setItem(RECENT_REC_KEY, JSON.stringify([clean, ...prev].slice(0, 5)));
  } catch {
    // ignore
  }
}

export const QuickCredentialModal: React.FC<QuickCredentialModalProps> = ({
  isOpen,
  account,
  allAccounts,
  focusField = 'password',
  totpRemaining,
  smartTotpCopy,
  onClose,
  onSaved,
  onOpenFullDrawer,
  showToast,
}) => {
  const [pwd, setPwd] = useState('');
  const [showPwd, setShowPwd] = useState(true);
  const [twoFa, setTwoFa] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryPwd, setRecoveryPwd] = useState('');
  const [phone, setPhone] = useState('');
  const [backupCodes, setBackupCodes] = useState('');
  const [showRecPwd, setShowRecPwd] = useState(false);
  const [devicesCleared, setDevicesCleared] = useState(false);
  const [forceSecured, setForceSecured] = useState(false);
  const [saving, setSaving] = useState(false);

  const [totpPreview, setTotpPreview] = useState<TotpPreviewResult | null>(null);

  const pwdRef = useRef<HTMLInputElement | null>(null);
  const twoFaRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<HTMLInputElement | null>(null);

  // Initialize ONLY when modal opens or switches target account ID — never wiped by background TOTP polling!
  useEffect(() => {
    if (!isOpen || !account) return;
    setPwd(account.password || '');
    setShowPwd(true);
    setTwoFa(account.twoFaSecret || '');
    setRecoveryEmail(account.recoveryEmail || '');
    setRecoveryPwd(account.recoveryPassword || '');
    setPhone(account.phone || '');
    setBackupCodes(account.backupCodes || '');
    setShowRecPwd(Boolean(account.recoveryPassword));
    setDevicesCleared(Boolean(account.secDevicesCleared));
    setForceSecured(false);
    setTotpPreview(null);

    const timer = window.setTimeout(() => {
      if (focusField === 'twoFaSecret') {
        twoFaRef.current?.focus();
        twoFaRef.current?.select();
      } else if (focusField === 'recoveryEmail') {
        recRef.current?.focus();
        recRef.current?.select();
      } else {
        pwdRef.current?.focus();
        pwdRef.current?.select();
      }
    }, 30);

    return () => window.clearTimeout(timer);
  }, [isOpen, account?.id, focusField]);

  // Live preview of edited 2FA secret (also refreshes when 30s TOTP window rolls over)
  const windowBucket = Math.floor(Date.now() / 30000);
  useEffect(() => {
    if (!isOpen || !account) return;
    const raw = twoFa.trim();
    if (!raw) {
      setTotpPreview(null);
      return;
    }

    let cancelled = false;
    callRpc<TotpPreviewResult>('previewTotp', { secret: raw })
      .then((res) => {
        if (!cancelled) setTotpPreview(res);
      })
      .catch(() => {
        if (!cancelled) setTotpPreview(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, account?.id, twoFa, windowBucket]);

  // Collect frequently used own recovery emails for 1-click fill
  const recentRecoveryCandidates = useMemo(() => {
    const set = new Set<string>();
    for (const saved of loadSavedRecentRecoveries()) {
      set.add(saved);
    }
    const freq = new Map<string, number>();
    for (const a of allAccounts) {
      if (a.secRecoveryChanged && a.recoveryEmail) {
        const k = a.recoveryEmail.trim().toLowerCase();
        freq.set(k, (freq.get(k) || 0) + 1);
      }
    }
    const sorted = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .map((x) => x[0]);
    for (const s of sorted) {
      set.add(s);
    }
    if (account?.recoveryEmail) {
      set.delete(account.recoveryEmail.trim().toLowerCase());
    }
    set.delete(PINNED_RECOVERY_EMAIL.toLowerCase());
    return Array.from(set).slice(0, 4);
  }, [allAccounts, account?.id, account?.recoveryEmail]);

  if (!isOpen || !account) return null;

  const pwdChangedNow = Boolean(pwd.trim()) && pwd.trim() !== account.password;
  const normTwoFa = normalizeTwoFaClient(twoFa);
  const origNormTwoFa = normalizeTwoFaClient(account.twoFaSecret || '');
  const twoFaChangedNow = normTwoFa !== origNormTwoFa;
  const recChangedNow =
    recoveryEmail.trim().toLowerCase() !== (account.recoveryEmail || '').trim().toLowerCase();
  const recPwdChangedNow = recoveryPwd.trim() !== (account.recoveryPassword || '').trim();
  const phoneChangedNow = phone.trim() !== (account.phone || '').trim();
  const backupCodesChangedNow = backupCodes.trim() !== (account.backupCodes || '').trim();
  const extractedBackupCodes = extractBackupCodesClient(backupCodes);

  const willSecPwd = account.secPwdChanged || pwdChangedNow;
  const willSecRec =
    account.secRecoveryChanged || (recChangedNow && Boolean(recoveryEmail.trim()));
  const willSec2fa = account.sec2faReset || (twoFaChangedNow && Boolean(normTwoFa));
  const willSecDev = devicesCleared;

  const anyCredentialEdited =
    pwdChangedNow || twoFaChangedNow || recChangedNow || recPwdChangedNow || phoneChangedNow || backupCodesChangedNow || willSecDev !== account.secDevicesCleared;

  const predictedStatus = forceSecured
    ? 'secured'
    : anyCredentialEdited
    ? computeAutoSecurityStatus(
        willSecPwd,
        willSecRec,
        willSec2fa,
        willSecDev,
        Boolean(normTwoFa),
        account.securityStatus
      )
    : (account.securityStatus as 'unmodified' | 'partial' | 'secured');

  const statusMeta = SECURITY_STATUS_MAP[predictedStatus] || SECURITY_STATUS_MAP.unmodified;

  const readClip = async (): Promise<string> => {
    const res = await callRpc<{ text: string }>('getClipboardText');
    return (res.text || '').trim();
  };

  const handleGenerateAndCopyPwd = async () => {
    const nextPwd = generateStrongPassword(14);
    setPwd(nextPwd);
    setShowPwd(true);
    await copyToClipboard(nextPwd);
    showToast('已生成 14 位强密码并复制到剪贴板！在浏览器改完后点下方保存即可', 'success');
  };

  const handlePasteField = async (target: 'pwd' | 'twoFa' | 'rec') => {
    try {
      const clip = await readClip();
      if (!clip) {
        showToast('剪贴板当前为空', 'warning');
        return;
      }
      if (target === 'pwd') {
        setPwd(clip);
        setShowPwd(true);
      } else if (target === 'twoFa') {
        setTwoFa(clip);
      } else {
        setRecoveryEmail(clip);
      }
    } catch {
      showToast('读取剪贴板失败，请直接使用 Ctrl+V 粘贴', 'warning');
    }
  };

  const pickBestCodeToCopy = (cur: string, _nxt: string) => {
    // RFC 6238 servers reject future codes (W+1). Always use CurrentTotp (W).
    return cur;
  };

  // 1-Click Super Action: Paste new 2FA from clipboard -> Save immediately -> Copy its 6-digit TOTP code!
  const handleOneClickPaste2faSaveAndCopy = async () => {
    setSaving(true);
    try {
      const clip = await readClip();
      if (!clip) {
        showToast('剪贴板为空！请先在 Google 页面复制新的 2FA 密钥', 'warning');
        return;
      }
      const inspect = await callRpc<TotpPreviewResult>('previewTotp', { secret: clip });
      if (!inspect.isValid) {
        setTwoFa(clip);
        setTotpPreview(inspect);
        showToast(`剪贴板内容不是有效的 2FA 密钥：${inspect.errorMessage}`, 'error');
        return;
      }

      if (recChangedNow && recoveryEmail.trim()) {
        recordRecentRecovery(recoveryEmail);
      }

      const updated = await callRpc<AccountDto>('quickUpdateCredentials', {
        id: account.id,
        password: pwd.trim() || account.password,
        recoveryEmail: recoveryEmail.trim(),
        recoveryPassword: recoveryPwd.trim(),
        phone: phone.trim(),
        backupCodes: backupCodes.trim(),
        twoFaSecret: clip,
        secDevicesCleared: devicesCleared,
        forceSecurityStatus: forceSecured ? 'secured' : undefined,
        changeNote: '极速换绑2FA自动保存',
      });

      const codeToCopy = pickBestCodeToCopy(updated.currentTotp, updated.nextTotp);
      if (codeToCopy) {
        await copyToClipboard(codeToCopy);
      }
      onSaved(updated);
      showToast(
        `新 2FA 已保存（安全状态：${
          SECURITY_STATUS_MAP[updated.securityStatus]?.shortLabel || updated.securityStatus
        }），已复制 6 位验证码 ${codeToCopy}，直接去浏览器粘贴验证！`,
        'success'
      );
      onClose();
    } catch (err: any) {
      showToast(err.message || '保存新 2FA 失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const submitSave = async (copyNewTotpAfterSave: boolean) => {
    if (!pwd.trim()) {
      showToast('登录密码不能为空', 'warning');
      pwdRef.current?.focus();
      return;
    }
    if (twoFa.trim() && totpPreview && !totpPreview.isValid) {
      showToast(`2FA 密钥格式不正确：${totpPreview.errorMessage}`, 'error');
      twoFaRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      if (recChangedNow && recoveryEmail.trim()) {
        recordRecentRecovery(recoveryEmail);
      }

      const updated = await callRpc<AccountDto>('quickUpdateCredentials', {
        id: account.id,
        password: pwd.trim(),
        recoveryEmail: recoveryEmail.trim(),
        recoveryPassword: recoveryPwd.trim(),
        phone: phone.trim(),
        backupCodes: backupCodes.trim(),
        twoFaSecret: twoFa.trim(),
        secDevicesCleared: devicesCleared,
        forceSecurityStatus: forceSecured ? 'secured' : undefined,
        changeNote: '极速修改凭证',
      });

      onSaved(updated);

      if (copyNewTotpAfterSave && updated.currentTotp) {
        const code = pickBestCodeToCopy(updated.currentTotp, updated.nextTotp);
        await copyToClipboard(code);
        showToast(
          `已保存并自动更新为「${
            SECURITY_STATUS_MAP[updated.securityStatus]?.shortLabel || updated.securityStatus
          }」！新 2FA 验证码 ${code} 已复制到剪贴板`,
          'success'
        );
      } else {
        showToast(
          `已保存更新！安全状态自动设为「${
            SECURITY_STATUS_MAP[updated.securityStatus]?.shortLabel || updated.securityStatus
          }」（旧凭证已归档）`,
          'success'
        );
      }
      onClose();
    } catch (err: any) {
      showToast(err.message || '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitSave(twoFaChangedNow && Boolean(normTwoFa));
        }}
        className="bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl w-full max-w-xl max-h-[94dvh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3 border-b border-slate-800 bg-slate-950/70 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-indigo-500/15 text-indigo-400 shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100 truncate">
                极速改密 · 换 2FA：{account.email}
              </h2>
              <p className="text-[11px] text-slate-400 line-clamp-1">
                保存后自动归档旧凭证，并自动更新「安全加固」状态
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Old Credential Quick-Verify Strip (Google asks for old pwd + old 2FA before changing!) */}
        <div className="px-3.5 sm:px-5 py-2 bg-slate-950/45 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[11px] text-slate-400">Google 改密前身份验证快捷复制：</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                copyToClipboard(account.email);
                showToast('已复制邮箱');
              }}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px]"
            >
              拷邮箱
            </button>
            {account.password && (
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(account.password);
                  showToast('已复制数据库中的当前原密码');
                }}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-200 border border-slate-700 text-[11px]"
                title="即使下方输入框已改成新密码，点此仍可复制数据库里的旧密码用于通过 Google 改密前验证"
              >
                拷原密码
              </button>
            )}
            {account.currentTotp && (
              <button
                type="button"
                onClick={() => {
                  const code = pickBestCodeToCopy(account.currentTotp, account.nextTotp);
                  copyToClipboard(code);
                  showToast(`已复制原 2FA 验证码: ${code}`);
                }}
                className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-mono text-[11px]"
              >
                原2FA码: {account.currentTotp} ({totpRemaining}s)
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 p-3.5 sm:p-5 space-y-4 overflow-y-auto">
          {/* 1. Password */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-200">登录密码</label>
                {pwdChangedNow && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px]">
                    ✓ 已修改（保存后原密码自动归档）
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleGenerateAndCopyPwd}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/35 text-[11px]"
                >
                  <Wand2 className="w-3 h-3" />
                  生成新强密码并复制
                </button>
                <button
                  type="button"
                  onClick={() => handlePasteField('pwd')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  粘贴
                </button>
              </div>
            </div>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <input
                  ref={pwdRef}
                  type={showPwd ? 'text' : 'password'}
                  value={pwd}
                  onChange={(e) => setPwd(e.target.value)}
                  placeholder="直接手动输入或生成新密码..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 pl-3 pr-8 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd(!showPwd)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  title={showPwd ? '隐藏明文' : '显示明文'}
                >
                  {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  copyToClipboard(pwd);
                  showToast('已复制输入框中的密码');
                }}
                className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="复制当前输入框密码"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 2. 2FA Secret */}
          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-200">
                  2FA 密钥（支持带空格密钥 / otpauth://）
                </label>
                {twoFaChangedNow && Boolean(normTwoFa) && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px]">
                    ✓ 新密钥已就绪
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleOneClickPaste2faSaveAndCopy}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/40 text-[11px] font-medium transition"
                  title="自动读取剪贴板中的新 2FA 密钥 → 保存入库 → 并把算出的 6 位验证码放进剪贴板供直接粘贴回 Google！"
                >
                  <Zap className="w-3 h-3 text-emerald-400" />
                  粘贴新2FA → 直接保存并拷6位码
                </button>
                <button
                  type="button"
                  onClick={() => handlePasteField('twoFa')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  粘贴到框内
                </button>
              </div>
            </div>

            <div className="flex gap-1.5">
              <input
                ref={twoFaRef}
                type="text"
                value={twoFa}
                onChange={(e) => setTwoFa(e.target.value)}
                placeholder="手动输入或粘贴 Google 给的 2FA 密钥，例如：abcd efgh ijkl mnop..."
                className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              {twoFa.trim() && (
                <button
                  type="button"
                  onClick={() => setTwoFa('')}
                  className="px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-400 hover:text-slate-200 border border-slate-700"
                  title="清空 2FA 密钥"
                >
                  清空
                </button>
              )}
            </div>

            {/* Live TOTP Preview of the input box */}
            {twoFa.trim() && totpPreview && (
              <div>
                {totpPreview.isValid ? (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
                    <span className="text-emerald-200">
                      {twoFaChangedNow ? '✨ 新密钥实时验证码：' : '当前密钥实时验证码：'}
                      <strong className="font-mono text-sm text-emerald-300 ml-1">
                        {totpPreview.currentTotp.slice(0, 3)} {totpPreview.currentTotp.slice(3)}
                      </strong>
                      <span className="text-emerald-400/80 text-[11px] ml-1.5">
                        ({totpRemaining}s)
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const code = pickBestCodeToCopy(
                          totpPreview.currentTotp,
                          totpPreview.nextTotp
                        );
                        copyToClipboard(code);
                        showToast(`已复制 6 位验证码: ${code}（记得点击下方保存以持久化新密钥）`);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium"
                    >
                      <Copy className="w-3 h-3" />
                      复制此 6 位码
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>{totpPreview.errorMessage}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Recovery Email */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-200">辅助邮箱</label>
                {recChangedNow && Boolean(recoveryEmail.trim()) && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px]">
                    ✓ 已修改
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRecPwd(!showRecPwd)}
                  className="text-[11px] text-slate-400 hover:text-slate-200"
                >
                  {showRecPwd ? '收起辅邮密码' : '+ 辅邮密码'}
                </button>
                <button
                  type="button"
                  onClick={() => handlePasteField('rec')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  粘贴
                </button>
              </div>
            </div>

            <input
              ref={recRef}
              type="text"
              value={recoveryEmail}
              onChange={(e) => setRecoveryEmail(e.target.value)}
              placeholder="输入新的辅助邮箱..."
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            />

            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <span className="text-[11px] text-slate-500">常用邮箱固定填入：</span>
              <button
                type="button"
                onClick={async () => {
                  setRecoveryEmail(PINNED_RECOVERY_EMAIL);
                  await copyToClipboard(PINNED_RECOVERY_EMAIL);
                  showToast(`已填入并复制常用邮箱: ${PINNED_RECOVERY_EMAIL}`, 'success');
                }}
                className="px-2 py-0.5 rounded bg-indigo-600/25 hover:bg-indigo-600/40 text-[11px] font-mono text-indigo-200 border border-indigo-500/40"
              >
                📌 常用: {PINNED_RECOVERY_EMAIL}
              </button>
              {recentRecoveryCandidates.map((cand) => (
                <button
                  key={cand}
                  type="button"
                  onClick={async () => {
                    setRecoveryEmail(cand);
                    await copyToClipboard(cand);
                    showToast(`已填入并复制辅邮: ${cand}`);
                  }}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-cyan-300 border border-slate-700"
                >
                  {cand}
                </button>
              ))}
            </div>

            {showRecPwd && (
              <div className="mt-2">
                <input
                  type="text"
                  value={recoveryPwd}
                  onChange={(e) => setRecoveryPwd(e.target.value)}
                  placeholder="辅助邮箱密码（选填）"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-slate-300 focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}
          </div>

          {/* 3b. Phone */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-200">绑定手机</label>
                {phoneChangedNow && Boolean(phone.trim()) && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px]">
                    ✓ 已修改
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const clip = await readClip();
                      if (!clip) {
                        showToast('剪贴板当前为空', 'warning');
                        return;
                      }
                      setPhone(clip);
                    } catch {
                      showToast('读取剪贴板失败，请直接使用 Ctrl+V 粘贴', 'warning');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  粘贴
                </button>
                {phone.trim() && (
                  <button
                    type="button"
                    onClick={async () => {
                      await copyToClipboard(phone.trim());
                      showToast(`已复制绑定手机: ${phone.trim()}`);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                  >
                    <Copy className="w-3 h-3" />
                    复制
                  </button>
                )}
              </div>
            </div>

            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="输入新的绑定手机号..."
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            />

            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <span className="text-[11px] text-slate-500">常用手机固定填入：</span>
              <button
                type="button"
                onClick={async () => {
                  setPhone(PINNED_PHONE);
                  await copyToClipboard(PINNED_PHONE);
                  showToast(`已填入并复制常用手机: ${PINNED_PHONE}`, 'success');
                }}
                className="px-2 py-0.5 rounded bg-teal-600/25 hover:bg-teal-600/40 text-[11px] font-mono text-teal-200 border border-teal-500/40"
              >
                📌 常用: {PINNED_PHONE}
              </button>
            </div>
          </div>

          {/* 3c. Backup Codes */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-200">8位备用安全码</label>
                {extractedBackupCodes.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] font-mono">
                    ✓ {extractedBackupCodes.length} 组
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
                          accountId: account.id,
                          save: false,
                        });
                        if (res.found && res.formatted) {
                          setBackupCodes(res.formatted);
                          showToast(`已从下载文件「${res.fileName}」读取 ${res.count} 组安全码，点保存即可入库`, 'success');
                        } else {
                          showToast('下载目录中未找到匹配的 Backup-codes-*.txt 文件', 'warning');
                        }
                      } catch (err: any) {
                        showToast(err.message || '读取下载文件失败', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/35 text-[11px]"
                  >
                    📂 从下载目录导入
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const clip = await readClip();
                      if (!clip) {
                        showToast('剪贴板当前为空', 'warning');
                        return;
                      }
                      const parsed = extractBackupCodesClient(clip);
                      if (parsed.length === 0) {
                        showToast('剪贴板中未识别到 8 位 Google 备用安全码', 'warning');
                        return;
                      }
                      setBackupCodes(parsed.join('\n'));
                      showToast(`已自动提取 ${parsed.length} 组 8 位安全码`, 'success');
                    } catch {
                      showToast('读取剪贴板失败', 'warning');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  粘贴并提取
                </button>
                {backupCodes.trim() && (
                  <button
                    type="button"
                    onClick={async () => {
                      await copyToClipboard(backupCodes.trim());
                      showToast(`已复制 ${extractedBackupCodes.length || ''} 组备用安全码`);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
                  >
                    <Copy className="w-3 h-3" />
                    复制
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={2}
              value={backupCodes}
              onChange={(e) => setBackupCodes(e.target.value)}
              placeholder="支持直接粘贴 Google Backup-codes-*.txt 原文或网页内容，自动提取 8 位安全码..."
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-emerald-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* 4. Auto Security Status Linkage Preview */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {predictedStatus === 'secured' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span className="text-slate-300">保存后安全状态将自动设为：</span>
              <span className={`px-2 py-0.5 rounded border font-medium ${statusMeta.badgeClass}`}>
                {statusMeta.shortLabel || statusMeta.label}
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                ({willSecPwd ? '密✓' : '密-'} · {willSecRec ? '辅✓' : '辅-'} ·{' '}
                {willSec2fa ? '2FA✓' : '2FA-'})
              </span>
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={devicesCleared}
                  onChange={(e) => setDevicesCleared(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                />
                已踢设备
              </label>

              {predictedStatus !== 'secured' && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forceSecured}
                    onChange={(e) => setForceSecured(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  直接标为已改安全
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/80">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullDrawer(account);
            }}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-indigo-300 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            完整详情
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 whitespace-nowrap"
            >
              取消
            </button>

            {twoFaChangedNow && Boolean(normTwoFa) && totpPreview?.isValid ? (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 shadow-lg shadow-emerald-600/20 transition whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                {saving ? '保存中...' : '保存并拷新2FA'}
              </button>
            ) : (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 shadow-lg shadow-indigo-600/20 transition whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                {saving ? '保存中...' : '保存修改'}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
