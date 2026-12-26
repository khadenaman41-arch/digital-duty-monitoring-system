"use client";

import { useEffect, useState } from "react";
import { Download, MoreVertical, Share2, Smartphone } from "lucide-react";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallAppButton({
  variant = "surface",
  fullWidth = false,
  className,
}: {
  variant?: "surface" | "onDark";
  fullWidth?: boolean;
  className?: string;
}) {
  const { branding } = useAppPreferences();
  const { notify } = useToast();

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const checkInstalled = () => {
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
      setInstalled(standalone);
    };
    checkInstalled();

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      notify({
        tone: "success",
        title: "App installed",
        description: `${branding.project_name} is now available on your home screen.`,
      });
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [branding.project_name, notify]);

  if (installed) return null;

  async function handleClick() {
    if (installPrompt) {
      await installPrompt.prompt();
      const result = await installPrompt.userChoice;
      if (result.outcome === "accepted") {
        setInstallPrompt(null);
      }
      return;
    }
    setGuideOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2",
          fullWidth && "w-full",
          variant === "onDark"
            ? "border-sky-400/35 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 focus-visible:ring-sky-400/40"
            : "border-slate-300 bg-white text-[#0f2544] shadow-xs hover:bg-slate-50 focus-visible:ring-[#0f2544]/30 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300 dark:hover:bg-slate-700",
          className
        )}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Install App on Phone</span>
      </button>

      <Modal
        open={guideOpen}
        title={`Install ${branding.project_name}`}
        description="Add this platform to your phone home screen and use it full-screen like a native app."
        onClose={() => setGuideOpen(false)}
        size="sm"
      >
        <div className="space-y-4 text-sm text-slate-700 dark:text-slate-300">
          {isIos ? (
            <div className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-800 dark:bg-sky-950/50">
              <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <Smartphone className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                iPhone / iPad (Safari)
              </p>
              <ol className="list-decimal space-y-1.5 pl-5 text-xs">
                <li>
                  Tap the <strong>Share</strong> icon{" "}
                  <Share2 className="inline h-3.5 w-3.5 align-text-bottom" aria-hidden="true" /> at
                  the bottom of Safari.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> in the top-right corner.
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/50">
              <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Android (Chrome / Edge)
              </p>
              <ol className="list-decimal space-y-1.5 pl-5 text-xs">
                <li>
                  Open this link in <strong>Chrome</strong> on your phone over <strong>HTTPS</strong>.
                </li>
                <li>
                  Tap the menu{" "}
                  <MoreVertical className="inline h-3.5 w-3.5 align-text-bottom" aria-hidden="true" />{" "}
                  at the top-right corner.
                </li>
                <li>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
              </ol>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Works on Android, iPhone, iPad, Windows, and Mac with offline queue support — no app store download required.
          </p>

          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => setGuideOpen(false)}>
              Got it
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
