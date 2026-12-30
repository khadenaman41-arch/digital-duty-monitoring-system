"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, RotateCcw, ScanFace, Square, SwitchCamera, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AlertBanner } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { LiveFaceOverlay } from "@/components/faces/live-face-overlay";
import {
  buildFaceWsUrl,
  createFaceRegisterTicket,
  getFaceStatus,
  revokeEmployeeFaces,
  type FaceStatusResponse,
  type LiveFaceBox,
  type LiveRegisterMessage,
} from "@/lib/faces-api";

const TARGET_SAMPLES = 5;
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

export function FaceRegistrationModal({
  employeePk,
  employeeCode,
  employeeName,
  onClose,
  onUpdated,
}: {
  employeePk: number | null;
  employeeCode: string;
  employeeName: string;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { notify } = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sendTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const closedRef = useRef(false);
  const lastSampleCountRef = useRef(0);
  const facingModeRef = useRef<"user" | "environment">("user");

  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [statusInfo, setStatusInfo] = useState<FaceStatusResponse | null>(null);
  const [consent, setConsent] = useState(false);
  const [confirmReregister, setConfirmReregister] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [done, setDone] = useState(false);
  const [liveState, setLiveState] = useState<"info" | "warn" | "ok" | "error">("info");
  const [message, setMessage] = useState("Confirm consent and start live registration.");
  const [box, setBox] = useState<LiveFaceBox | null>(null);
  const [samplesCount, setSamplesCount] = useState(0);
  const [poseCounts, setPoseCounts] = useState({ left: 0, center: 0, right: 0 });
  const [qualityScore, setQualityScore] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);

  const stopSession = useCallback(() => {
    closedRef.current = true;
    inFlightRef.current = false;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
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
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScanning(false);
  }, []);

  useEffect(() => {
    if (!employeePk) {
      stopSession();
      setConsent(false);
      setConfirmReregister(false);
      setDone(false);
      setError(null);
      setBox(null);
      setSamplesCount(0);
      lastSampleCountRef.current = 0;
      setPoseCounts({ left: 0, center: 0, right: 0 });
      setQualityScore(null);
      setStatusInfo(null);
      setLiveState("info");
      setMessage("Confirm consent and start live registration.");
      return;
    }
    closedRef.current = false;
    // Warm up backend (helps if Render free tier is waking up)
    fetch("/api/v1/health", { cache: "no-store" }).catch(() => {});
    getFaceStatus(employeePk)
      .then(setStatusInfo)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load status."));
    return () => stopSession();
  }, [employeePk, stopSession]);

  const sendCurrentFrame = useCallback(() => {
    const ws = wsRef.current;
    const video = videoRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !video || !video.videoWidth || inFlightRef.current) {
      return;
    }
    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
    const canvas = canvasRef.current;
    const scale = video.videoWidth > MAX_FRAME_WIDTH ? MAX_FRAME_WIDTH / video.videoWidth : 1;
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    if (facingModeRef.current === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    inFlightRef.current = true;
    canvas.toBlob(
      (blob) => {
        if (!blob || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || closedRef.current) {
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
  }, []);

  async function startLiveRegistration(overrideFacing?: "user" | "environment") {
    if (!employeePk) return;
    if (!consent) {
      setError("Confirm employee biometric consent before opening the camera.");
      return;
    }
    const desiredFacing = overrideFacing ?? facingModeRef.current;
    facingModeRef.current = desiredFacing;
    setFacingMode(desiredFacing);

    stopSession();
    closedRef.current = false;
    lastSampleCountRef.current = 0;
    setError(null);
    setDone(false);
    setBox(null);
    setSamplesCount(0);
    setPoseCounts({ left: 0, center: 0, right: 0 });
    setQualityScore(null);
    setLiveState("info");
    setMessage("Connecting secure live face scanner...");
    setScanning(true);

    try {
      const ticket = await createFaceRegisterTicket({
        employee_pk: employeePk,
        consent_confirmed: consent,
        confirm_reregister: confirmReregister,
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: desiredFacing, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (closedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const ws = new WebSocket(buildFaceWsUrl(ticket.ws_path, ticket.ticket));
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedRef.current) {
          ws.close();
          return;
        }
        setMessage("Fit your face inside the oval — keep still.");
        sendTimerRef.current = setInterval(sendCurrentFrame, FRAME_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        inFlightRef.current = false;
        let data: LiveRegisterMessage;
        try {
          data = JSON.parse(event.data) as LiveRegisterMessage;
        } catch {
          return;
        }
        setLiveState(data.state);
        setBox(data.box ?? null);
        if (typeof data.samples_collected === "number") {
          if (data.samples_collected > lastSampleCountRef.current && data.samples_collected < TARGET_SAMPLES) {
            vibrate(30);
          }
          lastSampleCountRef.current = data.samples_collected;
          setSamplesCount(data.samples_collected);
        }
        if (data.pose_counts) {
          setPoseCounts(data.pose_counts);
        }
        if (typeof data.quality_score === "number") {
          setQualityScore(data.quality_score);
        }
        if (data.message) {
          setMessage(data.message);
        }
        if (data.done) {
          if (data.state === "ok") {
            setDone(true);
            setSamplesCount(TARGET_SAMPLES);
            vibrate([60, 40, 100]);
            notify({
              tone: "success",
              title: "Face registered automatically",
              description: data.message || "Saved 5 encrypted face samples.",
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
            onUpdated();
            closeTimerRef.current = setTimeout(() => {
              stopSession();
              onClose();
            }, 650);
          } else {
            setError(data.error || data.message || "Live registration failed.");
            stopSession();
          }
        }
      };

      ws.onerror = () => {
        if (closedRef.current) return;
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
        if (!closedRef.current) {
          setScanning(false);
        }
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start live face registration.");
      setLiveState("error");
      stopSession();
    }
  }

  function handleFlipCamera() {
    const next: "user" | "environment" = facingMode === "user" ? "environment" : "user";
    if (scanning) {
      void startLiveRegistration(next);
    } else {
      facingModeRef.current = next;
      setFacingMode(next);
    }
  }

  async function handleRevoke() {
    if (!employeePk) return;
    setSaving(true);
    try {
      const res = await revokeEmployeeFaces(employeePk);
      notify({ tone: "info", title: "Biometric data removed", description: res.message });
      setRevokeOpen(false);
      stopSession();
      onUpdated();
      onClose();
    } catch (err) {
      notify({
        tone: "error",
        title: "Revocation failed",
        description: err instanceof Error ? err.message : "",
      });
      setRevokeOpen(false);
    } finally {
      setSaving(false);
    }
  }

  const alreadyRegistered = Boolean(statusInfo && statusInfo.active_samples > 0);
  const progressPct = done ? 100 : Math.round((samplesCount / TARGET_SAMPLES) * 100);
  const boxLabel =
    qualityScore !== null && samplesCount < TARGET_SAMPLES
      ? `${samplesCount}/${TARGET_SAMPLES} • Q:${qualityScore.toFixed(0)}`
      : `${samplesCount}/${TARGET_SAMPLES}`;

  return (
    <>
      <Modal
        open={Boolean(employeePk)}
        title={`Live Face Registration — ${employeeName} (${employeeCode})`}
        description="Fast Phone Face-ID style scan: look straight at the camera to auto-capture 5 quality samples with Fernet encryption (no head rotation needed)."
        onClose={() => {
          stopSession();
          onClose();
        }}
        size="lg"
      >
        <div className="space-y-4">
          {statusInfo && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-600">Status:</span>
                <Badge tone={statusInfo.active_samples > 0 ? "success" : "warning"}>
                  {statusInfo.face_registration_status.toUpperCase()} ({statusInfo.active_samples} samples)
                </Badge>
                {statusInfo.encryption_version && (
                  <Badge tone="navy">{statusInfo.encryption_version}</Badge>
                )}
              </div>
              {alreadyRegistered && (
                <Button variant="danger" size="sm" onClick={() => setRevokeOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Revoke &amp; Delete
                </Button>
              )}
            </div>
          )}

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={consent}
                disabled={scanning}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300"
              />
              <span className="text-slate-700">
                I confirm the employee has given explicit consent to collect and store encrypted
                biometric face embeddings for attendance verification.
              </span>
            </label>
            {alreadyRegistered && (
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={confirmReregister}
                  disabled={scanning}
                  onChange={(e) => setConfirmReregister(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300"
                />
                <span className="text-amber-800">
                  Replace existing encrypted embeddings (explicit re-registration confirmation).
                </span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5">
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
              {samplesCount}/{TARGET_SAMPLES}
            </Badge>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone={samplesCount >= 1 ? "success" : "info"}>Samples {samplesCount}/{TARGET_SAMPLES}</Badge>
            {poseCounts.left > 0 && <Badge tone="success">Left {poseCounts.left}</Badge>}
            {poseCounts.right > 0 && <Badge tone="success">Right {poseCounts.right}</Badge>}
            {qualityScore !== null && <Badge tone="navy">Quality {qualityScore.toFixed(0)}</Badge>}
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
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!scanning && !done ? (
              <Button
                variant="primary"
                onClick={() => void startLiveRegistration()}
                disabled={!consent || (alreadyRegistered && !confirmReregister)}
              >
                {error ? (
                  <>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Retry Live Registration
                  </>
                ) : (
                  <>
                    <ScanFace className="h-4 w-4" aria-hidden="true" /> Start Live Registration
                  </>
                )}
              </Button>
            ) : scanning ? (
              <Button variant="secondary" onClick={stopSession}>
                <Square className="h-4 w-4" aria-hidden="true" /> Stop Camera
              </Button>
            ) : null}

            <Button variant="secondary" onClick={handleFlipCamera} disabled={done}>
              <SwitchCamera className="h-4 w-4" aria-hidden="true" />
              {facingMode === "user" ? "Back Camera" : "Front Camera"}
            </Button>

            <Button
              variant="secondary"
              className="ml-auto"
              onClick={() => {
                stopSession();
                onClose();
              }}
            >
              Close
            </Button>
          </div>

          {error && <AlertBanner tone="error" message={error} />}
        </div>
      </Modal>

      <ConfirmDialog
        open={revokeOpen}
        title="Revoke Biometric Consent & Delete Face Data"
        description={`Permanently remove all encrypted face embeddings for ${employeeName} (${employeeCode})? Attendance history will remain preserved.`}
        confirmLabel="Revoke & Delete"
        loading={saving}
        onClose={() => setRevokeOpen(false)}
        onConfirm={() => void handleRevoke()}
      />
    </>
  );
}
