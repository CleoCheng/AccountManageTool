import React from 'react';
import { Globe } from 'lucide-react';
import { normalizePlatformClient } from '../types';

interface BrandIconProps {
  platform?: string;
  size?: 'xs' | 'sm' | 'md';
  withContainer?: boolean;
}

export const BrandIcon: React.FC<BrandIconProps> = ({
  platform,
  size = 'sm',
  withContainer = true,
}) => {
  const plat = normalizePlatformClient(platform);

  const iconCls =
    size === 'xs' ? 'w-3 h-3' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  const boxCls =
    size === 'xs'
      ? 'w-4 h-4 rounded'
      : size === 'md'
      ? 'w-6 h-6 rounded-lg'
      : 'w-5 h-5 rounded-md';

  const renderGlyph = () => {
    if (plat === 'google') {
      return (
        <svg viewBox="0 0 24 24" className={iconCls} aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
      );
    }

    if (plat === 'chatgpt') {
      return (
        <svg viewBox="0 0 24 24" className={`${iconCls} text-emerald-400`} fill="currentColor" aria-hidden="true">
          <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 10.68 0a6.05 6.05 0 0 0-5.77 4.18 5.99 5.99 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9A5.99 5.99 0 0 0 13.21 24a6.06 6.06 0 0 0 5.77-4.19 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.7-7.09zm-9.07 12.71a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.79.79 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5zm-9.66-4.13a4.47 4.47 0 0 1-.54-3.01l.14.08 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06l-4.83 2.79a4.5 4.5 0 0 1-6.14-1.64zM2.3 7.97a4.49 4.49 0 0 1 2.37-1.97V11.6a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.3 7.97zm16.6 3.86-5.83-3.38 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.7 8.1v-5.67a.79.79 0 0 0-.39-.68zm2.01-3.02-.14-.08-4.77-2.78a.78.78 0 0 0-.79 0L9.37 9.32V6.99a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.67zm-12.64 4.16-2.02-1.17a.08.08 0 0 1-.04-.05V6.17a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.79.79 0 0 0-.39.68zm1.1-2.37 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5z" />
        </svg>
      );
    }

    if (plat === 'claude') {
      return (
        <svg viewBox="0 0 24 24" className={`${iconCls} text-orange-400`} fill="currentColor" aria-hidden="true">
          <path d="M12 1.5a1.1 1.1 0 0 1 1.07.84l1.52 6.08 5.2-3.46a1.1 1.1 0 0 1 1.52 1.52l-3.46 5.2 6.08 1.52a1.1 1.1 0 0 1 0 2.14l-6.08 1.52 3.46 5.2a1.1 1.1 0 0 1-1.52 1.52l-5.2-3.46-1.52 6.08a1.1 1.1 0 0 1-2.14 0l-1.52-6.08-5.2 3.46a1.1 1.1 0 0 1-1.52-1.52l3.46-5.2-6.08-1.52a1.1 1.1 0 0 1 0-2.14l6.08-1.52-3.46-5.2a1.1 1.1 0 0 1 1.52-1.52l5.2 3.46L10.93 2.34A1.1 1.1 0 0 1 12 1.5z" />
        </svg>
      );
    }

    return <Globe className={`${iconCls} text-violet-400`} />;
  };

  if (!withContainer) {
    return renderGlyph();
  }

  const bgClass =
    plat === 'chatgpt'
      ? 'bg-emerald-500/12 border-emerald-500/20'
      : plat === 'claude'
      ? 'bg-orange-500/12 border-orange-500/20'
      : plat === 'other'
      ? 'bg-violet-500/12 border-violet-500/20'
      : 'bg-white/[0.06] border-white/[0.08]';

  const title =
    plat === 'chatgpt'
      ? 'OpenAI / ChatGPT'
      : plat === 'claude'
      ? 'Claude / Anthropic'
      : plat === 'other'
      ? '其它平台'
      : 'Google';

  return (
    <span
      className={`inline-flex items-center justify-center border shrink-0 ${boxCls} ${bgClass}`}
      title={title}
    >
      {renderGlyph()}
    </span>
  );
};
