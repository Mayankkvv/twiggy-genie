import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export default function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
  const next = theme === 'dark' ? 'light' : 'dark';
  const Icon = next === 'dark' ? Moon : Sun;
  const label = `Switch to ${next} mode`;

  function toggleTheme() {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem('twiggy_theme', next);
    } catch {
      // The theme still applies for this visit.
    }
  }

  return (
    <button
      type="button"
      className="theme-toggle grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 hover:bg-orange-50 hover:text-orange-700"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}
