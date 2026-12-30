/** Shown once, above the first ayah to read. */
export function WordMeaningTip({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="context-tip word-meaning-tip" data-testid="word-meaning-tip">
      <span>Tap a word for its meaning. It is only part of what the ayah says.</span>
      <button type="button" className="btn btn-quiet btn-sm" onClick={onDismiss} data-testid="word-meaning-tip-dismiss">
        Got it
      </button>
    </div>
  );
}
