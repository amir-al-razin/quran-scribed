import { BottomSheet } from './BottomSheet';

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Which button is the expected choice. */
  primary?: 'confirm' | 'cancel';
  testId: string;
}

export function ConfirmSheet({
  open,
  title,
  text,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  primary = 'cancel',
  testId,
}: ConfirmSheetProps) {
  return (
    <BottomSheet open={open} title={title} onClose={onCancel} testId={testId}>
      <p style={{ margin: 0, fontSize: '0.9375rem', lineHeight: 1.55 }}>{text}</p>
      <div className="stack-sm">
        <button
          type="button"
          className={`btn ${primary === 'cancel' ? 'btn-primary sheet-primary-btn' : 'sheet-secondary-btn'}`}
          onClick={onCancel}
          data-testid="confirm-no"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn ${primary === 'confirm' ? 'btn-primary sheet-primary-btn' : 'sheet-secondary-btn'}`}
          onClick={onConfirm}
          data-testid="confirm-yes"
        >
          {confirmLabel}
        </button>
      </div>
    </BottomSheet>
  );
}
