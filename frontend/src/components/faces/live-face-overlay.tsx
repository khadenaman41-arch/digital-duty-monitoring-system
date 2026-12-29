"use client";

import { CheckCircle2 } from "lucide-react";
import type { LiveFaceBox } from "@/lib/faces-api";

export function LiveFaceOverlay({
  box,
  state,
  label,
  mirrored = true,
  progressPct = 0,
  done = false,
  direction = null,
}: {
  box: LiveFaceBox | null;
  state: "info" | "warn" | "ok" | "error";
  label?: string;
  mirrored?: boolean;
  progressPct?: number;
  done?: boolean;
  direction?: "left" | "right" | null;
}) {
  const strokeColor =
    done || state === "ok"
      ? "#10b981"
      : state === "error"
      ? "#ef4444"
      : state === "warn"
      ? "#f59e0b"
      : "#38bdf8";

  const clampedPct = Math.max(0, Math.min(100, done ? 100 : progressPct));
  const rx = 86;
  const ry = 108;
  // Approximate ellipse perimeter (Ramanujan)
  const hParam = Math.pow(rx - ry, 2) / Math.pow(rx + ry, 2);
  const perimeter = Math.PI * (rx + ry) * (1 + (3 * hParam) / (10 + Math.sqrt(4 - 3 * hParam)));
  const dashOffset = perimeter * (1 - clampedPct / 100);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {/* Subtle dark vignette + Phone Face-ID animated oval progress ring */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex h-[236px] w-[196px] items-center justify-center sm:h-[264px] sm:w-[220px]">
          <svg
            viewBox="0 0 220 264"
            className="h-full w-full overflow-visible drop-shadow-[0_0_10px_rgba(15,23,42,0.45)]"
          >
            {/* Base track oval */}
            <ellipse
              cx="110"
              cy="132"
              rx={rx}
              ry={ry}
              fill="none"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="4"
              strokeDasharray="6 6"
            />
            {/* Animated progress ring (fills like phone Face ID) */}
            <ellipse
              cx="110"
              cy="132"
              rx={rx}
              ry={ry}
              fill="none"
              stroke={strokeColor}
              strokeWidth={done ? "6.5" : "5.5"}
              strokeLinecap="round"
              strokeDasharray={perimeter}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 110 132)"
              style={{
                transition: "stroke-dashoffset 260ms ease-out, stroke 180ms ease",
                filter: done ? "drop-shadow(0 0 12px rgba(16,185,129,0.75))" : undefined,
              }}
            />
          </svg>

          {/* Animated checkmark on completion */}
          {done && (
            <div className="absolute flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-emerald-500/95 text-white shadow-xl">
              <CheckCircle2 className="h-10 w-10" aria-hidden="true" />
            </div>
          )}

          {/* Directional arrow hint for head-turn liveness */}
          {!done && direction && (
            <div className="absolute -bottom-1 rounded-full bg-slate-900/80 px-3 py-0.5 text-[11px] font-semibold text-sky-300 backdrop-blur-xs">
              {direction === "left" ? "← Turn slightly Left" : "Turn slightly Right →"}
            </div>
          )}
        </div>
      </div>

      {/* Real-time face bounding box tracked by YuNet */}
      {!done && box && box.frame_w > 0 && box.frame_h > 0 && (() => {
        const rawX = mirrored ? box.frame_w - (box.x + box.w) : box.x;
        const x = Math.max(0, rawX);
        const y = Math.max(0, box.y);
        const w = Math.min(box.w, box.frame_w - x);
        const h = Math.min(box.h, box.frame_h - y);
        return (
          <svg
            viewBox={`0 0 ${box.frame_w} ${box.frame_h}`}
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 h-full w-full"
          >
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={14}
              ry={14}
              fill="none"
              stroke={strokeColor}
              strokeWidth={Math.max(2.5, box.frame_w * 0.005)}
              strokeOpacity={0.9}
              style={{ transition: "stroke 160ms ease" }}
            />
            {label && (
              <g>
                <rect
                  x={x}
                  y={Math.max(4, y - 28)}
                  width={Math.max(88, label.length * 8.5 + 18)}
                  height={24}
                  rx={6}
                  fill={strokeColor}
                  fillOpacity={0.92}
                />
                <text
                  x={x + 9}
                  y={Math.max(20, y - 12)}
                  fill="#ffffff"
                  fontSize="13"
                  fontWeight="700"
                  fontFamily="ui-sans-serif, system-ui, sans-serif"
                >
                  {label}
                </text>
              </g>
            )}
          </svg>
        );
      })()}
    </div>
  );
}
