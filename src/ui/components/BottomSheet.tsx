import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  testId?: string;
}

export function BottomSheet({ open, title, onClose, children, testId }: BottomSheetProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushedRef = useRef(false);
  const sheetIdRef = useRef<number>(0);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (!pushedRef.current) {
      pushedRef.current = true;
      sheetIdRef.current += 1;
      window.history.pushState(
        { ...(window.history.state || {}), __qsSheet: sheetIdRef.current },
        ''
      );
    }
    const onPop = () => {
      pushedRef.current = false;
      onCloseRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (pushedRef.current) {
          pushedRef.current = false;
          window.history.back();
        } else {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKeyDown);
      pushedRef.current = false;
    };
  }, [open]);

  // The keyboard goes into the sheet, and back to where it was afterwards.
  useEffect(() => {
    if (!open) return;
    const from = document.activeElement as HTMLElement | null;
    if (!panelRef.current?.contains(from)) panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (from?.isConnected && (!document.activeElement || document.activeElement === document.body)) {
        from.focus({ preventScroll: true });
      }
    };
  }, [open]);

  const requestClose = () => {
    if (pushedRef.current) {
      pushedRef.current = false;
      window.history.back();
    } else {
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        className="sheet-panel"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
      >
        <div className="sheet-header">
          <h2 className="sheet-title">{title}</h2>
          <button
            type="button"
            className="btn btn-quiet btn-icon btn-sm"
            onClick={requestClose}
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
