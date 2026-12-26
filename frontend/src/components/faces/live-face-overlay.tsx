"use client";

import type { LiveFaceBox } from "@/lib/faces-api";

export function LiveFaceOverlay({
  box,
  state,
  label,
  mirrored = true,
}: {
  box: LiveFaceBox | null;
  state: "info" | "warn" | "ok" | "error";
  label?: string;
  mirrored?: boolean;
}) {
  const strokeColor =
    state === "ok"
      ? "#10b981"
      : state === "error"
      ? "#ef4444"
      : state === "warn"
      ? "#f59e0b"
      : "#38bdf8";

  if (!box || box.frame_w <= 0 || box.frame_h <= 0) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div
          className="h-52 w-44 rounded-[50%] border-2 border-dashed shadow-[0_0_0_9999px_rgba(15,23,42,0.28)] transition-colors duration-200 sm:h-60 sm:w-48"
          style={{ borderColor: strokeColor }}
        />
      </div>
    );
  }

  // Compute normalized box aligned with mirrored video display
  const rawX = mirrored ? box.frame_w - (box.x + box.w) : box.x;
  const x = Math.max(0, rawX);
  const y = Math.max(0, box.y);
  const w = Math.min(box.w, box.frame_w - x);
  const h = Math.min(box.h, box.frame_h - y);

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${box.frame_w} ${box.frame_h}`}
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={12}
        ry={12}
        fill="none"
        stroke={strokeColor}
        strokeWidth={4}
      />
      {label && (
        <g transform={`translate(${x}, ${Math.max(24, y - 8)})`}>
          <rect
            x={0}
            y={-22}
            width={Math.min(Math.max(label.length * 8 + 18, 90), box.frame_w - x)}
            height={24}
            rx={6}
            fill={strokeColor}
          />
          <text
            x={9}
            y={-6}
            fill="#ffffff"
            fontSize={13}
            fontWeight={600}
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            {label}
          </text>
        </g>
      )}
    </svg>
  );
}
