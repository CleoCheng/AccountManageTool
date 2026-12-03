import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Sparkles,
  Dice5,
  X,
  Copy,
  Check,
  Eye,
  EyeOff,
  Rocket,
  Save,
  Download,
  ShieldCheck,
  User,
  Calendar,
  KeyRound,
  Globe,
  Server,
  Layers,
  Tag,
  Clock,
  RefreshCw,
  Plus,
  Trash2,
  CheckCircle2,
  ExternalLink,
  ChevronRight,
} from 'lucide-react';
import { AccountDto, AccountGroupDto } from '../types';
import {
  GeneratorOptions,
  GeneratedAccountResult,
  generateAccountPersona,
  generateAccountBatch,
} from '../services/accountGenerator';
import { callRpc, copyToClipboard } from '../rpc';
import { GroupSelectField } from './GroupSelectField';

interface AccountGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: AccountGroupDto[];
  existingProxies: string[];
  defaultPlatform?: 'google' | 'chatgpt' | 'claude' | 'other';
  onAccountCreated: (savedAccount: AccountDto) => void;
  onBatchCreated: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

export const AccountGeneratorModal: React.FC<AccountGeneratorModalProps> = ({
  isOpen,
  onClose,
  groups,
  existingProxies,
  defaultPlatform = 'google',
  onAccountCreated,
  onBatchCreated,
  showToast,
}) => {
  // Config state
  const [platform, setPlatform] = useState<'google' | 'chatgpt' | 'claude' | 'other'>(defaultPlatform);
  const [region, setRegion] = useState('US');
  const [count, setCount] = useState<number>(1);
  const [domain, setDomain] = useState('@gmail.com');
  const [customDomain, setCustomDomain] = useState('');
  const [usernamePattern, setUsernamePattern] = useState<
    'natural' | 'dot' | 'underscore' | 'compact' | 'custom_prefix'
  >('natural');
  const [customPrefix, setCustomPrefix] = useState('warm');
  const [passwordLength, setPasswordLength] = useState(14);
  const [includeSymbols, setIncludeSymbols] = useState(true);
  // Default to false: 2FA must be issued by Google upon registration
  const [generateTwoFa, setGenerateTwoFa] = useState(false);
  const [twoFaLength, setTwoFaLength] = useState<16 | 32>(16);
  const [generateRecoveryEmail, setGenerateRecoveryEmail] = useState(false);
  const [recoveryDomain, setRecoveryDomain] = useState('@outlook.com');
  const [genderPreference, setGenderPreference] = useState<'any' | 'male' | 'female'>('any');

  const [groupName, setGroupName] = useState('自建养号');
  const [batchTag, setBatchTag] = useState(() => {
    const d = new Date();
    return `养号_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  });
  const [saleStatus, setSaleStatus] = useState<'warming' | 'in_stock' | 'self_use'>('warming');
  const [proxy, setProxy] = useState('');

  // Generated items
  const [generatedItems, setGeneratedItems] = useState<GeneratedAccountResult[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [revealedPwds, setRevealedPwds] = useState<Set<number>>(new Set());
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);

  // Live TOTP timer
  const [totpRemaining, setTotpRemaining] = useState(30);

  // Build current generator options
  const currentOptions = useMemo<GeneratorOptions>(() => {
    const effDomain = domain === 'custom' ? customDomain.trim() || '@gmail.com' : domain;
    return {
      platform,
      region,
      domain: effDomain,
      usernamePattern,
      customPrefix,
      passwordLength,
      includeSymbols,
      generateTwoFa,
      twoFaLength,
      generateRecoveryEmail,
      recoveryDomain,
      genderPreference,
      groupName,
      batchTag,
      proxy,
      saleStatus,
      browserLang: 'match_region',
    };
  }, [
    platform,
    region,
    domain,
    customDomain,
    usernamePattern,
    customPrefix,
    passwordLength,
    includeSymbols,
    generateTwoFa,
    twoFaLength,
    generateRecoveryEmail,
    recoveryDomain,
    genderPreference,
    groupName,
    batchTag,
    proxy,
    saleStatus,
  ]);

  // Generate or re-generate accounts
  const handleGenerate = () => {
    const items = generateAccountBatch(count, currentOptions);
    setGeneratedItems(items);
    setSelectedIdx(0);
    setRevealedPwds(new Set());
  };

  // Initial generation when opened
  useEffect(() => {
    if (isOpen) {
      handleGenerate();
    }
  }, [isOpen]);

  // Live TOTP ticker every second
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      const sec = 30 - (Math.floor(Date.now() / 1000) % 30);
      setTotpRemaining(sec);
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const currentItem = generatedItems[selectedIdx] || generatedItems[0];

  const handleCopy = async (text: string, fieldId: string) => {
    if (!text) return;
    await copyToClipboard(text);
    setCopiedField(fieldId);
    setTimeout(() => setCopiedField((prev) => (prev === fieldId ? null : prev)), 2000);
  };

  const toggleRevealPwd = (idx: number) => {
    setRevealedPwds((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  // Save single account to DB
  const handleSaveSingle = async (item: GeneratedAccountResult, andLaunch = false) => {
    setSaving(true);
    if (andLaunch) setLaunching(true);
    try {
      const saved = await callRpc<AccountDto>('saveAccount', {
        account: item.account,
        changeNote: '通过智能生成器创建自建养号模板',
      });
      showToast(`✓ 已成功创建养号账号: ${saved.email}`, 'success');
      onAccountCreated(saved);

      if (andLaunch) {
        showToast('🚀 正在启动独立指纹浏览器直达 Google 注册页...', 'success');
        try {
          await callRpc('launchAccountBrowser', {
            accountId: saved.id,
            overrideUrl: 'https://accounts.google.com/signup',
          });
        } catch (launchErr: any) {
          showToast(`启动浏览器提醒: ${launchErr.message || '已入库但打开窗口遇阻'}`, 'warning');
        }
      }
      onClose();
    } catch (err: any) {
      showToast(err.message || '保存账号失败', 'error');
    } finally {
      setSaving(false);
      setLaunching(false);
    }
  };

  // Save all generated accounts to DB
  const handleSaveAllBatch = async () => {
    if (generatedItems.length === 0) return;
    setSaving(true);
    let successCount = 0;
    try {
      for (const item of generatedItems) {
        try {
          await callRpc<AccountDto>('saveAccount', {
            account: item.account,
            changeNote: `智能生成器批量创建自建养号 (${generatedItems.length}个批次)`,
          });
          successCount++;
        } catch (e) {
          console.error('Failed saving generated account', item.account.email, e);
        }
      }
      showToast(`🎉 成功批量保存 ${successCount} 个自建养号到数据库！`, 'success');
      onBatchCreated();
      onClose();
    } catch (err: any) {
      showToast(err.message || '批量保存出现异常', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Format full registration notes for quick copy
  const getFullRegistrationSummary = (item: GeneratedAccountResult) => {
    const lines = [
      `=== 谷歌/养号注册资料 ===`,
      `建议邮箱账号: ${item.account.email}`,
      `随机密码: ${item.account.password}`,
      `姓 (Last Name): ${item.lastName}`,
      `名 (First Name): ${item.firstName}`,
      `生日: ${item.birthDateStr}`,
      `性别: ${item.genderLabel}`,
    ];
    if (item.account.twoFaSecret) {
      lines.push(`2FA密钥 (TOTP): ${item.account.twoFaSecret}`);
      if (item.currentTotp) lines.push(`当前动态码 (6位): ${item.currentTotp}`);
    }
    if (item.account.recoveryEmail) {
      lines.push(`辅助邮箱: ${item.account.recoveryEmail}`);
    }
    lines.push(`归属地区: ${item.account.region}`);
    lines.push(`批次分组: ${item.account.groupName} / ${item.account.batchTag}`);
    return lines.join('\n');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl shadow-violet-950/40 overflow-hidden text-slate-100">
        {/* Modal Top Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-tr from-violet-600 to-indigo-500 shadow-md shadow-violet-600/30 text-white">
              <Dice5 className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-100">智能养号账号生成器</h2>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/30 font-medium">
                  自建养号 · 原生防风控
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                一键生成建议账号、强密码与适龄生日性别资料（2FA 密钥待注册后在谷歌页面生成绑定）
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Left config, Right preview */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
          {/* Left Configuration Panel (5 cols) */}
          <div className="lg:col-span-5 p-5 space-y-4 bg-slate-950/40 overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-violet-400" />
                生成策略与资料偏好
              </h3>
              <button
                onClick={handleGenerate}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg bg-violet-600 hover:bg-violet-500 text-white shadow-sm transition-all active:scale-95 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重新生成
              </button>
            </div>

            {/* Platform & Region */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">目标平台</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                >
                  <option value="google">Google 谷歌 (反重力/GCP)</option>
                  <option value="chatgpt">OpenAI / ChatGPT</option>
                  <option value="claude">Claude / Anthropic</option>
                  <option value="other">其他自建账号</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">账号地区 (IP归属)</label>
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                >
                  <option value="US">美国 (US · 推荐)</option>
                  <option value="UK">英国 (UK)</option>
                  <option value="JP">日本 (JP)</option>
                  <option value="DE">德国 (DE)</option>
                  <option value="SG">新加坡 (SG)</option>
                  <option value="HK">香港 (HK)</option>
                  <option value="TW">台湾 (TW)</option>
                </select>
              </div>
            </div>

            {/* Email Domain & Username Pattern */}
            <div className="space-y-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">邮箱域名</label>
                  <select
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  >
                    <option value="@gmail.com">@gmail.com (标准谷歌)</option>
                    <option value="@outlook.com">@outlook.com</option>
                    <option value="@yahoo.com">@yahoo.com</option>
                    <option value="@icloud.com">@icloud.com</option>
                    <option value="custom">自定义域名...</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">账号前缀规则</label>
                  <select
                    value={usernamePattern}
                    onChange={(e) => setUsernamePattern(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  >
                    <option value="natural">纯字母+高防重数字 (无符号·推荐)</option>
                    <option value="compact">首字母姓氏+数字 (emiller84920)</option>
                    <option value="dot">名.姓+数字 (ethan.miller)</option>
                    <option value="underscore">名_姓+数字 (ethan_miller)</option>
                    <option value="custom_prefix">指定自定义前缀...</option>
                  </select>
                </div>
              </div>

              {domain === 'custom' && (
                <div>
                  <input
                    type="text"
                    value={customDomain}
                    onChange={(e) => setCustomDomain(e.target.value)}
                    placeholder="@yourdomain.com"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  />
                </div>
              )}

              {usernamePattern === 'custom_prefix' && (
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">自定义前缀</label>
                  <input
                    type="text"
                    value={customPrefix}
                    onChange={(e) => setCustomPrefix(e.target.value)}
                    placeholder="例如: warmup, user, test"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  />
                </div>
              )}
            </div>

            {/* Persona: Gender, Birthday & Password Length */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">性别设定</label>
                <select
                  value={genderPreference}
                  onChange={(e) => setGenderPreference(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                >
                  <option value="any">随机男女 (50/50)</option>
                  <option value="male">男性 (Male)</option>
                  <option value="female">女性 (Female)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">密码长度</label>
                <select
                  value={passwordLength}
                  onChange={(e) => setPasswordLength(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                >
                  <option value={12}>12 位字符 (含符号)</option>
                  <option value={14}>14 位字符 (标准高强)</option>
                  <option value={16}>16 位字符 (极高强度)</option>
                  <option value={18}>18 位超长字符</option>
                </select>
              </div>
            </div>

            {/* 2FA & Recovery Checkboxes */}
            <div className="space-y-2 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateTwoFa}
                  onChange={(e) => setGenerateTwoFa(e.target.checked)}
                  className="rounded border-slate-700 text-violet-600 focus:ring-0"
                />
                <span className="font-medium text-slate-200">预生成 2FA 密钥 (建议留空)</span>
                <span className="text-[11px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded ml-auto">
                  通常待谷歌注册后生成
                </span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateRecoveryEmail}
                  onChange={(e) => setGenerateRecoveryEmail(e.target.checked)}
                  className="rounded border-slate-700 text-violet-600 focus:ring-0"
                />
                <span>自动生成关联辅助邮箱 (Recovery Email · 可选)</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSymbols}
                  onChange={(e) => setIncludeSymbols(e.target.checked)}
                  className="rounded border-slate-700 text-violet-600 focus:ring-0"
                />
                <span>密码中包含特殊字符 (!@#$%*_-+=)</span>
              </label>
            </div>

            {/* Group, Batch Tag & Proxy */}
            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">归属分组</label>
                <GroupSelectField
                  value={groupName}
                  onChange={setGroupName}
                  groups={groups}
                  placeholder="自建养号"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">批次标签</label>
                  <input
                    type="text"
                    value={batchTag}
                    onChange={(e) => setBatchTag(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">库存状态</label>
                  <select
                    value={saleStatus}
                    onChange={(e) => setSaleStatus(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  >
                    <option value="warming">⏳ 风控养号组 (满期自动待售)</option>
                    <option value="self_use">💻 自用留存</option>
                    <option value="in_stock">📦 在库备售</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  分配指纹代理 (可选，支持 socks5/http)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={proxy}
                    onChange={(e) => setProxy(e.target.value)}
                    placeholder="例如: 127.0.0.1:7890 或 socks5://user:pass@host:port"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                  />
                  {existingProxies.length > 0 && !proxy && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {existingProxies.slice(0, 3).map((p, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setProxy(p)}
                          className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                        >
                          选用: {p.length > 25 ? p.substring(0, 25) + '...' : p}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Count Selector */}
            <div className="pt-2 border-t border-slate-800">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">生成数量</label>
              <div className="grid grid-cols-4 gap-2">
                {[1, 3, 5, 10].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setCount(num);
                      const items = generateAccountBatch(num, currentOptions);
                      setGeneratedItems(items);
                      setSelectedIdx(0);
                    }}
                    className={`py-1.5 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                      count === num
                        ? 'bg-violet-600/30 border-violet-500 text-violet-200 shadow-sm'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {num === 1 ? '单号精调 (1)' : `批量 ${num} 个`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Preview & Action Panel (7 cols) */}
          <div className="lg:col-span-7 p-5 flex flex-col justify-between bg-slate-900/40">
            <div className="space-y-4">
              {/* Header of preview area */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-200 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-emerald-400" />
                    {count === 1 ? '生成的真实人物档案' : `生成结果预览 (${generatedItems.length} 个账号)`}
                  </h3>
                  {count > 1 && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                      第 {selectedIdx + 1} / {generatedItems.length} 个
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {currentItem && (
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(getFullRegistrationSummary(currentItem), 'all_summary')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                    >
                      {copiedField === 'all_summary' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          已复制全套资料
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          复制完整注册资料
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-item selector pills if count > 1 */}
              {count > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {generatedItems.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all border ${
                        selectedIdx === idx
                          ? 'bg-violet-600 text-white border-violet-500 shadow-md'
                          : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      #{idx + 1} {item.firstName} ({item.account.email.split('@')[0]})
                    </button>
                  ))}
                </div>
              )}

              {/* Persona Card Detail */}
              {currentItem && (
                <div className="p-4 rounded-2xl bg-gradient-to-b from-slate-950/80 to-slate-900 border border-slate-800 shadow-xl space-y-3.5">
                  {/* Name, Gender, Birthday row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-slate-800/80">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                          <User className="w-3 h-3 text-cyan-400" /> 姓名 (Name)
                        </span>
                        <button
                          onClick={() =>
                            handleCopy(`${currentItem.firstName} ${currentItem.lastName}`, 'name')
                          }
                          className="text-[11px] text-violet-400 hover:text-violet-300 flex items-center gap-1"
                        >
                          {copiedField === 'name' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          复制姓名
                        </button>
                      </div>
                      <div className="text-sm font-bold text-slate-100 flex items-center gap-2">
                        <span>{currentItem.firstName} {currentItem.lastName}</span>
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                          {currentItem.genderLabel}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        姓: <span className="text-slate-200 font-mono">{currentItem.lastName}</span> · 名: <span className="text-slate-200 font-mono">{currentItem.firstName}</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-amber-400" /> 出生日期 (Birthday)
                        </span>
                        <button
                          onClick={() => handleCopy(currentItem.birthDateStr, 'birthday')}
                          className="text-[11px] text-violet-400 hover:text-violet-300 flex items-center gap-1"
                        >
                          {copiedField === 'birthday' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          复制生日
                        </button>
                      </div>
                      <div className="text-sm font-semibold text-slate-200">
                        {currentItem.birthDateStr}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        年: <span className="text-slate-200 font-mono">{currentItem.birthYear}</span> · 月: <span className="text-slate-200 font-mono">{currentItem.birthMonth}</span> · 日: <span className="text-slate-200 font-mono">{currentItem.birthDay}</span>
                      </div>
                    </div>
                  </div>

                  {/* Email & Password */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-400">账号 (Email)</span>
                        <button
                          onClick={() => handleCopy(currentItem.account.email, 'email')}
                          className="text-[11px] text-violet-400 hover:text-violet-300 flex items-center gap-1"
                        >
                          {copiedField === 'email' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          复制
                        </button>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-cyan-300 select-all truncate">
                        {currentItem.account.email}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-400">随机强密码</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleRevealPwd(selectedIdx)}
                            className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-0.5"
                          >
                            {revealedPwds.has(selectedIdx) ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                          <button
                            onClick={() => handleCopy(currentItem.account.password, 'password')}
                            className="text-[11px] text-violet-400 hover:text-violet-300 flex items-center gap-1"
                          >
                            {copiedField === 'password' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            复制
                          </button>
                        </div>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-amber-300 select-all truncate">
                        {revealedPwds.has(selectedIdx)
                          ? currentItem.account.password
                          : '••••••••••••••••'}
                      </div>
                    </div>
                  </div>

                  {/* 2FA Secret & Live TOTP Box */}
                  {currentItem.account.twoFaSecret ? (
                    <div className="p-3 rounded-xl bg-violet-950/20 border border-violet-500/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-violet-400" />
                          <span className="text-xs font-semibold text-violet-200">
                            预置 2FA (TOTP 密钥) & 实时动态验证码
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <Clock className="w-3 h-3 text-emerald-400" />
                          <span>刷新倒计时:</span>
                          <span className="font-mono font-bold text-emerald-400">
                            {totpRemaining}s
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                        <div className="sm:col-span-7">
                          <div className="text-[11px] text-slate-400 mb-0.5">Base32 密钥 (绑定 Google 2FA 时填入):</div>
                          <div className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800">
                            <span className="font-mono text-xs text-slate-300 tracking-wider truncate">
                              {currentItem.account.twoFaSecret}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(currentItem.account.twoFaSecret, '2fa_secret')}
                              className="text-violet-400 hover:text-violet-300 shrink-0 ml-2"
                            >
                              {copiedField === '2fa_secret' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>

                        <div className="sm:col-span-5 flex items-center justify-between p-2 rounded-lg bg-emerald-950/30 border border-emerald-500/30">
                          <div>
                            <div className="text-[11px] text-emerald-400 font-medium">当前 6 位动态码:</div>
                            <div className="text-base font-mono font-black text-emerald-300 tracking-widest">
                              {currentItem.currentTotp || '...'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(currentItem.currentTotp, 'current_totp')}
                            className="px-2 py-1 text-[11px] font-bold rounded bg-emerald-600 hover:bg-emerald-500 text-white shadow transition-all active:scale-95"
                          >
                            {copiedField === 'current_totp' ? '已复制 ✓' : '复制动态码'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 flex items-start gap-2.5">
                      <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 mt-0.5 shrink-0">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <div className="space-y-0.5 text-xs">
                        <div className="font-semibold text-slate-200">2FA 两步验证（待注册后生成）</div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          自建账号主要生成建议账号与强密码。注册成功后，可在谷歌账号「安全性 → 两步验证」中开启身份验证器，届时将谷歌给出的密钥填入此账号，软件将自动显示 6 位实时动态验证码。
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Recovery email & Proxy */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-0.5">辅助邮箱 (Recovery):</span>
                      <div className="flex items-center justify-between px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-slate-300 font-mono text-[11px]">
                        <span className="truncate">{currentItem.account.recoveryEmail || '无'}</span>
                        {currentItem.account.recoveryEmail && (
                          <button
                            type="button"
                            onClick={() => handleCopy(currentItem.account.recoveryEmail, 'recovery')}
                            className="text-slate-400 hover:text-slate-200 ml-1"
                          >
                            {copiedField === 'recovery' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-400 block mb-0.5">独立环境与语言:</span>
                      <div className="px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-slate-300 text-[11px] truncate">
                        地区: <span className="text-cyan-400 font-medium">{currentItem.account.region}</span> · 语言: <span className="text-emerald-400 font-medium">match_region (防风控)</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions Bar */}
            <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 mt-4">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>已自动配置防风控指纹与地区语言隔离</span>
              </div>

              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                {count > 1 ? (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveAllBatch}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-violet-600/30 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? '正在批量保存...' : `一键全部保存入库 (${generatedItems.length}个账号)`}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={saving || launching}
                      onClick={() => currentItem && handleSaveSingle(currentItem, false)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      仅保存入库
                    </button>

                    <button
                      type="button"
                      disabled={saving || launching}
                      onClick={() => currentItem && handleSaveSingle(currentItem, true)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg shadow-emerald-600/30 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                    >
                      <Rocket className="w-4 h-4 animate-bounce" />
                      {launching ? '正在启动中...' : '🚀 保存并打开浏览器注册'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
