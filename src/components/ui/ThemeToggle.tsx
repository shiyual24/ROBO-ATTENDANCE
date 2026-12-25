import React, { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.tsx';
import type { ThemePreference } from '../../types/models.ts';

export const ThemeToggle: React.FC = () => {
  const { preference, resolvedTheme, setPreference } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const options: Array<{ value: ThemePreference; label: string; icon: React.ReactNode }> = [
    { value: 'light', label: 'Light', icon: <Sun size={15} /> },
    { value: 'dark', label: 'Dark', icon: <Moon size={15} /> },
    { value: 'system', label: 'System', icon: <Monitor size={15} /> },
  ];

  return (
    <div className="menu-anchor" ref={containerRef}>
      <button
        type="button"
        className="btn btn-secondary btn-icon"
        aria-label="Change theme"
        aria-expanded={open}
        aria-haspopup="menu"
        title={`Theme: ${preference} (${resolvedTheme})`}
        onClick={() => setOpen((o) => !o)}
      >
        {resolvedTheme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
      </button>

      {open && (
        <div className="popover-menu" role="menu" aria-label="Theme options">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={preference === opt.value}
              className={`popover-item ${preference === opt.value ? 'is-active' : ''}`}
              onClick={() => {
                setPreference(opt.value);
                setOpen(false);
              }}
            >
              {opt.icon}
              <span style={{ flex: 1 }}>{opt.label}</span>
              {preference === opt.value && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
