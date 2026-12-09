"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastVariant = "default" | "success" | "warning" | "destructive";

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

export interface ToastItem extends ToastOptions {
  id: string;
  variant: ToastVariant;
  durationMs: number;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
}

const TOAST_EVENT_NAME = "courtbook:toast";
const DEFAULT_DURATION_MS = 4000;
const MAX_TOASTS = 5;

const ToastContext = React.createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; iconClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  default: {
    container: "border-border bg-card text-card-foreground",
    iconClass: "text-foreground",
    icon: Info,
  },
  success: {
    container: "border-emerald-200 bg-emerald-50 text-emerald-900",
    iconClass: "text-primary",
    icon: CheckCircle2,
  },
  warning: {
    container: "border-amber-200 bg-amber-50 text-amber-900",
    iconClass: "text-amber-700",
    icon: AlertTriangle,
  },
  destructive: {
    container: "border-red-200 bg-red-50 text-red-900",
    iconClass: "text-destructive",
    icon: AlertCircle,
  },
};

export function emitToast(options: ToastOptions): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ToastOptions>(TOAST_EVENT_NAME, { detail: options })
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    return {
      toast: (options: ToastOptions) => {
        emitToast(options);
        return "";
      },
      dismiss: () => {},
    };
  }
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const timersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const counterRef = React.useRef(0);

  const dismiss = React.useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = React.useCallback(
    (options: ToastOptions) => {
      counterRef.current += 1;
      const id = `toast-${Date.now()}-${counterRef.current}`;
      const durationMs =
        typeof options.durationMs === "number" && options.durationMs >= 0
          ? options.durationMs
          : DEFAULT_DURATION_MS;
      const item: ToastItem = {
        id,
        title: options.title,
        description: options.description,
        variant: options.variant ?? "default",
        durationMs,
      };

      setToasts((prev) => {
        const next = [...prev, item];
        if (next.length > MAX_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_TOASTS);
          evicted.forEach((ev) => {
            const existingTimer = timersRef.current.get(ev.id);
            if (existingTimer) {
              clearTimeout(existingTimer);
              timersRef.current.delete(ev.id);
            }
          });
          return next.slice(next.length - MAX_TOASTS);
        }
        return next;
      });

      if (durationMs > 0) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    []
  );

  React.useEffect(() => {
    const timers = timersRef.current;
    function handleCustomToast(event: Event) {
      const custom = event as CustomEvent<ToastOptions | undefined>;
      if (custom.detail && typeof custom.detail.title === "string") {
        toast(custom.detail);
      }
    }

    window.addEventListener(TOAST_EVENT_NAME, handleCustomToast);
    return () => {
      window.removeEventListener(TOAST_EVENT_NAME, handleCustomToast);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, [toast]);

  const contextValue = React.useMemo(
    () => ({ toast, dismiss }),
    [toast, dismiss]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions text"
        className="pointer-events-none fixed bottom-20 right-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 md:bottom-4"
      >
        {toasts.map((item) => {
          const style = VARIANT_STYLES[item.variant];
          const Icon = style.icon;
          const isAlert = item.variant === "destructive";
          return (
            <div
              key={item.id}
              role={isAlert ? "alert" : "status"}
              className={cn(
                "pointer-events-auto flex w-full items-start gap-2 rounded-lg border p-4 shadow-lg",
                style.container
              )}
            >
              <Icon className={cn("mt-0.5 size-4 shrink-0", style.iconClass)} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold leading-tight">
                  {item.title}
                </p>
                {item.description && (
                  <p className="text-xs leading-relaxed opacity-90">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="ปิดการแจ้งเตือน"
                className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
