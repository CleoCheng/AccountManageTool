import React, { useEffect } from 'react';
import {
  X,
  ExternalLink,
  ShieldAlert,
  Globe,
  CreditCard,
  FileText,
  Copy,
  Check,
  AlertTriangle,
  Compass,
} from 'lucide-react';
import type { AccountDto } from '../types';

export interface AppealChannel {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  badge: string;
  badgeColor: string;
  icon: React.ReactNode;
  recommendedFor?: string;
  description: string;
}

export const GCP_APPEAL_CHANNELS: AppealChannel[] = [
  {
    id: 'antigravity_tos',
    title: '反重力/Gemini Code Assist 封禁申诉表单',
    subtitle: 'Google Forms 官方人工复核通道',
    url: 'https://forms.gle/hGzM9MEUv2azZsrb9',
    badge: 'TOS_VIOLATION 专用',
    badgeColor: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
    icon: <ShieldAlert className="w-5 h-5 text-rose-400" />,
    recommendedFor: '客户端提示「违反用户协议」或 RT 实测返回 403 TOS_VIOLATION',
    description:
      '谷歌针对 Gemini Code Assist / 反重力服务被禁用的官方工单表单，直接提交该账号邮箱、使用场景说明申请人工解封。',
  },
  {
    id: 'gcp_restrictions',
    title: 'Google Cloud 服务限制与停用直接申诉',
    subtitle: 'myaccount.google.com/restrictions',
    url: 'https://myaccount.google.com/restrictions',
    badge: '谷歌账号限制页',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
    icon: <Globe className="w-5 h-5 text-amber-400" />,
    recommendedFor: 'GCP 控制台无法访问、提示 ServiceDisabled 或服务受限',
    description:
      '官方服务限制查看中心。在此页面能直接查看当前 Google 账号对 Google Cloud 的限制原因，并点击「Appeal / 提交申诉」按钮在线申请恢复。',
  },
  {
    id: 'billing_eval',
    title: 'GCP 结算风控 / 付款验证申诉',
    subtitle: 'cloud.google.com/contact/cloud_platform_eval',
    url: 'https://support.google.com/cloud/contact/cloud_platform_eval',
    badge: '结算风控/绑卡被拒',
    badgeColor: 'bg-orange-500/20 text-orange-300 border-orange-500/35',
    icon: <CreditCard className="w-5 h-5 text-orange-400" />,
    recommendedFor: '绑卡失败、结算账户暂停或付款资料被风控锁定',
    description:
      '用于解决因绑虚拟卡、异地支付触发的 Google Cloud 结算账户被暂停问题，提交申诉并上传必要账单证明以恢复结算功能。',
  },
  {
    id: 'account_suspended',
    title: 'Google 账号停用综合申诉通道',
    subtitle: 'support.google.com/accounts/contact/suspended',
    url: 'https://support.google.com/accounts/contact/suspended?hl=zh-Hans',
    badge: '账号全面停用',
    badgeColor: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
    icon: <FileText className="w-5 h-5 text-sky-400" />,
    recommendedFor: 'Google 整个账号被停用、无法登录或无法访问任何 Google 产品',
    description:
      '当 Google 账号整号被禁用或停权时使用的人工申诉表单，由谷歌账号恢复团队审核解封。',
  },
];

interface GcpAppealModalProps {
  open: boolean;
  onClose: () => void;
  targetAccount?: AccountDto | null;
  onLaunchAccountBrowser?: (account: AccountDto, url: string) => void;
  onOpenExternalUrl?: (url: string) => void;
  onCopyText?: (text: string) => void;
}

export const GcpAppealModal: React.FC<GcpAppealModalProps> = ({
  open,
  onClose,
  targetAccount,
  onLaunchAccountBrowser,
  onOpenExternalUrl,
  onCopyText,
}) => {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = (id: string, url: string) => {
    onCopyText?.(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-2xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80 bg-slate-900/90">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="text-base font-semibold text-slate-100 flex items-center gap-2">
                <span>GCP 与反重力封禁申诉通道</span>
                <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                  官方解封入口
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                直接打开 Google 官方对应的申诉与服务限制恢复网页
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Target Account Notice (if specific account is selected) */}
        {targetAccount && (
          <div className="px-5 py-2.5 bg-rose-950/25 border-b border-rose-900/30 flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <div className="text-xs min-w-0">
                <span className="text-slate-400">当前申诉账号：</span>
                <span className="font-mono font-medium text-slate-200 ml-1 truncate">
                  {targetAccount.email}
                </span>
                {targetAccount.gcpNotes && (
                  <span className="text-rose-300/90 text-[11px] block truncate mt-0.5">
                    {targetAccount.gcpNotes}
                  </span>
                )}
              </div>
            </div>
            {onLaunchAccountBrowser && (
              <span className="text-[11px] text-cyan-400 font-medium shrink-0 bg-cyan-950/40 px-2 py-0.5 rounded border border-cyan-800/40">
                支持在该号独立沙箱免登直达
              </span>
            )}
          </div>
        )}

        {/* Content list */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 flex-1 divide-y divide-slate-800/60">
          {GCP_APPEAL_CHANNELS.map((ch) => (
            <div key={ch.id} className="pt-3.5 first:pt-0">
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-slate-800/80 border border-slate-700/60 shrink-0">
                    {ch.icon}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                      <span>{ch.title}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded border ${ch.badgeColor}`}>
                        {ch.badge}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">{ch.subtitle}</div>
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-300/90 leading-relaxed mb-2">
                {ch.description}
              </p>

              {ch.recommendedFor && (
                <div className="text-[11px] text-amber-300/80 bg-amber-500/10 px-2 py-1 rounded-md border border-amber-500/20 mb-2.5">
                  💡 适合：{ch.recommendedFor}
                </div>
              )}

              {/* Action buttons */}
              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                {targetAccount && onLaunchAccountBrowser && (
                  <button
                    type="button"
                    onClick={() => {
                      onLaunchAccountBrowser(targetAccount, ch.url);
                      onClose();
                    }}
                    title={`在 ${targetAccount.email} 的专属隔离浏览器中直接打开此申诉页（包含已有 Cookie 登录态免重新登录）`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm shadow-indigo-600/30 transition"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>在独立养号浏览器打开 (免登录)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenExternalUrl?.(ch.url)}
                  title="使用本机默认浏览器打开官方申诉网址"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 hover:border-slate-600 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  <span>默认浏览器打开</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopy(ch.id, ch.url)}
                  title="复制官方申诉链接"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 bg-slate-800/60 hover:bg-slate-800 border border-slate-700/60 transition"
                >
                  {copiedId === ch.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-300">已复制链接</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制链接</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Footer tips */}
        <div className="px-5 py-3 border-t border-slate-800/80 bg-slate-900/60 flex items-center justify-between text-[11px] text-slate-400">
          <span>提示：在独立养号浏览器中打开时会自动加载已登录 Cookie，无需重新输入账号密码。</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
