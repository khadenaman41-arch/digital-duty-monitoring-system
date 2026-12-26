"use client";

import { Moon, Sun } from "lucide-react";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { cn } from "@/lib/utils";

export function ThemeToggle({
  variant = "surface",
  fullWidth = false,
  className,
}: {
  variant?: "surface" | "onDark";
  fullWidth?: boolean;
  className?: string;
}) {
  const { theme, setTheme } = useAppPreferences();
  const isDark = theme === "dark";

  if (variant === "onDark") {
    return (
      <div
        role="group"
        aria-label="UI Theme"
        className={cn(
          "inline-flex items-center rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs font-medium",
          fullWidth && "w-full",
          className
        )}
      >
        <button
          type="button"
          onClick={() => setTheme("light")}
          aria-pressed={!isDark}
          data-keep-light="true"
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 transition",
            !isDark
              ? "bg-white text-[#0f2544] shadow-xs"
              : "text-slate-300 hover:text-white"
          )}
        >
          <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Light</span>
        </button>
        <button
          type="button"
          onClick={() => setTheme("dark")}
          aria-pressed={isDark}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 transition",
            isDark
              ? "bg-sky-500 text-white shadow-xs"
              : "text-slate-300 hover:text-white"
          )}
        >
          <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Dark</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="UI Theme"
      className={cn(
        "inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800",
        fullWidth && "w-full",
        className
      )}
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        aria-pressed={!isDark}
        title="Light UI Theme"
        className={cn(
          "inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 transition",
          !isDark
            ? "bg-white text-slate-900 shadow-xs"
            : "text-slate-400 hover:text-slate-200"
        )}
      >
        <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
        <span className="hidden sm:inline">Light</span>
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        aria-pressed={isDark}
        title="Dark UI Theme"
        className={cn(
          "inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 transition",
          isDark
            ? "bg-[#0f2544] text-sky-300 shadow-xs ring-1 ring-sky-400/30"
            : "text-slate-500 hover:text-slate-900"
        )}
      >
        <Moon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Dark</span>
      </button>
    </div>
  );
}
