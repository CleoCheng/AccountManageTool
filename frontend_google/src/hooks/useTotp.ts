import { useState, useEffect, useRef, useCallback } from 'react';
import { AccountDto, TotpRefreshPayload } from '../types';
import { callRpc } from '../rpc';

interface UseTotpOptions {
  isUnlocked: boolean;
  totpOffsetSeconds: number;
  setAccounts: React.Dispatch<React.SetStateAction<AccountDto[]>>;
}

/**
 * TOTP 倒计时 + 浏览器状态轮询 Hook
 *
 * 优化策略：
 * - 每 1 秒本地计算 totpRemaining（纯数学，无 RPC）
 * - 每 30 秒窗口切换时刷新 TOTP 验证码（RPC: getLiveTotp）
 * - 每 8 秒轮询浏览器运行状态（RPC: getLiveTotp，比之前 4 秒间隔更省资源）
 */
export function useTotp({ isUnlocked, totpOffsetSeconds, setAccounts }: UseTotpOptions) {
  const [totpRemaining, setTotpRemaining] = useState(30);
  const lastWindowRef = useRef<number>(-1);
  const refreshLiveStatusRef = useRef<() => Promise<void>>(() => Promise.resolve());

  // 将 RPC 结果合并到 accounts 的通用函数（仅在字段真实变化时才更新引用，避免触发无关组件重绘）
  const applyPayload = useCallback(
    (payload: TotpRefreshPayload) => {
      const codeMap = new Map(payload.codes.map((c) => [c.id, c]));
      const runningSet = new Set(payload.runningBrowserIds || []);
      const gcpCheckingSet = new Set(payload.gcpCheckingIds || []);

      setAccounts((prev) => {
        let changed = false;
        const next = prev.map((acc) => {
          const hit = codeMap.get(acc.id);
          const nextCur = hit ? hit.currentTotp : acc.twoFaSecret ? acc.currentTotp : '';
          const nextNxt = hit ? hit.nextTotp : acc.twoFaSecret ? acc.nextTotp : '';
          const nextRun = runningSet.has(acc.id);
          const nextGcp = gcpCheckingSet.has(acc.id);
          if (
            acc.currentTotp === nextCur &&
            acc.nextTotp === nextNxt &&
            acc.browserRunning === nextRun &&
            Boolean(acc.gcpChecking) === nextGcp
          ) {
            return acc;
          }
          changed = true;
          return {
            ...acc,
            currentTotp: nextCur,
            nextTotp: nextNxt,
            browserRunning: nextRun,
            gcpChecking: nextGcp,
          };
        });
        return changed ? next : prev;
      });
    },
    [setAccounts]
  );

  // 完整刷新（TOTP 码 + 浏览器状态），供外部通过 ref 手动调用
  const refreshLiveStatus = useCallback(async () => {
    try {
      const payload = await callRpc<TotpRefreshPayload>('getLiveTotp');
      applyPayload(payload);
    } catch {
      // Ignore transient error
    }
  }, [applyPayload]);

  // 始终保持 ref 指向最新函数
  useEffect(() => {
    refreshLiveStatusRef.current = refreshLiveStatus;
  }, [refreshLiveStatus]);

  // 1-秒倒计时 + 30-秒窗口切换检测 → 刷新 TOTP 码
  useEffect(() => {
    if (!isUnlocked) return;

    // 初次进入立刻做一次完整刷新
    void refreshLiveStatus();

    const tick = () => {
      const effNow = Math.floor(Date.now() / 1000) + (totpOffsetSeconds || 0);
      const rem = 30 - (((effNow % 30) + 30) % 30);
      const winIdx = Math.floor(effNow / 30);
      setTotpRemaining(rem);

      const crossedWindow = lastWindowRef.current !== -1 && lastWindowRef.current !== winIdx;
      lastWindowRef.current = winIdx;

      // 仅在 30 秒窗口切换时才通过 RPC 刷新 TOTP 验证码
      if (crossedWindow) {
        void refreshLiveStatus();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isUnlocked, totpOffsetSeconds, refreshLiveStatus]);

  // 独立的 8 秒轮询：仅刷新浏览器运行状态 + GCP 检查状态
  // （复用 getLiveTotp 端点，但降低频率从 4s → 8s）
  useEffect(() => {
    if (!isUnlocked) return;

    const pollBrowserStatus = async () => {
      try {
        const payload = await callRpc<TotpRefreshPayload>('getLiveTotp');
        const runningSet = new Set(payload.runningBrowserIds || []);
        const gcpCheckingSet = new Set(payload.gcpCheckingIds || []);

        setAccounts((prev) => {
          let changed = false;
          const next = prev.map((acc) => {
            const nextRun = runningSet.has(acc.id);
            const nextGcp = gcpCheckingSet.has(acc.id);
            if (acc.browserRunning === nextRun && Boolean(acc.gcpChecking) === nextGcp) {
              return acc;
            }
            changed = true;
            return {
              ...acc,
              browserRunning: nextRun,
              gcpChecking: nextGcp,
            };
          });
          return changed ? next : prev;
        });
      } catch {
        // Ignore transient error
      }
    };

    const timer = window.setInterval(pollBrowserStatus, 8000);
    return () => window.clearInterval(timer);
  }, [isUnlocked, setAccounts]);

  return { totpRemaining, setTotpRemaining, refreshLiveStatusRef };
}
