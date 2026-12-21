"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Check, Copy, Info, X } from "lucide-react";

export type ToastKind = "ok" | "copy" | "err" | "info";

export interface ToastOptions {
  onClick?: () => void;
  durationMs?: number;
}

interface ToastRecord {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  onClick?: () => void;
  closing?: boolean;
}

type Listener = (items: ToastRecord[]) => void;

const listeners = new Set<Listener>();
let items: ToastRecord[] = [];
let seq = 0;

function emit() {
  const snapshot = [...items];
  listeners.forEach((fn) => fn(snapshot));
}

function dismissToast(id: string) {
  const target = items.find((t) => t.id === id);
  if (!target || target.closing) return;

  const isReduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (isReduced) {
    items = items.filter((t) => t.id !== id);
    emit();
    return;
  }

  items = items.map((t) => (t.id === id ? { ...t, closing: true } : t));
  emit();

  window.setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, 200);
}

function pushToast(
  kind: ToastKind,
  title: string,
  message?: string,
  options?: ToastOptions
) {
  const id = `sg-toast-${++seq}-${Date.now()}`;
  const next: ToastRecord = {
    id,
    kind,
    title,
    message,
    onClick: options?.onClick,
  };

  items = [...items.slice(-2), next];
  emit();
  return id;
}

export const toast = {
  success: (title: string, message?: string, options?: ToastOptions) =>
    pushToast("ok", title, message, options),
  copy: (title = "Copied", message?: string, options?: ToastOptions) =>
    pushToast("copy", title, message, options),
  error: (title: string, message?: string, options?: ToastOptions) =>
    pushToast("err", title, message, options),
  info: (title: string, message?: string, options?: ToastOptions) =>
    pushToast("info", title, message, options),
  dismiss: dismissToast,
};

function ToastIcon({ kind }: { kind: ToastKind }) {
  const cls = "w-4 h-4 text-[var(--text-primary)] shrink-0 mt-0.5";
  switch (kind) {
    case "copy":
      return <Copy className={cls} aria-hidden="true" />;
    case "err":
      return <AlertCircle className={cls} aria-hidden="true" />;
    case "info":
      return <Info className={cls} aria-hidden="true" />;
    default:
      return <Check className={cls} aria-hidden="true" />;
  }
}

function ToastCard({ item }: { item: ToastRecord }) {
  useEffect(() => {
    const isReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isReduced) return;
    const timer = window.setTimeout(() => dismissToast(item.id), 4000);
    return () => window.clearTimeout(timer);
  }, [item.id]);

  return (
    <div
      role={item.kind === "err" ? "alert" : "status"}
      onClick={() => {
        if (item.onClick) {
          item.onClick();
          dismissToast(item.id);
        }
      }}
      className={`sg-toast-card pointer-events-auto relative overflow-hidden grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 items-start px-4 py-3.5 bg-[var(--bg-overlay)] border border-[var(--border-hover)] rounded-[var(--radius-card)] text-[var(--text-primary)] ${
        item.onClick ? "cursor-pointer hover:border-[var(--border-focus)]" : ""
      } ${item.closing ? "sg-toast-out" : "sg-toast-in"}`}
    >
      <ToastIcon kind={item.kind} />
      <div className="min-w-0">
        <p className="font-sans text-sm font-medium leading-snug text-[var(--text-primary)]">
          {item.title}
        </p>
        {item.message && (
          <p className="font-sans text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2">
            {item.message}
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={(e) => {
          e.stopPropagation();
          dismissToast(item.id);
        }}
        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] p-0.5 rounded-[var(--radius-button)] transition-colors cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
      <span
        aria-hidden="true"
        onAnimationEnd={() => dismissToast(item.id)}
        className="sg-toast-life absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--text-primary)] opacity-50"
      />
    </div>
  );
}

export function Toaster() {
  const [activeToasts, setActiveToasts] = useState<ToastRecord[]>(items);

  useEffect(() => {
    listeners.add(setActiveToasts);
    return () => {
      listeners.delete(setActiveToasts);
    };
  }, []);

  if (activeToasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="fixed bottom-6 right-4 sm:right-6 left-4 sm:left-auto sm:w-[22rem] z-50 grid gap-2 pointer-events-none"
    >
      {activeToasts.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}
