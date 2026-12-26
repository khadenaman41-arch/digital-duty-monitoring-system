"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  fetchProjectBranding,
  updateProjectBranding,
  type ProjectBranding,
} from "@/lib/api";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "nexora_theme";
const BRANDING_STORAGE_KEY = "nexora_branding";

const DEFAULT_BRANDING: ProjectBranding = {
  project_name: "Digital Duty Monitoring System",
  project_subtitle: "Workforce & Attendance Platform",
  tagline: "One Platform. Every Department. Complete Control.",
};

interface AppPreferencesContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  branding: ProjectBranding;
  saveBranding: (next: ProjectBranding) => Promise<ProjectBranding>;
  resetBranding: () => Promise<ProjectBranding>;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(null);

function applyThemeClass(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
  root.style.colorScheme = mode;
}

export function AppPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [branding, setBranding] = useState<ProjectBranding>(DEFAULT_BRANDING);

  useEffect(() => {
    // Hydrate saved theme
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === "dark" || savedTheme === "light") {
        setThemeState(savedTheme);
        applyThemeClass(savedTheme);
      } else if (document.documentElement.classList.contains("dark")) {
        setThemeState("dark");
        applyThemeClass("dark");
      } else {
        applyThemeClass("light");
      }
    } catch {
      applyThemeClass("light");
    }

    // Hydrate cached branding immediately for zero flicker
    try {
      const raw = localStorage.getItem(BRANDING_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ProjectBranding>;
        if (parsed.project_name) {
          setBranding({
            project_name: parsed.project_name,
            project_subtitle: parsed.project_subtitle || DEFAULT_BRANDING.project_subtitle,
            tagline: parsed.tagline || DEFAULT_BRANDING.tagline,
          });
        }
      }
    } catch {
      // Ignore invalid local storage payload.
    }

    // Sync authoritative branding from backend
    const controller = new AbortController();
    fetchProjectBranding(controller.signal)
      .then((remote) => {
        if (controller.signal.aborted) return;
        setBranding(remote);
        try {
          localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(remote));
        } catch {
          // Ignore storage quota errors.
        }
      })
      .catch(() => {
        // Keep cached or default branding if backend is unreachable.
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = branding.project_name;
  }, [branding.project_name]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyThemeClass(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      applyThemeClass(next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const saveBranding = useCallback(async (next: ProjectBranding): Promise<ProjectBranding> => {
    const payload: ProjectBranding = {
      project_name: next.project_name.trim(),
      project_subtitle: next.project_subtitle.trim() || DEFAULT_BRANDING.project_subtitle,
      tagline: next.tagline.trim() || DEFAULT_BRANDING.tagline,
    };
    const saved = await updateProjectBranding(payload);
    setBranding(saved);
    try {
      localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // Ignore storage errors.
    }
    return saved;
  }, []);

  const resetBranding = useCallback(async (): Promise<ProjectBranding> => {
    return saveBranding(DEFAULT_BRANDING);
  }, [saveBranding]);

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      branding,
      saveBranding,
      resetBranding,
    }),
    [theme, setTheme, toggleTheme, branding, saveBranding, resetBranding]
  );

  return (
    <AppPreferencesContext.Provider value={value}>
      {children}
    </AppPreferencesContext.Provider>
  );
}

export function useAppPreferences() {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    throw new Error("useAppPreferences must be used within AppPreferencesProvider.");
  }
  return ctx;
}
