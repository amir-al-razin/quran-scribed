import { useEffect } from 'react';
import { onSound } from '../../audio/player';
import { addPracticeTime } from '../../db';
import { PracticeClock } from '../services';

/** Written this often while practice goes on, so an app that is closed at once loses very little. */
const SAVE_EVERY = 15_000;

/** Count active time while practice is open. A touch only moves a number; saving happens on its own. */
export function usePracticeTime(): void {
  useEffect(() => {
    const clock = new PracticeClock();
    clock.open(Date.now(), !document.hidden);
    const save = () => {
      const times = clock.take(Date.now());
      if (times.size > 0) void addPracticeTime(times).catch(() => clock.giveBack(times));
    };
    const touch = () => clock.touch(Date.now());
    const move = (e: PointerEvent) => e.buttons > 0 && touch();
    const onHide = () => {
      clock.show(!document.hidden, Date.now());
      save();
    };
    const offSound = onSound((on) => clock.sound(on, Date.now()));
    const timer = window.setInterval(save, SAVE_EVERY);
    const how = { capture: true, passive: true };
    const signs = ['pointerdown', 'keydown', 'wheel', 'scroll'] as const;
    signs.forEach((s) => window.addEventListener(s, touch, how));
    window.addEventListener('pointermove', move, how);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => {
      offSound();
      window.clearInterval(timer);
      signs.forEach((s) => window.removeEventListener(s, touch, how));
      window.removeEventListener('pointermove', move, how);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
      clock.close(Date.now());
      save();
    };
  }, []);
}
