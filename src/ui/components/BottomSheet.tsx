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
