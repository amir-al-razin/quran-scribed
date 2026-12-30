import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, Eye, EyeOff, Keyboard, PenTool } from 'lucide-react';
import type { ComposeKey, WordUnit } from '../../types';
import type { CueLanguage, PracticeInputMode } from '../../db';
import { checkWord, displayWordUnchecked, getAyah, getTranslation, partsFor } from '../services';
import { cleanCueDisplayText, endsMidSentence } from '../utils/format';
import { AyahMark } from './AyahMark';
import { LetterKeyboard } from './LetterKeyboard';

interface OnboardingFlowProps {
  cueLang: CueLanguage;
  haptics: boolean;
  defaultMethod: PracticeInputMode;
  onSkip: () => void;
  onStart: (method: PracticeInputMode) => void;
}

const TARGET_LAST_WORD_KEYS = ['L:أ', 'L:ح', 'L:د'] as const;

const METHOD_OPTIONS: Array<{
  id: PracticeInputMode;
  title: string;
  desc: string;
  Icon: typeof Keyboard;
}> = [
  {
    id: 'letters',
    title: 'Letters',
    desc: 'Build each word with letter keys. Checked word by word.',
    Icon: Keyboard,
  },
  {
    id: 'canvas',
    title: 'Handwriting',
    desc: 'Write with your finger or a stylus. Confirms sure words; you mark the rest.',
    Icon: PenTool,
  },
  {
    id: 'paper',
    title: 'Paper photo',
    desc: 'Photograph your written page. You mark each word yourself.',
    Icon: Camera,
  },
];

/**
 * Three-step interactive introduction using real 112:1 data and components:
 * 1. Read and hide the ayah.
 * 2. Complete the last word with guided letter keys and check it.
 * 3. Choose how to write and jump straight into Al-Ikhlas.
 */
export function OnboardingFlow({
  cueLang,
  haptics,
  defaultMethod,
  onSkip,
  onStart,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [words, setWords] = useState<WordUnit[]>([]);
  const [enCue, setEnCue] = useState('');
  const [ayahHidden, setAyahHidden] = useState(false);
  const [typedLast, setTypedLast] = useState<string[]>([]);
  const [checkedLast, setCheckedLast] = useState(false);
  const [chosenMethod, setChosenMethod] = useState<PracticeInputMode>(defaultMethod || 'letters');

  useEffect(() => {
    let active = true;
    (async () => {
      const [w, en] = await Promise.all([
        getAyah({ surah: 112, ayah: 1 }),
        getTranslation({ surah: 112, ayah: 1 }, 'en'),
      ]);
      if (!active) return;
      setWords(w);
      setEnCue(cleanCueDisplayText(en.text));
    })();
    return () => {
      active = false;
    };
  }, []);

  const parts = useMemo(() => partsFor(words, 'letters'), [words]);
  const keys = parts[0]?.keys ?? [];

  const lastWord = words[words.length - 1];
  const lastCheck = useMemo(() => {
    if (!checkedLast || !lastWord) return null;
    return checkWord(typedLast, lastWord, 'letters');
  }, [checkedLast, typedLast, lastWord]);

  const lastWordCorrect = lastCheck?.mark === 'correct';

  // Determine the single guided pointer target during step 2 only.
  const guidedNextKey = useMemo(() => {
    if (step !== 1 || lastWordCorrect) return null;
    for (let i = 0; i < TARGET_LAST_WORD_KEYS.length; i += 1) {
      if (typedLast[i] !== TARGET_LAST_WORD_KEYS[i]) {
        return TARGET_LAST_WORD_KEYS[i];
      }
    }
    return null;
  }, [step, typedLast, lastWordCorrect]);

  const guidedCheck =
    step === 1 &&
    !lastWordCorrect &&
    typedLast.length >= TARGET_LAST_WORD_KEYS.length &&
    TARGET_LAST_WORD_KEYS.every((k, i) => typedLast[i] === k);

  const canProceed =
    step === 0 ? ayahHidden : step === 1 ? lastWordCorrect : true;

  const handleKey = (k: ComposeKey) => {
    if (checkedLast) setCheckedLast(false);
    setTypedLast((prev) => [...prev, k.id]);
  };

  const handleBackspace = () => {
    if (checkedLast) setCheckedLast(false);
    setTypedLast((prev) => prev.slice(0, -1));
  };

  const handleCheck = () => {
    setCheckedLast(true);
  };

  const goNext = () => {
    if (step === 0 && ayahHidden) setStep(1);
    else if (step === 1 && lastWordCorrect) setStep(2);
    else if (step === 2) onStart(chosenMethod);
  };

  const goBack = () => {
    if (step === 1) setStep(0);
    else if (step === 2) setStep(1);
  };

  return (
    <div className="onb-screen" data-testid="onboarding-flow">
      <header className="onb-topbar">
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={onSkip}
          data-testid="onboarding-skip"
        >
          Skip
        </button>

        <div className="onb-dots" aria-label={`Step ${step + 1} of 3`}>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`onb-dot ${step === i ? 'is-active' : ''} ${i < step ? 'is-done' : ''}`}
              aria-hidden="true"
            />
          ))}
        </div>

        <span className="onb-topbar-spacer" aria-hidden="true" />
      </header>

      <div className="onb-body">
        {step === 0 && (
          <section className="onb-step" aria-label="Step 1: Hide the ayah" data-testid="onboarding-step-1">
            <div className="onb-head">
              <h1 className="onb-title">Memorise the Quran by writing it</h1>
              <p className="onb-desc">Read it, hide it, then write it from memory.</p>
            </div>

            <div className="onb-card">
              <p className="cue-line-en onb-cue">
                {enCue || 'Say, "He is Allah, [who is] One,'}
                {endsMidSentence(enCue || ',') && <span aria-hidden="true">...</span>}
              </p>

              <div className="onb-ayah-words" dir="rtl" lang="ar">
                {(words.length > 0 ? words : []).map((w, idx) => (
                  <span
                    key={idx}
                    className={`onb-ayah-word ${ayahHidden ? 'is-hidden' : ''}`}
                  >
                    {ayahHidden ? '\u00a0' : (w.h ?? w.u)}
                    {!ayahHidden && idx === words.length - 1 && <AyahMark ayah={1} />}
                  </span>
                ))}
              </div>

              <div className="onb-hide-wrap">
                <button
                  type="button"
                  className={`btn ${ayahHidden ? '' : 'btn-primary'} onb-hide-btn`}
                  data-testid="onboarding-hide-btn"
                  onClick={() => setAyahHidden((v) => !v)}
                >
                  {ayahHidden ? (
                    <Eye size={16} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <EyeOff size={16} strokeWidth={1.6} aria-hidden="true" />
                  )}
                  <span>{ayahHidden ? 'Show again' : 'Hide ayah'}</span>
                </button>
                {!ayahHidden && (
                  <div className="onb-pointer" role="status">
                    Tap to hide the ayah
                  </div>
                )}
                {ayahHidden && (
                  <div className="onb-confirm" role="status">
                    <Check size={15} strokeWidth={2} aria-hidden="true" />
                    <span>Hidden - now you are ready to write</span>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="onb-step onb-step-write" aria-label="Step 2: Write from memory" data-testid="onboarding-step-2">
            <div className="onb-head">
              <h1 className="onb-title">Write it from memory</h1>
              <p className="onb-desc">
                Tap the highlighted keys to finish the last word, then press Check.
              </p>
            </div>

            <div className="onb-write-area">
              <p className="cue-line-en onb-cue">
                {enCue || 'Say, "He is Allah, [who is] One,'}
                {endsMidSentence(enCue || ',') && <span aria-hidden="true">...</span>}
              </p>

              <div className="compose-words onb-compose-words" dir="rtl" lang="ar">
                {words.slice(0, -1).map((w, idx) => (
                  <span key={idx} className="compose-word onb-compose-word is-correct">
                    {w.h ?? w.u}
                  </span>
                ))}
                <span
                  className={[
                    'compose-word',
                    'onb-compose-word',
                    typedLast.length === 0 ? 'is-empty' : '',
                    !lastWordCorrect ? 'is-active' : 'is-correct',
                    checkedLast && !lastWordCorrect ? 'is-wrong' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  data-testid="onboarding-last-word"
                >
                  {lastWordCorrect && lastWord
                    ? (lastWord.h ?? lastWord.u)
                    : displayWordUnchecked(typedLast) || '\u00a0'}
                  {lastWordCorrect && lastWord && <AyahMark ayah={1} />}
                </span>
              </div>

              {lastWordCorrect ? (
                <div className="onb-confirm" role="status" data-testid="onboarding-word-right">
                  <Check size={15} strokeWidth={2} aria-hidden="true" />
                  <span>Checked automatically - word is right</span>
                </div>
              ) : guidedCheck ? (
                <div className="onb-pointer" role="status">
                  Press Check below
                </div>
              ) : (
                <div className="onb-pointer" role="status">
                  {typedLast.length === 0
                    ? 'Tap the highlighted key'
                    : checkedLast
                      ? 'Tap Back and follow the highlighted key'
                      : 'Tap the next highlighted key'}
                </div>
              )}
            </div>

            <div className="onb-kb-wrap">
              <LetterKeyboard
                keys={keys}
                cueLang={cueLang}
                haptics={haptics}
                onKey={handleKey}
                onSpace={() => {}}
                onBackspace={handleBackspace}
                onCheck={handleCheck}
                canBackspace={typedLast.length > 0}
                canCheck={typedLast.length > 0}
                highlightKeyId={guidedNextKey}
                highlightCheck={guidedCheck}
              />
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="onb-step" aria-label="Step 3: Choose how to write" data-testid="onboarding-step-3">
            <div className="onb-head">
              <h1 className="onb-title">Choose how you want to write</h1>
              <p className="onb-desc">You can switch any time while practising.</p>
            </div>

            <div className="onb-methods" role="radiogroup" aria-label="Choose how you want to write">
              {METHOD_OPTIONS.map(({ id, title, desc, Icon }) => {
                const selected = chosenMethod === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`onb-method-card ${selected ? 'is-active' : ''}`}
                    aria-pressed={selected}
                    data-testid={`onboarding-method-${id}`}
                    onClick={() => setChosenMethod(id)}
                  >
                    <div className="onb-method-main">
                      <span className={`onb-method-radio ${selected ? 'is-checked' : ''}`} aria-hidden="true">
                        {selected && <Check size={13} strokeWidth={2.4} />}
                      </span>
                      <div className="stack-xs" style={{ minWidth: 0, flex: 1 }}>
                        <span className="onb-method-title">
                          <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
                          <span>{title}</span>
                        </span>
                        <span className="onb-method-desc">{desc}</span>
                      </div>
                    </div>

                    <div className="onb-method-preview" aria-hidden="true">
                      {id === 'letters' && (
                        <div className="onb-mini-keys" dir="rtl">
                          <span>ق</span>
                          <span>ل</span>
                          <span>ه</span>
                        </div>
                      )}
                      {id === 'canvas' && (
                        <svg viewBox="0 0 64 28" className="onb-mini-canvas">
                          <line x1="2" y1="20" x2="62" y2="20" stroke="currentColor" opacity="0.25" strokeWidth="1" />
                          <path
                            d="M52 10 C48 22, 40 20, 36 16 C32 12, 26 20, 14 19"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                        </svg>
                      )}
                      {id === 'paper' && (
                        <div className="onb-mini-paper">
                          <Camera size={16} strokeWidth={1.5} />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <footer className="onb-footer">
        {step > 0 ? (
          <button
            type="button"
            className="btn btn-quiet"
            onClick={goBack}
            data-testid="onboarding-back"
          >
            <ArrowLeft size={16} strokeWidth={1.6} aria-hidden="true" />
            <span>Back</span>
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          className="btn btn-primary onb-next-btn"
          disabled={!canProceed}
          onClick={goNext}
          data-testid={step === 2 ? 'onboarding-start' : 'onboarding-next'}
        >
          <span>{step === 2 ? 'Start with Al-Ikhlas' : 'Next'}</span>
          <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
}
