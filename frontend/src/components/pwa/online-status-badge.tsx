"use client";

import { useEffect, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";

export function OnlineStatusBadge() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
        online
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-amber-300 bg-amber-50 text-amber-800"
      }`}
      title={online ? "Connected to server" : "Offline — attendance will queue locally"}
    >
      {online ? (
        <>
          <Wifi className="h-3 w-3" aria-hidden="true" /> Online
        </>
      ) : (
        <>
          <WifiOff className="h-3 w-3" aria-hidden="true" /> Offline
        </>
      )}
    </span>
  );
}
