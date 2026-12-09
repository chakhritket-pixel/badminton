"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface DialogContextValue {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titleId: string;
  descriptionId: string;
  activeTitleId: string | undefined;
  activeDescriptionId: string | undefined;
  setActiveTitleId: (id: string | undefined) => void;
  setActiveDescriptionId: (id: string | undefined) => void;
}

const DialogContext = React.createContext<DialogContextValue | null>(null);

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter((el) => {
    if (el.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  });
}

function mergeRefs<T>(
  ...refs: Array<React.ForwardedRef<T> | React.MutableRefObject<T | null>>
) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === "function") {
        ref(node);
      } else {
        (ref as React.MutableRefObject<T | null>).current = node;
      }
    }
  };
}

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}

export function Dialog({ open, onOpenChange, children }: DialogProps) {
  const [mounted, setMounted] = React.useState(false);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const [activeTitleId, setActiveTitleId] = React.useState<string | undefined>(
    undefined
  );
  const [activeDescriptionId, setActiveDescriptionId] = React.useState<
    string | undefined
  >(undefined);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (!open) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onOpenChange]);

  const contextValue = React.useMemo<DialogContextValue>(
    () => ({
      open,
      onOpenChange,
      titleId,
      descriptionId,
      activeTitleId,
      activeDescriptionId,
      setActiveTitleId,
      setActiveDescriptionId,
    }),
    [open, onOpenChange, titleId, descriptionId, activeTitleId, activeDescriptionId]
  );

  if (!open || !mounted) return null;

  return createPortal(
    <DialogContext.Provider value={contextValue}>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-zinc-950/50 transition-opacity"
          onClick={() => onOpenChange(false)}
        />
        {children}
      </div>
    </DialogContext.Provider>,
    document.body
  );
}

export interface DialogContentProps
  extends React.HTMLAttributes<HTMLDivElement> {
  showCloseButton?: boolean;
}

export const DialogContent = React.forwardRef<
  HTMLDivElement,
  DialogContentProps
>(
  (
    {
      className,
      children,
      showCloseButton = true,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      ...props
    },
    ref
  ) => {
    const ctx = React.useContext(DialogContext);
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const isOpen = ctx?.open ?? false;

    React.useEffect(() => {
      if (!isOpen) return;
      const container = contentRef.current;
      if (!container) return;

      const previousFocused =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;

      const autoFocused = container.querySelector<HTMLElement>("[autofocus]");
      const initialFocusables = getFocusableElements(container);
      const initialTarget = autoFocused ?? initialFocusables[0] ?? container;
      initialTarget.focus({ preventScroll: true });

      function handleKeyDown(e: KeyboardEvent) {
        if (e.key !== "Tab") return;
        const currentContainer = contentRef.current;
        if (!currentContainer) return;

        const focusables = getFocusableElements(currentContainer);
        if (focusables.length === 0) {
          e.preventDefault();
          currentContainer.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (
            !active ||
            active === first ||
            active === currentContainer ||
            !currentContainer.contains(active)
          ) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (
            !active ||
            active === last ||
            !currentContainer.contains(active)
          ) {
            e.preventDefault();
            first.focus();
          }
        }
      }

      document.addEventListener("keydown", handleKeyDown);

      return () => {
        document.removeEventListener("keydown", handleKeyDown);
        if (previousFocused && document.contains(previousFocused)) {
          previousFocused.focus({ preventScroll: true });
        }
      };
    }, [isOpen]);

    return (
      <div
        ref={mergeRefs(contentRef, ref)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy ?? ctx?.activeTitleId}
        aria-describedby={ariaDescribedBy ?? ctx?.activeDescriptionId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "relative z-10 w-full max-w-md max-h-[90vh] overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground shadow-lg focus:outline-none",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && ctx && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => ctx.onOpenChange(false)}
            aria-label="ปิดหน้าต่าง"
            className="absolute right-4 top-4 h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
    );
  }
);
DialogContent.displayName = "DialogContent";

export const DialogHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col gap-1 pr-6", className)}
    {...props}
  />
));
DialogHeader.displayName = "DialogHeader";

export const DialogTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, id, ...props }, ref) => {
  const ctx = React.useContext(DialogContext);
  const resolvedId = id ?? ctx?.titleId;
  const setActiveTitleId = ctx?.setActiveTitleId;

  React.useEffect(() => {
    if (!setActiveTitleId || !resolvedId) return;
    setActiveTitleId(resolvedId);
    return () => setActiveTitleId(undefined);
  }, [setActiveTitleId, resolvedId]);

  return (
    <h2
      ref={ref}
      id={resolvedId}
      className={cn(
        "text-lg font-semibold leading-tight tracking-tight text-card-foreground",
        className
      )}
      {...props}
    />
  );
});
DialogTitle.displayName = "DialogTitle";

export const DialogDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, id, ...props }, ref) => {
  const ctx = React.useContext(DialogContext);
  const resolvedId = id ?? ctx?.descriptionId;
  const setActiveDescriptionId = ctx?.setActiveDescriptionId;

  React.useEffect(() => {
    if (!setActiveDescriptionId || !resolvedId) return;
    setActiveDescriptionId(resolvedId);
    return () => setActiveDescriptionId(undefined);
  }, [setActiveDescriptionId, resolvedId]);

  return (
    <p
      ref={ref}
      id={resolvedId}
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
});
DialogDescription.displayName = "DialogDescription";

export const DialogFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end",
      className
    )}
    {...props}
  />
));
DialogFooter.displayName = "DialogFooter";
