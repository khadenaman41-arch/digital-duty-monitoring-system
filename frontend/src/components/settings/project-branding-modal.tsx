"use client";

import { useEffect, useState } from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { useAppPreferences } from "@/components/providers/app-preferences";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

export function ProjectBrandingModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { branding, saveBranding, resetBranding } = useAppPreferences();
  const { notify } = useToast();
  const [projectName, setProjectName] = useState(branding.project_name);
  const [projectSubtitle, setProjectSubtitle] = useState(branding.project_subtitle);
  const [tagline, setTagline] = useState(branding.tagline);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setProjectName(branding.project_name);
    setProjectSubtitle(branding.project_subtitle);
    setTagline(branding.tagline);
    setError(null);
  }, [open, branding]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = projectName.trim();
    if (trimmed.length < 2) {
      setError("Project name must be at least 2 characters.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await saveBranding({
        project_name: trimmed,
        project_subtitle: projectSubtitle.trim() || "Workforce Platform",
        tagline: tagline.trim() || "One Platform. Every Department. Complete Control.",
      });
      notify({
        tone: "success",
        title: "Project name updated",
        description: `Now displaying "${saved.project_name}" across all portals.`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save project name.");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    setError(null);
    try {
      const saved = await resetBranding();
      notify({
        tone: "info",
        title: "Branding reset",
        description: `Restored default name "${saved.project_name}".`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset branding.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Customize Project Name"
      description="Changes apply immediately across the sidebar, login screen, header, and browser tab for all users."
      onClose={onClose}
      size="sm"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200">
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Saved on the server so HOD, ZI, GI, and login pages all update automatically.</span>
        </div>

        <div>
          <label htmlFor="brand_project_name" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
            Project Name
          </label>
          <input
            id="brand_project_name"
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            maxLength={60}
            required
            placeholder="e.g. CityGuard Workforce"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs outline-none transition focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="brand_project_subtitle" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
            Sidebar Subtitle
          </label>
          <input
            id="brand_project_subtitle"
            type="text"
            value={projectSubtitle}
            onChange={(e) => setProjectSubtitle(e.target.value)}
            maxLength={80}
            placeholder="e.g. Traffic Control System"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs outline-none transition focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="brand_project_tagline" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
            Login Tagline
          </label>
          <input
            id="brand_project_tagline"
            type="text"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            maxLength={140}
            placeholder="One Platform. Every Department. Complete Control."
            className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs outline-none transition focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        {error && <AlertBanner tone="error" message={error} />}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleReset()}
            disabled={saving}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset default
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Name
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
