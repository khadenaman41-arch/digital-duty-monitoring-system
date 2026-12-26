"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
  disabled?: boolean;
}

/**
 * Accessible password field with Eye/EyeOff visibility toggle.
 * Uses type="button" so toggling never submits the parent form or clears the value.
 */
export function PasswordInput({
  id,
  name,
  value,
  onChange,
  placeholder = "Enter password",
  autoComplete = "current-password",
  required = true,
  minLength,
  disabled = false,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        disabled={disabled}
        className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-11 text-sm text-slate-900 shadow-xs outline-none transition placeholder:text-slate-400 focus:border-[#0f2544] focus:ring-2 focus:ring-[#0f2544]/15 disabled:cursor-not-allowed disabled:bg-slate-100"
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        disabled={disabled}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-500 transition hover:text-[#0f2544] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2544]/40 disabled:cursor-not-allowed"
      >
        {visible ? (
          <EyeOff className="h-4.5 w-4.5" aria-hidden="true" />
        ) : (
          <Eye className="h-4.5 w-4.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
