"use client";

import { useCallback, useEffect, useState } from "react";
import { isPermissionDeniedError } from "./speechTypes";

export type MicPermissionState =
  | "unknown"
  | "prompt"
  | "granted"
  | "denied"
  | "unsupported";

/**
 * Checks and requests microphone permission without holding open audio tracks.
 */
export function useMicPermission() {
  const [permission, setPermission] = useState<MicPermissionState>("unknown");
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setPermission("unsupported");
      return;
    }

    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          setPermission(status.state);
          status.onchange = () => {
            if (!cancelled) setPermission(status.state);
          };
        })
        .catch(() => {
          // Some browsers throw when querying "microphone" via Permissions API.
        });
    }

    return () => {
      cancelled = true;
      if (permStatus) permStatus.onchange = null;
    };
  }, []);

  const markDenied = useCallback(() => {
    setPermission("denied");
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setPermission("unsupported");
      setError("Microphone access is not supported in this browser.");
      return false;
    }

    setIsChecking(true);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setPermission("granted");
      return true;
    } catch (err: unknown) {
      if (isPermissionDeniedError(err)) {
        setPermission("denied");
        setError("Microphone access was denied. Enable mic permission in browser settings.");
        return false;
      }
      setError(
        err instanceof Error && err.message ? err.message : "Unable to access microphone."
      );
      return false;
    } finally {
      setIsChecking(false);
    }
  }, []);

  return { permission, isChecking, error, requestPermission, markDenied };
}
