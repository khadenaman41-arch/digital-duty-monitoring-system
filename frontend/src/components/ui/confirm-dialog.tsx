"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/primitives";

/**
 * Reusable confirmation dialog supporting single-step and double-step confirmation
 * (required for sensitive actions like department deletion in Part 5).
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  requireDoubleConfirm = false,
  secondStepPrompt = "Please confirm a second time to proceed. Affected records may be archived.",
  tone = "danger",
  loading = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  requireDoubleConfirm?: boolean;
  secondStepPrompt?: string;
  tone?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    if (open) setStep(1);
  }, [open]);

  function handleAction() {
    if (requireDoubleConfirm && step === 1) {
      setStep(2);
      return;
    }
    onConfirm();
  }

  return (
    <Modal open={open} title={title} onClose={onClose} size="sm">
      <div className="flex items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
            tone === "danger" ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-600"
          }`}
        >
          <TriangleAlert className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="text-sm text-slate-600">
          {step === 1 ? description : secondStepPrompt}
        </p>
      </div>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button
          variant={tone === "danger" ? "danger" : "primary"}
          loading={loading}
          onClick={handleAction}
        >
          {requireDoubleConfirm && step === 1 ? "Continue" : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
