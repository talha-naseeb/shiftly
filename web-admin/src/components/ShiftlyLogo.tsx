import React from 'react';
import { cn } from './ui/cn';

export interface ShiftlyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  surface?: 'auto' | 'dark' | 'light';
  isDark?: boolean;
  showWordmark?: boolean;
  badge?: string;
  subtitle?: string;
  className?: string;
}

export const ShiftlyLogo: React.FC<ShiftlyLogoProps> = ({
  size = 'md',
  surface,
  isDark,
  showWordmark = true,
  badge,
  subtitle,
  className,
}) => {
  const mode = surface ?? (isDark === undefined ? 'auto' : isDark ? 'dark' : 'light');

  const badgeSize =
    size === 'sm' ? 'w-7 h-7 rounded-lg' : size === 'lg' ? 'w-10 h-10 rounded-xl' : 'w-8 h-8 rounded-lg';
  const iconSize = size === 'sm' ? 18 : size === 'lg' ? 26 : 20;

  const wordmarkClass =
    mode === 'dark'
      ? 'text-white'
      : mode === 'light'
        ? 'text-slate-900'
        : 'text-ink-primary';

  const subtitleClass =
    mode === 'dark' ? 'text-slate-400' : 'text-ink-muted';

  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      {/* Kinetic Ribbons "S" Mark */}
      <div
        className={cn(
          badgeSize,
          'flex items-center justify-center flex-shrink-0 bg-[#0B1F24] ring-1 ring-inset ring-white/10',
        )}
      >
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Upper Kinetic Shift Ribbon (Electric Mint) */}
          <path
            d="M27.5 11H49.5C51.6 11 52.6 13.5 51.1 15L29.6 35.6C27.7 37.4 24.7 37.3 22.9 35.4L15.4 27.6C13.3 25.4 13.5 22 15.8 20L24.2 12.6C25.1 11.6 26.3 11 27.5 11Z"
            fill="#10D98E"
          />
          <path
            d="M35.5 11H49.5C51.6 11 52.6 13.5 51.1 15L29.6 35.6C28.8 36.4 27.7 36.8 26.7 36.9L38.2 25.8C40.1 24 40.2 21 38.4 19.1L31.8 12.2C32.9 11.4 34.2 11 35.5 11Z"
            fill="#47F0AF"
            fillOpacity="0.45"
          />
          {/* Lower Kinetic Shift Ribbon (Glacier Teal) */}
          <path
            d="M36.5 53H14.5C12.4 53 11.4 50.5 12.9 49L34.4 28.4C36.3 26.6 39.3 26.7 41.1 28.6L48.6 36.4C50.7 38.6 50.5 42 48.2 44L39.8 51.4C38.9 52.4 37.7 53 36.5 53Z"
            fill="#2DD4BF"
          />
          <path
            d="M28.5 53H14.5C12.4 53 11.4 50.5 12.9 49L34.4 28.4C35.2 27.6 36.3 27.2 37.3 27.1L25.8 38.2C23.9 40 23.8 43 25.6 44.9L32.2 51.8C31.1 52.6 29.8 53 28.5 53Z"
            fill="#7CEEE0"
            fillOpacity="0.42"
          />
        </svg>
      </div>

      {showWordmark && (
        <div className="flex flex-col min-w-0">
          <span
            className={cn(
              'font-bold text-[15px] tracking-tight flex items-center gap-1.5 leading-none',
              wordmarkClass,
            )}
          >
            <span>Shiftly</span>
            {badge && (
              <span className="text-[11px] font-medium text-ink-muted">
                {badge}
              </span>
            )}
          </span>
          {subtitle && (
            <span className={cn('text-[11px] font-medium truncate mt-0.5', subtitleClass)}>
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
