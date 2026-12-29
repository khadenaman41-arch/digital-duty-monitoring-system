"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, RotateCcw, ScanFace, SwitchCamera } from "lucide-react";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { LiveFaceOverlay } from "@/components/faces/live-face-overlay";
import { fetchCurrentUser } from "@/lib/api";
import {
  buildFaceWsUrl,
  createAttendanceLiveTicket,
  type LiveAttendanceMessage,
  type LiveFaceBox,
} from "@/lib/faces-api";
import { enqueueOfflineAttendance, generateIdempotencyKey } from "@/lib/offline-db";

const FRAME_INTERVAL_MS = 200;
const MAX_FRAME_WIDTH = 480;
const JPEG_QUALITY = 0.65;

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported devices
  }
}

export function MarkAttendanceModal({
  employeePk,
  employeeCode,
  employeeName,
  onClose,
  onMarked,
}: {
  employeePk: number | null;
  employeeCode: string;
  employeeName: string;
  onClose: () => void;
  onMarked: () => void;
}) {
  const { notify } = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sendTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const inFlightRef = useRef(false);
  const cancelledRef = useRef(false);
  const targetStatusRef = useRef<"present" | "half_day">("present");
  const facingModeRef = useRef<"user" | "environment">("user");

  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [targetStatus, setTargetStatus] = useState<"present" | "half_day">("present");
  const [scanning, setScanning] = useState(false);
  const [done, setDone] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [liveState, setLiveState] = useState<"info" | "warn" | "ok" | "error">("info");
  const [phase, setPhase] = useState<string>("idle");
  const [message, setMessage] = useState("Ready to scan live face.");
  const [box, setBox] = useState<LiveFaceBox | null>(null);
  const [votes, setVotes] = useState(0);
  const [requiredVotes, setRequiredVotes] = useState(3);
  const [score, setScore] = useState<number | null>(null);
  const [direction, setDirection] = useState<"left" | "right" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    targetStatusRef.current = targetStatus;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "set_status", status: targetStatus }));
      } catch {}
    }
  }, [targetStatus]);

  const stopSession = useCallback(() => {
    cancelledRef.current = true;
    inFlightRef.current = false;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (sendTimerRef.current) {
      clearInterval(sendTimerRef.current);
      sendTimerRef.current = null;
    }
    offlineTimersRef.current.forEach((id) => clearTimeout(id));
    offlineTimersRef.current = [];
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScanning(false);
  }, []);

  const drawFrame = useCallback((): HTMLCanvasElement | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
    const canvas = canvasRef.current;
    const scale = video.videoWidth > MAX_FRAME_WIDTH ? MAX_FRAME_WIDTH / video.videoWidth : 1;
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.save();
    if (facingModeRef.current === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    return canvas;
  }, []);

  const sendCurrentFrame = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || inFlightRef.current || cancelledRef.current) {
      return;
    }
    const canvas = drawFrame();
    if (!canvas) return;
    inFlightRef.current = true;
    canvas.toBlob(
      (blob) => {
        if (!blob || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || cancelledRef.current) {
          inFlightRef.current = false;
          return;
        }
        try {
          wsRef.current.send(blob);
        } catch {
          inFlightRef.current = false;
        }
      },
      "image/jpeg",
      JPEG_QUALITY
    );
  }, [drawFrame]);

  const runOfflineQueueCapture = useCallback(async () => {
    if (!employeePk) return;
    setOfflineMode(true);
    setLiveState("info");
    setPhase("offline");
    setMessage("Offline mode — look straight at the camera (1/3)");

    const collected: string[] = [];
    const captureDataUrl = () => {
      const c = drawFrame();
      return c ? c.toDataURL("image/jpeg", 0.78) : null;
    };

    const t1 = setTimeout(() => {
      if (cancelledRef.current) return;
      const f1 = captureDataUrl();
      if (f1) collected.push(f1);
      vibrate(25);
      setMessage("Offline mode — turn your head slightly left or right (2/3)");
    }, 900);

    const t2 = setTimeout(() => {
      if (cancelledRef.current) return;
      const f2 = captureDataUrl();
      if (f2) collected.push(f2);
      vibrate(25);
      setMessage("Offline mode — look straight back at the camera (3/3)");
    }, 2200);

    const t3 = setTimeout(async () => {
      if (cancelledRef.current) return;
      const f3 = captureDataUrl();
      if (f3) collected.push(f3);
      if (collected.length < 3) {
        setLiveState("error");
        setError("Camera frame was not ready. Ensure good lighting and retry.");
        stopSession();
        return;
      }
      try {
        let ownerId: number | null = null;
        try {
          const cached = localStorage.getItem("nexora_gi_uid");
          if (cached && Number.isInteger(Number(cached))) ownerId = Number(cached);
        } catch {}
        if (!ownerId) {
          const me = await fetchCurrentUser();
          ownerId = me.id;
        }
        const now = new Date();
        const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        await enqueueOfflineAttendance({
          idempotency_key: generateIdempotencyKey(employeeCode, dateStr),
          owner_user_id: ownerId,
          employee_pk: employeePk,
          employee_code: employeeCode,
          employee_name: employeeName,
          attendance_date: dateStr,
          status: targetStatusRef.current,
          reason: "Captured offline — awaiting server-side SFace & liveness verification.",
          challenge_direction: "any",
          images_base64: collected,
          face_verified_server: false,
          sync_state: "pending",
          last_message: "Pending server-side face verification on reconnect (NOT verified yet).",
          queued_at: now.toISOString(),
        });
        vibrate([60, 40, 80]);
        notify({
          tone: "info",
          title: "Queued for server verification",
          description: "Device is offline. Scanned frames saved locally and will verify when back online.",
        });
        stopSession();
        onClose();
      } catch {
        setLiveState("error");
        setError("Device is offline and no GI session is cached. Reconnect and try again.");
        stopSession();
      }
    }, 3600);

    offlineTimersRef.current = [t1, t2, t3];
  }, [drawFrame, employeeCode, employeeName, employeePk, notify, onClose, stopSession]);

  const startLiveScan = useCallback(
    async (overrideFacing?: "user" | "environment") => {
      if (!employeePk) return;
      const desiredFacing = overrideFacing ?? facingModeRef.current;
      facingModeRef.current = desiredFacing;
      setFacingMode(desiredFacing);

      stopSession();
      cancelledRef.current = false;
      setError(null);
      setDone(false);
      setOfflineMode(false);
      setBox(null);
      setVotes(0);
      setScore(null);
      setDirection(null);
      setLiveState("info");
      setPhase("starting");
      setMessage("Opening camera and connecting live verifier...");
      setScanning(true);

      // Warm up backend immediately if asleep
      if (navigator.onLine) {
        fetch("/api/v1/health", { cache: "no-store" }).catch(() => {});
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: desiredFacing, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelledRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        if (!navigator.onLine) {
          await runOfflineQueueCapture();
          return;
        }

        const ticket = await createAttendanceLiveTicket({
          employee_pk: employeePk,
          status: targetStatusRef.current,
        });
        if (cancelledRef.current) return;
        setDirection(ticket.challenge_direction);

        const ws = new WebSocket(buildFaceWsUrl(ticket.ws_path, ticket.ticket));
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelledRef.current) {
            ws.close();
            return;
          }
          setMessage("Fit your face inside the oval.");
          sendTimerRef.current = setInterval(sendCurrentFrame, FRAME_INTERVAL_MS);
        };

        ws.onmessage = (event) => {
          inFlightRef.current = false;
          let data: LiveAttendanceMessage;
          try {
            data = JSON.parse(event.data) as LiveAttendanceMessage;
          } catch {
            return;
          }
          setLiveState(data.state);
          setBox(data.box ?? null);
          if (data.phase) setPhase(data.phase);
          if (typeof data.match_votes === "number") setVotes(data.match_votes);
          if (typeof data.required_votes === "number") setRequiredVotes(data.required_votes);
          if (data.similarity_score !== undefined) setScore(data.similarity_score);
          if (data.challenge_direction) setDirection(data.challenge_direction);
          if (data.message) setMessage(data.message);

          if (data.done) {
            if (data.state === "ok") {
              setDone(true);
              vibrate([60, 40, 100]);
              notify({
                tone: "success",
                title: "Attendance marked automatically",
                description: `${data.message || "Verified!"} ${
                  data.similarity_score !== null && data.similarity_score !== undefined
                    ? `(Score: ${data.similarity_score})`
                    : ""
                }`,
              });
              if (sendTimerRef.current) {
                clearInterval(sendTimerRef.current);
                sendTimerRef.current = null;
              }
              if (wsRef.current) {
                try {
                  wsRef.current.close();
                } catch {}
                wsRef.current = null;
              }
              setScanning(false);
              onMarked();
              closeTimerRef.current = setTimeout(() => {
                stopSession();
                onClose();
              }, 650);
            } else {
              setError(data.error || data.message || "Face verification failed.");
              setLiveState("error");
              stopSession();
            }
          }
        };

        ws.onerror = () => {
          if (cancelledRef.current) return;
          setError("Live face server connection failed. Please retry in a few seconds.");
          setLiveState("error");
          stopSession();
        };

        ws.onclose = () => {
          inFlightRef.current = false;
          if (sendTimerRef.current) {
            clearInterval(sendTimerRef.current);
            sendTimerRef.current = null;
          }
          if (!cancelledRef.current) {
            setScanning(false);
          }
        };
      } catch (err) {
        if (!cancelledRef.current) {
          setLiveState("error");
          setError(
            err instanceof Error
              ? err.message
              : "Camera access denied or unavailable. Allow permission and retry."
          );
          stopSession();
        }
      }
    },
    [employeePk, notify, onClose, onMarked, runOfflineQueueCapture, sendCurrentFrame, stopSession]
  );

  useEffect(() => {
    if (employeePk) {
      setTargetStatus("present");
      targetStatusRef.current = "present";
      void startLiveScan();
    } else {
      stopSession();
      setPhase("idle");
      setError(null);
      setBox(null);
      setVotes(0);
      setScore(null);
      setDirection(null);
      setDone(false);
      setOfflineMode(false);
    }
    return () => stopSession();
  }, [employeePk, startLiveScan, stopSession]);

  function handleFlipCamera() {
    const next: "user" | "environment" = facingMode === "user" ? "environment" : "user";
    void startLiveScan(next);
  }

  const progressPct =
    done
      ? 100
      : phase === "verify" || phase === "ambiguous"
      ? Math.min(95, 65 + Math.round((votes / requiredVotes) * 30))
      : phase === "return"
      ? 55
      : phase === "turn"
      ? 35
      : phase === "center"
      ? 15
      : 0;

  const boxLabel =
    phase === "verify"
      ? `${votes}/${requiredVotes}${score !== null ? ` • ${score.toFixed(2)}` : ""}`
      : phase === "turn" && direction
      ? `TURN ${direction.toUpperCase()}`
      : phase === "return"
      ? "LOOK STRAIGHT"
      : undefined;

  return (
    <Modal
      open={Boolean(employeePk)}
      title={`Live Face Attendance — ${employeeName} (${employeeCode})`}
      description={
        offlineMode
          ? "Offline queue mode: frames will be verified server-side when back online."
          : "Phone Face-ID style verification: fast compressed scan, randomized head-turn liveness, and 3/5 match confirmation."
      }
      onClose={() => {
        stopSession();
        onClose();
      }}
      size="lg"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
            {scanning ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#0f2544]" aria-hidden="true" />
            ) : done ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            ) : (
              <ScanFace className="h-4 w-4 text-[#0f2544]" aria-hidden="true" />
            )}
            <span>{message}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {direction && !done && <Badge tone="navy">Turn {direction.toUpperCase()}</Badge>}
            <Badge
              tone={
                done || liveState === "ok"
                  ? "success"
                  : liveState === "error"
                  ? "danger"
                  : liveState === "warn"
                  ? "warning"
                  : "info"
              }
            >
              {phase === "verify" ? `${votes}/${requiredVotes}` : `${progressPct}%`}
            </Badge>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-inner">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`aspect-video w-full object-cover ${facingMode === "user" ? "-scale-x-100" : ""}`}
          />
          <LiveFaceOverlay
            box={box}
            state={liveState}
            label={scanning ? boxLabel : undefined}
            mirrored={false}
            progressPct={progressPct}
            done={done}
            direction={phase === "turn" ? direction : null}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-xs font-medium text-slate-700">Mark As:</span>
            <label className="flex items-center gap-1.5 text-sm text-slate-800">
              <input
                type="radio"
                name="att_status"
                checked={targetStatus === "present"}
                onChange={() => setTargetStatus("present")}
              />
              Present (✓)
            </label>
            <label className="flex items-center gap-1.5 text-sm text-slate-800">
              <input
                type="radio"
                name="att_status"
                checked={targetStatus === "half_day"}
                onChange={() => setTargetStatus("half_day")}
              />
              Half Day
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={handleFlipCamera} disabled={done}>
              <SwitchCamera className="h-4 w-4" aria-hidden="true" />
              {facingMode === "user" ? "Back Camera" : "Front Camera"}
            </Button>
            {!scanning && !done && (
              <Button onClick={() => void startLiveScan()}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Retry Live Scan
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                stopSession();
                onClose();
              }}
            >
              Close
            </Button>
          </div>
        </div>

        {error && <AlertBanner tone="error" message={error} />}
      </div>
    </Modal>
  );
}
