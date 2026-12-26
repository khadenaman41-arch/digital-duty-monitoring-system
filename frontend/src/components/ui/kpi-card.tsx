import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  tone?: "navy" | "success" | "warning" | "danger" | "info";
  href?: string;
  onClick?: () => void;
}

const ICON_TONES = {
  navy: "bg-[#0f2544]/10 text-[#0f2544]",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  danger: "bg-red-50 text-red-700",
  info: "bg-sky-50 text-sky-700",
};

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  tone = "navy",
  href,
  onClick,
}: KpiCardProps) {
  const isInteractive = Boolean(href || onClick);
  const content = (
    <div
      className={cn(
        "flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition",
        isInteractive && "cursor-pointer hover:border-[#0f2544]/40 hover:shadow-md"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{title}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {value}
          </p>
        </div>
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
            ICON_TONES[tone]
          )}
        >
          {icon}
        </div>
      </div>
      {(subtitle || isInteractive) && (
        <div className="mt-4 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span>{subtitle}</span>
          {isInteractive && (
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#0f2544]" aria-hidden="true" />
          )}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2544]/40 rounded-xl">
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2544]/40 rounded-xl"
      >
        {content}
      </button>
    );
  }
  return content;
}
