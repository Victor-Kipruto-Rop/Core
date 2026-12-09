"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export function ThemeSelector() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const selectedTheme =
    mounted && (theme === "light" || theme === "system") ? theme : "dark";
  const nextTheme =
    selectedTheme === "dark"
      ? "light"
      : selectedTheme === "light"
        ? "system"
        : "dark";

  useEffect(() => setMounted(true), []);

  function toggleTheme() {
    setTheme(nextTheme);
    document.cookie = `core-theme=${nextTheme}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  }

  return (
    <button
      aria-label={`Current theme: ${selectedTheme}. Activate to use ${nextTheme} theme.`}
      className="auth-theme-toggle"
      data-theme-preference={selectedTheme}
      disabled={!mounted}
      onClick={toggleTheme}
      title={`Theme: ${selectedTheme}`}
      type="button"
    >
      <span aria-hidden="true" className="auth-theme-track">
        <Moon className="auth-theme-moon" size={20} />
        <Sun className="auth-theme-sun" size={20} />
        <Monitor className="auth-theme-system" size={20} />
      </span>
    </button>
  );
}
