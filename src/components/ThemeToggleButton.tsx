import { Moon, Sun } from 'lucide-react';
import type { AppTheme } from '../utils/theme';

interface ThemeToggleButtonProps {
  theme: AppTheme;
  onToggle: () => void;
  compact?: boolean;
  variant?: 'header' | 'surface';
}

export function ThemeToggleButton({
  theme,
  onToggle,
  compact = false,
  variant = 'header',
}: ThemeToggleButtonProps) {
  const isDark = theme === 'dark';

  const classes =
    variant === 'header'
      ? 'border-white/15 bg-white/10 text-slate-100 hover:bg-white/15'
      : 'border-[var(--pm-border-strong)] bg-[var(--pm-surface-elevated)] text-[var(--pm-text)] hover:opacity-90';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
      title={isDark ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
      data-testid="theme-toggle-btn"
      className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap ${classes}`}
    >
      {isDark ? (
        <>
          <Sun className="w-4 h-4 text-amber-400 shrink-0" />
          {!compact && <span>Claro</span>}
        </>
      ) : (
        <>
          <Moon className="w-4 h-4 text-blue-400 shrink-0" />
          {!compact && <span>Escuro</span>}
        </>
      )}
    </button>
  );
}
