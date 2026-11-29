import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, X } from "lucide-react";

export type ToastType = "loading" | "success" | "error" | "info";

export interface ToastInput {
  type: ToastType;
  title: string;
  description?: string;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
}

interface ToastContextValue {
  showToast: (input: ToastInput) => string;
  updateToast: (id: string, input: Partial<ToastInput> & { type: ToastType; title: string }) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    },
    [clearTimer]
  );

  const scheduleAutoDismiss = useCallback(
    (id: string, type: ToastType, durationMs?: number) => {
      clearTimer(id);
      if (type === "loading") return;
      const ms = durationMs ?? (type === "error" ? 6500 : 4500);
      const timer = setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        timersRef.current.delete(id);
      }, ms);
      timersRef.current.set(id, timer);
    },
    [clearTimer]
  );

  const showToast = useCallback(
    (input: ToastInput): string => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...input, id }]);
      scheduleAutoDismiss(id, input.type, input.durationMs);
      return id;
    },
    [scheduleAutoDismiss]
  );

  const updateToast = useCallback(
    (id: string, input: Partial<ToastInput> & { type: ToastType; title: string }) => {
      setToasts((prev) => {
        const exists = prev.some((t) => t.id === id);
        if (!exists) {
          return [...prev.slice(-3), { ...input, id }];
        }
        return prev.map((t) =>
          t.id === id
            ? {
                ...t,
                type: input.type,
                title: input.title,
                description: input.description,
                durationMs: input.durationMs,
              }
            : t
        );
      });
      scheduleAutoDismiss(id, input.type, input.durationMs);
    },
    [scheduleAutoDismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast, updateToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 pl-4 sm:right-5 sm:bottom-5 sm:pl-0"
      >
        {toasts.map((toast) => {
          const borderAccent =
            toast.type === "error"
              ? "border-red-200 dark:border-red-900/70"
              : toast.type === "success"
                ? "border-emerald-200 dark:border-emerald-900/70"
                : toast.type === "loading"
                  ? "border-blue-200 dark:border-blue-900/70"
                  : "border-slate-200 dark:border-slate-800";

          return (
            <div
              key={toast.id}
              role={toast.type === "error" ? "alert" : "status"}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg dark:bg-slate-900 ${borderAccent}`}
            >
              <div className="mt-0.5 shrink-0">
                {toast.type === "loading" && (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-700 dark:text-blue-400" />
                )}
                {toast.type === "success" && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                )}
                {toast.type === "error" && (
                  <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
                )}
                {toast.type === "info" && (
                  <Info className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {toast.title}
                </div>
                {toast.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-md p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};
