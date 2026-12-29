import type { WordUnit } from '../../types';
import type { CueLanguage } from '../../db';

interface SmallAlifTipProps {
  /** The word that was typed with a full alif. */
  word: WordUnit;
  lang: CueLanguage;
  onDismiss?: () => void;
}

/** Shown once, after a full alif was typed for one that the mushaf writes small. The word is right. */
export function SmallAlifTip({ word, lang, onDismiss }: SmallAlifTipProps) {
  const shown = (
    <bdi className="small-alif-word" dir="rtl" lang="ar" data-testid="small-alif-word">
      {word.h ?? word.u}
    </bdi>
  );
  return (
    <div className="context-tip compose-auto-tip" role="status" data-testid="small-alif-tip">
      {lang === 'bn' ? (
        <span lang="bn">মুসহাফে {shown} শব্দের আলিফটি ছোট করে, অক্ষরের উপরে লেখা হয়।</span>
      ) : (
        <span>In the mushaf, the alif in {shown} is written small, above the letter.</span>
      )}
      <div className="compose-auto-tip-actions">
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          data-testid="small-alif-dismiss-btn"
          onClick={() => onDismiss?.()}
        >
          Got it
        </button>
      </div>
    </div>
  );
}
