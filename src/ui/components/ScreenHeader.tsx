import { ArrowLeft } from 'lucide-react';

/** The top of a screen that was opened from another one. */
export function ScreenHeader({ title, backLabel, onBack }: { title: string; backLabel: string; onBack: () => void }) {
  return (
    <header className="screen-header">
      <button type="button" className="btn btn-quiet btn-icon" onClick={onBack} aria-label={backLabel} data-testid="screen-back">
        <ArrowLeft size={20} strokeWidth={1.6} aria-hidden="true" />
      </button>
      <h1 className="screen-title">{title}</h1>
    </header>
  );
}
