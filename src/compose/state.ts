import type { TypedWord } from '../types.ts';

/** Immutable editor snapshot for one ayah/part being composed. */
export interface ComposeSnapshot {
  readonly words: readonly TypedWord[];
  readonly activeWord: number;
}

/** Full immutable compose state with undo history. */
export interface ComposeState extends ComposeSnapshot {
  readonly history: readonly ComposeSnapshot[];
}

export function createComposeState(): ComposeState {
  return {
    words: [{ keys: [] }],
    activeWord: 0,
    history: [],
  };
}

function pushHistory(state: ComposeState, next: ComposeSnapshot): ComposeState {
  return {
    words: next.words,
    activeWord: next.activeWord,
    history: [...state.history, { words: state.words, activeWord: state.activeWord }],
  };
}

function clampActive(active: number, length: number): number {
  if (length <= 0) return 0;
  if (active < 0) return 0;
  if (active >= length) return length - 1;
  return active;
}

/** Append a key id (letter or mark) to the active word. */
export function pressKey(state: ComposeState, keyId: string): ComposeState {
  const idx = clampActive(state.activeWord, state.words.length);
  const nextWords = state.words.map((w, i) =>
    i === idx ? { keys: [...w.keys, keyId] } : w,
  );
  return pushHistory(state, { words: nextWords, activeWord: idx });
}

/**
 * End the active word and move to the next word.
 * If the active word is already empty and at the end, do nothing (prevents phantom blank words).
 */
export function pressSpace(state: ComposeState): ComposeState {
  const idx = clampActive(state.activeWord, state.words.length);
  const current = state.words[idx] ?? { keys: [] };
  if (current.keys.length === 0 && idx === state.words.length - 1) {
    return state;
  }
  const nextWords = [...state.words];
  nextWords.splice(idx + 1, 0, { keys: [] });
  return pushHistory(state, { words: nextWords, activeWord: idx + 1 });
}

/**
 * Remove the last pressed key (mark first, then letter) from the active word.
 * If the active word is empty and not the first word, merge back to the previous word
 * (deleting the empty slot so the user stays in a valid, gap-free word list).
 */
export function pressBackspace(state: ComposeState): ComposeState {
  const idx = clampActive(state.activeWord, state.words.length);
  const current = state.words[idx] ?? { keys: [] };

  if (current.keys.length > 0) {
    const nextWords = state.words.map((w, i) =>
      i === idx ? { keys: w.keys.slice(0, -1) } : w,
    );
    return pushHistory(state, { words: nextWords, activeWord: idx });
  }

  if (idx === 0) {
    return state;
  }

  const nextWords = state.words.filter((_, i) => i !== idx);
  return pushHistory(state, { words: nextWords, activeWord: idx - 1 });
}

/** Select an earlier (or later) word for editing. Clamped to valid bounds. */
export function selectWord(state: ComposeState, wordIndex: number): ComposeState {
  const nextIdx = clampActive(wordIndex, state.words.length);
  if (nextIdx === state.activeWord) return state;
  return pushHistory(state, { words: state.words, activeWord: nextIdx });
}

/** Clear all typed words back to a single empty word, preserving undo history. */
export function clearCompose(state: ComposeState): ComposeState {
  if (state.words.length === 1 && state.words[0]!.keys.length === 0 && state.activeWord === 0) {
    return state;
  }
  return pushHistory(state, { words: [{ keys: [] }], activeWord: 0 });
}

/** Step back one action in the undo stack. */
export function undoCompose(state: ComposeState): ComposeState {
  if (state.history.length === 0) return state;
  const prev = state.history[state.history.length - 1]!;
  return {
    words: prev.words,
    activeWord: prev.activeWord,
    history: state.history.slice(0, -1),
  };
}
