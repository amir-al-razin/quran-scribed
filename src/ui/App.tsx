import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { BarChart3, BookOpen, Home, Keyboard, Settings } from 'lucide-react';
import type { Attempt, AyahRange, AyahRef, SurahMeta } from '../types';
import {
  atWhatIsLeft,
  clearDraft,
  db,
  DEFAULT_SETTINGS,
  getPlan,
  getSettings,
  holdsWork,
  isWritten,
  leftToWrite,
  loadDrafts,
  requestPersistentStorage,
  savePlan,
  updateSettings,
  type AppSettings,
  type DraftSlot,
  type PracticeDraft,
  type PracticeInputMode,
} from '../db';
import {
  ayahFacts,
  ayahKey,
  dueNowCards,
  firstPractised,
  getSurahs,
  isRangeKnown,
  learnAnyway,
  learnMoreToday,
  planDay,
  reviseMoreToday,
  withTodayOpen,
  withTodaySettled,
  type LearningCard,
  type PlanDay,
  type StudyPlan,
} from './services';
import { applyTheme } from './utils/theme';
import { formatWhen } from './utils/format';
import { portionName, practiceNote, reminderText, surahName } from './utils/planText';
import { HomeView } from './components/HomeView';
import { SurahListView } from './components/SurahListView';
import { PracticeView, type AfterPractice } from './components/PracticeView';
import { MushafView, showInMushaf } from './components/MushafView';
import { ProgressView } from './components/ProgressView';
import { SurahProgressView } from './components/SurahProgressView';
import { SettingsView } from './components/SettingsView';
import { MoreView } from './components/MoreView';
import { PlanSheet } from './components/PlanSheet';
import { OnboardingFlow } from './components/OnboardingFlow';
import { BrandMark } from './components/BrandMark';
import { useInstallInfo } from './utils/install';
import { applyPwaUpdate, initPwa } from './utils/pwa';
import {
  detectCachedOfflineData,
  getOfflineDataStatus,
  prefetchQuranData,
  subscribeOfflineDataStatus,
  type OfflineDataStatus,
} from './utils/offlinePrefetch';
import { withBase } from './utils/base';
import { recall, remember, useRemembered } from './utils/viewState';
import { isNativeAndroid, isNativeApp } from './utils/platform';
import { syncDailyReminder } from './utils/reminders';
import { keepRecitationsShort } from '../audio/store';
import { keepMeaningsShort } from '../meanings/store';

type TabId = 'home' | 'surahs' | 'practice' | 'mushaf' | 'progress' | 'settings' | 'more' | 'surah';

/** Screens opened from another one. Back leads there. */
type ParentId = 'home' | 'settings' | 'progress';
const PARENT: Partial<Record<TabId, ParentId>> = { surahs: 'home', more: 'settings', surah: 'progress' };

/** The screen to open first: the same one after a reload or coming back from the About page. */
function initialTab(): TabId {
  const last = recall<TabId>('tab', 'home');
  // Practice reopens from its saved work on Home.
  return last === 'practice' ? 'home' : last;
}

function rangeKey(r: AyahRange): string {
  return `${r.surah}:${r.from}-${r.to}`;
}

/** Whether today has another part besides this one. */
function hasMore(day: PlanDay, range: AyahRange): boolean {
  const covered = (r: AyahRange) => r.surah === range.surah && r.from >= range.from && r.to <= range.to;
  return day.portions.some((r) => !covered(r)) || day.fresh.some((r) => !covered(r));
}

/** Ayahs with work that is not finished yet. They show as started. */
function begunIn(drafts: Array<PracticeDraft | null>): Set<number> {
  const out = new Set<number>();
  for (const d of drafts) {
    for (const i of d?.items ?? []) if (holdsWork(i) && !isWritten(i)) out.add(ayahKey(d!.range.surah, i.ayah));
  }
  return out;
}

export function App() {
  const [hash, setHash] = useState(() => (typeof window !== 'undefined' ? window.location.hash : ''));
  const [tab, setTab] = useState<TabId>(initialTab);
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  /** The surah whose progress is open. */
  const [surahShown, setSurahShown] = useRemembered('progress.surah', 112);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [cards, setCards] = useState<LearningCard[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [drafts, setDrafts] = useState<Record<DraftSlot, PracticeDraft | null>>({ active: null, ayah: null });
  const draft = drafts.active ?? drafts.ayah;
  const begun = useMemo(() => begunIn([drafts.active, drafts.ayah]), [drafts]);
  const [draftSlot, setDraftSlot] = useState<DraftSlot>('active');
  /** The screen practice was opened from. It leads back there. */
  const [practiceFrom, setPracticeFrom] = useState<'home' | 'surah'>('home');
  /** Ayahs that became learned a moment ago. Their squares fill once, on the next screen that shows them. */
  const [justLearned, setJustLearned] = useState<ReadonlySet<number>>(new Set());
  const [activeRange, setActiveRange] = useState<AyahRange | null>(null);
  const [activeMode, setActiveMode] = useState<'practice' | 'joining'>('practice');
  const [activeInputMethod, setActiveInputMethod] = useState<PracticeInputMode | undefined>(undefined);
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [planSheet, setPlanSheet] = useState<'choose' | 'change' | null>(null);
  /** The open practice belongs to today's plan, so finishing it goes on to the next part. */
  const [planRun, setPlanRun] = useState<{ note: string | null; isNew: boolean; more: boolean } | null>(null);
  // Counts practice starts, so changing a setting never restarts the open practice.
  const [practiceSession, setPracticeSession] = useState(0);
  const [resumeDraft, setResumeDraft] = useState<PracticeDraft | null>(null);
  /** Where practice was left, also when nothing was done there. Kept only while the app is open. */
  const [opened, setOpened] = useState<PracticeDraft | null>(null);
  const [retryQueue, setRetryQueue] = useState<AyahRange[]>([]);
  const [retriedKeys, setRetriedKeys] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [offlineData, setOfflineData] = useState<OfflineDataStatus>(() => getOfflineDataStatus());
  const [showOfflineReady, setShowOfflineReady] = useState(false);
  const offlineNotifiedRef = useRef(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [installDismissed, setInstallDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      // Keep existing localStorage key so returning users do not see the dismissed offer again.
      return window.localStorage.getItem('quran-scribed-install-offer-dismissed') === '1';
    } catch {
      return false;
    }
  });
  const installInfo = useInstallInfo();
  const hasPlan = plan !== null && !plan.paused;
  const shortcutHandledRef = useRef(false);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const reloadDbState = useCallback(async () => {
    const [loadedSettings, loadedCards, loadedAttempts, loadedDrafts, loadedPlan] = await Promise.all([
      getSettings(),
      db.cards.toArray(),
      db.attempts.toArray(),
      loadDrafts(),
      getPlan(),
    ]);
    setSettings(loadedSettings);
    setCards(loadedCards);
    setAttempts(loadedAttempts);
    setDrafts(loadedDrafts);
    setPlan(loadedPlan);
    applyTheme(loadedSettings.theme, loadedSettings.palette);
    return { cards: loadedCards, attempts: loadedAttempts, plan: loadedPlan };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedSurahs] = await Promise.all([getSurahs(), reloadDbState()]);
      if (!active) return;
      setSurahs(loadedSurahs);
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [reloadDbState]);

  useEffect(() => {
    initPwa({
      onNeedRefresh: () => setUpdateReady(true),
      onOfflineReady: () => {},

    });
  }, []);

  useEffect(() => keepRecitationsShort(), []);
  useEffect(() => keepMeaningsShort(), []);

  useEffect(() => subscribeOfflineDataStatus(setOfflineData), []);

  // Portions become due while the app stays open or waits in the background.
  useEffect(() => {
    if (tab === 'practice') return;
    const refresh = () => setTick((n) => n + 1);
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [tab]);

  useEffect(() => {
    if (!savedNote) return;
    const timer = window.setTimeout(() => setSavedNote(null), 5000);
    return () => window.clearTimeout(timer);
  }, [savedNote]);

  useEffect(() => {
    if (justLearned.size === 0 || (tab !== 'home' && tab !== 'surah')) return;
    const timer = window.setTimeout(() => setJustLearned(new Set()), 1500);
    return () => window.clearTimeout(timer);
  }, [justLearned, tab]);

  useEffect(() => {
    if (offlineData.state !== 'ready') {
      offlineNotifiedRef.current = false;
      return;
    }
    if (offlineNotifiedRef.current) return;
    offlineNotifiedRef.current = true;
    // Worth saying once, not on every visit. The phone app is always offline-ready.
    if (isNativeApp()) return;
    try {
      if (window.localStorage.getItem('quran-scribe-offline-told') === '1') return;
      window.localStorage.setItem('quran-scribe-offline-told', '1');
    } catch {
      // without storage it is simply said again
    }
    setShowOfflineReady(true);
    const timer = window.setTimeout(() => setShowOfflineReady(false), 5000);
    return () => window.clearTimeout(timer);
  }, [offlineData.state]);

  useEffect(() => {
    if (!ready || isNativeApp()) return;
    let idleId: number | null = null;
    let timerId: number | null = null;
    const start = () => {
      void (async () => {
        if (await detectCachedOfflineData()) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        await prefetchQuranData().catch(() => {});
      })();
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === 'function') {
      idleId = ric(start, { timeout: 1500 });
    } else {
      timerId = window.setTimeout(start, 800);
    }
    return () => {
      if (idleId !== null) {
        const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        cic?.(idleId);
      }
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [ready]);

  useEffect(() => {
    if (!installInfo.installed || typeof window === 'undefined') return;
    try {
      // Keep existing localStorage key so returning users do not trigger an extra storage prompt.
      if (window.localStorage.getItem('quran-scribed-persist-requested') === '1') return;
      window.localStorage.setItem('quran-scribed-persist-requested', '1');
    } catch {
      // storage might be unavailable; still ask once this session
    }
    void requestPersistentStorage().catch(() => {});
  }, [installInfo.installed]);

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
  }, []);

  // Each screen comes back at the place it was scrolled to. Practice always starts at the top.
  useLayoutEffect(() => {
    if (!ready) return;
    remember('tab', tab);
    const goTo = (top: number) => window.scrollTo({ top, behavior: 'instant' });
    if (tab === 'practice') {
      goTo(0);
      return;
    }
    const key = `scroll.${tab}`;
    const target = recall(key, 0);
    const start = performance.now();
    let restoring = true;
    let frame = 0;
    // Some content loads a moment later and changes the height, so hold the place until it settles.
    const restore = () => {
      if (!restoring) return;
      if (Math.abs(window.scrollY - target) > 1) goTo(target);
      const waited = performance.now() - start;
      const there = Math.abs(window.scrollY - target) <= 1;
      if (target === 0 || waited > 1500 || (there && waited > 600)) restoring = false;
      else frame = requestAnimationFrame(restore);
    };
    const letGo = () => {
      restoring = false;
    };
    const onScroll = () => {
      if (!restoring) remember(key, Math.round(window.scrollY));
    };
    restore();
    const touches = ['pointerdown', 'wheel', 'keydown'] as const;
    touches.forEach((t) => window.addEventListener(t, letGo, { passive: true }));
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      touches.forEach((t) => window.removeEventListener(t, letGo));
      window.removeEventListener('scroll', onScroll);
    };
  }, [tab, ready, practiceSession]);

  // A screen opened from another one takes one step in the browser history, so Back leads out of it.
  const afterSub = useRef<(() => void) | null>(null);
  useEffect(() => {
    const parent = PARENT[tab];
    if (tab === 'home' || tab === 'settings' || tab === 'progress') remember(`sub.${tab}`, null);
    if (!parent) return;
    remember(`sub.${parent}`, tab);
    if (!window.history.state?.qsSub) window.history.pushState({ qsSub: true }, '');
    const onPop = () => {
      if (window.history.state?.qsSub) return; // only a sheet on top of it was closed
      const next = afterSub.current;
      afterSub.current = null;
      if (next) next();
      else setTab(parent);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [tab]);

  /** Do something that leaves the present screen, once its step in the history is gone. */
  const leaveSub = (next: () => void) => {
    const state = window.history.state as { qsSub?: boolean; __qsSheet?: number } | null;
    if (!PARENT[tab] || !state?.qsSub) {
      next();
      return;
    }
    const onItsWay = afterSub.current !== null;
    afterSub.current = next;
    if (!onItsWay) window.history.go(state.__qsSheet ? -2 : -1);
  };

  /** Home, Progress or Settings, on the screen where it was left. Pressed there, it goes to the first one. */
  const goTo = (id: ParentId) => {
    if (tab === id) return;
    if (PARENT[tab] === id) leaveSub(() => setTab(id));
    else leaveSub(() => setTab(recall<TabId | null>(`sub.${id}`, null) ?? id));
  };

  const openInMushaf = (ayah: AyahRef, page: number) =>
    leaveSub(() => {
      showInMushaf(ayah, page);
      setTab('mushaf');
    });

  useEffect(() => {
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('system', settings.palette);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme, settings.palette]);

  useEffect(() => {
    if (!ready || !isNativeAndroid() || !settings.notificationsEnabled) return;
    void syncDailyReminder(true, settings.reminderTime, hasPlan);
  }, [ready, settings.notificationsEnabled, settings.reminderTime, hasPlan]);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (document.querySelector('.sheet-backdrop')) {
        window.history.back();
        return;
      }
      if (tab === 'practice') {
        if (window.history.state?.qsPractice || canGoBack) {
          window.history.back();
        } else {
          setTab('home');
        }
        return;
      }
      if (PARENT[tab]) {
        if (window.history.state?.qsSub) window.history.back();
        else setTab(PARENT[tab]!);
        return;
      }
      if (tab !== 'home') {
        setTab('home');
        return;
      }
      void CapacitorApp.exitApp();
    }).then((h) => {
      handle = h;
    });
    return () => {
      if (handle) void handle.remove();
    };
  }, [tab]);

  useEffect(() => {
    if (isNativeAndroid()) return;
    if (!settings.notificationsEnabled || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;

    const timer = window.setInterval(() => {
      const now = new Date();
      const [hh, mm] = settings.reminderTime.split(':').map(Number);
      if (now.getHours() !== hh || now.getMinutes() !== mm) return;
      let body: string | null;
      if (plan && !plan.paused) {
        const day = planDay(plan, cards, attempts, now.getTime());
        body = day.status === 'todo' ? reminderText(surahs, day.portions, day.fresh) : null;
      } else {
        body = reminderText(surahs, dueNowCards(cards, now.getTime()).map((c) => c.range), []);
      }
      if (body) new Notification('Quran Scribe', { body });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [settings.notificationsEnabled, settings.reminderTime, surahs, cards, attempts, plan]);

  const handleUpdateSettings = async (patch: Partial<Omit<AppSettings, 'id'>>) => {
    const next = await updateSettings(patch);
    setSettings(next);
    if (patch.theme || patch.palette) applyTheme(next.theme, next.palette);
  };

  const handleStartPractice = (
    range: AyahRange,
    mode: 'practice' | 'joining',
    inputMethod?: PracticeInputMode,
    from: 'home' | 'surah' = 'home'
  ) => {
    // The search has done its job; Home opens at the top after practice.
    if (tab === 'surahs') {
      remember('home.query', '');
      remember('scroll.surahs', 0);
      remember('sub.home', null);
    }
    if (tab === 'surahs' || tab === 'home') remember('scroll.home', 0);
    // One ayah on its own never takes the place of other unfinished work.
    const waits = drafts.active && rangeKey(drafts.active.range) !== rangeKey(range);
    setDraftSlot(waits && range.from === range.to ? 'ayah' : 'active');
    setPracticeFrom(from);
    setResumeDraft(null);
    setOpened(null);
    setActiveRange(range);
    setActiveMode(mode);
    setActiveInputMethod(inputMethod);
    setPlanRun(null);
    setPracticeSession((n) => n + 1);
    if (inputMethod && inputMethod !== settings.practiceMode) {
      void handleUpdateSettings({ practiceMode: inputMethod });
    }
    setTab('practice');
  };

  /** Go on with unfinished work, at the first thing that is left. */
  const resumeWork = (work: PracticeDraft, from: 'home' | 'surah') => {
    setResumeDraft(atWhatIsLeft(work));
    setDraftSlot(work.id);
    setPracticeFrom(from);
    setActiveRange(work.range);
    setActiveMode(work.mode);
    setOpened(null);
    setPlanRun(null);
    setPracticeSession((n) => n + 1);
    setTab('practice');
  };

  /** Practise from the surah screen. Work already begun on the same ayahs goes on where it was. */
  const practiseHere = (range: AyahRange) => {
    const own = [drafts.active, drafts.ayah].find((d) => {
      const left = d && d.mode === 'practice' && d.range.surah === range.surah ? leftToWrite(d) : [];
      return left[0] === range.from && left[left.length - 1] === range.to && left.length === range.to - range.from + 1;
    });
    if (own) resumeWork(own, 'surah');
    else handleStartPractice(range, 'practice', undefined, 'surah');
  };

  const handleResumeDraft = () => {
    if (!draft) return;
    resumeWork(draft, 'home');
    // Unfinished work from the plan goes on with the plan.
    const day = plan && !plan.paused ? planDay(plan, cards, attempts, Date.now()) : null;
    const isNew = !isRangeKnown(firstPractised(cards, attempts), draft.range);
    setPlanRun(
      day?.next
        ? { note: isNew ? 'Today · new ayahs' : 'Today · revision', isNew, more: hasMore(day, draft.range) }
        : null
    );
  };

  /** Open practice as it was left a moment ago. */
  const reopen = (last: PracticeDraft) => {
    setResumeDraft(last);
    setDraftSlot(last.id);
    setOpened(null);
    setActiveRange(last.range);
    setActiveMode(last.mode);
    setPracticeSession((n) => n + 1);
    setTab('practice');
  };

  const handleSavePlan = async (next: StudyPlan | null) => {
    // Saved first: Learn more leads on at once, and practice reads the plan again from the database.
    await savePlan(next);
    setPlan(next);
  };

  // What a day asks for is settled when it begins, so that doing it does not change it.
  const settling = useRef(false);
  useEffect(() => {
    if (!ready || !plan || plan.paused || tab === 'practice' || settling.current) return;
    const next = withTodaySettled(plan, cards, attempts, Date.now());
    if (next === plan) return;
    settling.current = true;
    void handleSavePlan(next).finally(() => {
      settling.current = false;
    });
  });

  /** Open the next part of today. False when nothing is left. */
  const startNextOf = (saved: StudyPlan | null, nowCards: LearningCard[], nowAttempts: Attempt[]): boolean => {
    if (!saved || saved.paused) return false;
    // Practice may go on past midnight without a look at Home.
    const p = withTodaySettled(saved, nowCards, nowAttempts, Date.now());
    if (p !== saved) void handleSavePlan(p);
    const day = planDay(p, nowCards, nowAttempts, Date.now());
    if (!day.next) return false;
    handleStartPractice(day.next.range, 'practice');
    setPlanRun({ note: practiceNote(day), isNew: day.next.kind === 'new', more: hasMore(day, day.next.range) });
    return true;
  };

  const handleDismissInstall = () => {
    try {
      window.localStorage.setItem('quran-scribed-install-offer-dismissed', '1');
    } catch {
      // ignore storage errors
    }
    setInstallDismissed(true);
  };

  const handleDiscardDraft = async () => {
    if (!draft) return;
    await clearDraft(draft.id);
    setDrafts(await loadDrafts());
    setResumeDraft(null);
    setOpened(null);
  };

  // Practice saves its last change while closing, after Home has already read the draft.
  const handleDraftSaved = async () => {
    await readPractice();
  };

  /** Read what practice saved, and note which ayahs became learned by it. */
  const readPractice = async () => {
    const learned = (c: LearningCard[], a: Attempt[]) =>
      [...ayahFacts(c, a)].filter(([, f]) => f.learned).map(([key]) => key);
    const before = new Set(learned(cards, attempts));
    const saved = await reloadDbState();
    const now = learned(saved.cards, saved.attempts).filter((key) => !before.has(key));
    if (now.length > 0) setJustLearned((prev) => new Set([...prev, ...now]));
    return saved;
  };

  /** Back to the screen practice was opened from. */
  const leavePractice = () => {
    // The surah screen takes over practice's step in the history, so Back leads on to Progress.
    if (practiceFrom === 'surah' && window.history.state?.qsPractice) window.history.replaceState({ qsSub: true }, '');
    setTab(practiceFrom);
  };

  const handlePracticeExit = async () => {
    await readPractice();
    leavePractice();
  };

  const handlePracticeComplete = async (
    completedRange: AyahRange,
    ratedAgain: boolean,
    nextDue: number,
    then: AfterPractice
  ) => {
    const key = rangeKey(completedRange);
    const saved = await readPractice();
    if (then === 'together') {
      // The same ayahs once more, now in one go. They are learned, so nothing is read first.
      setPlanRun((now) => now && { ...now, note: null, isNew: false });
      setResumeDraft(null);
      setOpened(null);
      setActiveMode('practice');
      setPracticeSession((n) => n + 1);
      return;
    }
    if (planRun && then === 'go-on') {
      if (startNextOf(saved.plan, saved.cards, saved.attempts)) return;
    }
    setResumeDraft(null);
    setActiveRange(null);

    if (ratedAgain && !retriedKeys.has(key)) {
      setRetriedKeys((prev) => new Set(prev).add(key));
      setRetryQueue((prev) => (prev.some((r) => rangeKey(r) === key) ? prev : [...prev, completedRange]));
    } else {
      setRetryQueue((prev) => prev.filter((r) => rangeKey(r) !== key));
    }

    const when = formatWhen(nextDue);
    // Today says by itself what was learned and what comes next.
    if (planRun && !ratedAgain) setSavedNote(null);
    else setSavedNote(
      ratedAgain
        ? `Saved. Try ${portionName(surahs, completedRange)} again when you are ready.`
        : `Saved. You will see ${portionName(surahs, completedRange)} again ${/^(In|Tomorrow|Right)/.test(when) ? when[0].toLowerCase() + when.slice(1) : `on ${when}`}.`
    );
    leavePractice();
  };

  const handleRemovePortion = async (card: LearningCard) => {
    await db.cards.delete(card.id);
    setRetryQueue((prev) => prev.filter((r) => rangeKey(r) !== rangeKey(card.range)));
    await reloadDbState();
  };

  /** Today's button: unfinished work first, then the next part of the day. */
  const continuePlan = () => {
    if (draft) {
      handleResumeDraft();
      return;
    }
    const day = plan && !plan.paused ? planDay(plan, cards, attempts, Date.now()) : null;
    if (day?.next && opened?.mode === 'practice' && rangeKey(opened.range) === rangeKey(day.next.range)) {
      reopen(opened);
      setPlanRun({ note: practiceNote(day), isNew: day.next.kind === 'new', more: hasMore(day, day.next.range) });
      return;
    }
    startNextOf(plan, cards, attempts);
  };

  const openPracticeTab = () => {
    if (tab === 'practice' && activeRange) return;
    if (opened) {
      reopen(opened);
      return;
    }
    if (draft) {
      handleResumeDraft();
      return;
    }
    if (activeRange) {
      handleStartPractice(activeRange, activeMode);
      return;
    }
    if (startNextOf(plan, cards, attempts)) return;
    const due = dueNowCards(cards, Date.now());
    const retryKeys = new Set(retryQueue.map(rangeKey));
    const nonRetryDue = due.filter((c) => !retryKeys.has(rangeKey(c.range)));
    if (nonRetryDue.length > 0) {
      handleStartPractice(nonRetryDue[0].range, 'practice');
      return;
    }
    if (retryQueue.length > 0) {
      handleStartPractice(retryQueue[0], 'practice');
      return;
    }
    handleStartPractice({ surah: 112, from: 1, to: 1 }, 'practice');
  };

  useEffect(() => {
    if (!ready || shortcutHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (!action) return;
    shortcutHandledRef.current = true;
    if (action === 'mushaf') {
      setTab('mushaf');
    } else if (action === 'revise') {
      openPracticeTab();
    }
    const clean = `${withBase('')}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', clean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const minute = Math.floor(Date.now() / 60_000);
  /** With a chosen revision time, only what today asks for is called due. */
  const [dueCount, waiting] = useMemo((): [number, ReadonlySet<string>] => {
    if (!plan || plan.paused || plan.minutes === undefined) return [dueNowCards(cards, Date.now()).length, new Set()];
    const day = planDay(plan, cards, attempts, Date.now());
    return [day.portions.length, new Set(day.waiting.map((c) => c.id))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, cards, attempts, minute]);

  const showOnboarding =
    ready &&
    !settings.hasCompletedOnboardingV2 &&
    !draft &&
    hash !== '#skip-onboarding';

  if (showOnboarding) {
    return (
      <OnboardingFlow
        cueLang={settings.cueLang}
        haptics={settings.haptics}
        defaultMethod={settings.practiceMode}
        onSkip={() =>
          void handleUpdateSettings({
            hasCompletedOnboarding: true,
            hasCompletedOnboardingV2: true,
          })
        }
        onStart={(method) => {
          void handleUpdateSettings({
            hasCompletedOnboarding: true,
            hasCompletedOnboardingV2: true,
            practiceMode: method,
          });
          setResumeDraft(null);
          setOpened(null);
          setActiveRange({ surah: 112, from: 1, to: surahs.find((s) => s.n === 112)?.ayahs ?? 4 });
          setActiveMode('practice');
          setActiveInputMethod(method);
          setDraftSlot('active');
          setPracticeFrom('home');
          setPlanRun(null);
          setTab('practice');
        }}
      />
    );
  }

  const isLit = (id: TabId) => tab === id || PARENT[tab] === id;
  const navItems: Array<{ id: TabId; label: string; icon: typeof Home; onClick: () => void }> = [
    { id: 'home', label: 'Home', icon: Home, onClick: () => goTo('home') },
    { id: 'practice', label: 'Practise', icon: Keyboard, onClick: () => leaveSub(openPracticeTab) },
    { id: 'mushaf', label: 'Mushaf', icon: BookOpen, onClick: () => leaveSub(() => setTab('mushaf')) },
    { id: 'progress', label: 'Progress', icon: BarChart3, onClick: () => goTo('progress') },
    { id: 'settings', label: 'Settings', icon: Settings, onClick: () => goTo('settings') },
  ];

  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const hasHistory = cards.length > 0 || attempts.length > 0;
  const offlineReady = showOfflineReady;
  const showInstallOffer =
    ready && !isNativeApp() && attempts.length > 0 && !installInfo.installed && !installDismissed;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <button type="button" className="brand" onClick={() => leaveSub(() => setTab('home'))}>
            <BrandMark />
            <span>Quran Scribe</span>
          </button>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-nav-btn ${isLit(item.id) ? 'is-active' : ''}`}
                aria-current={isLit(item.id) ? 'page' : undefined}
                onClick={item.onClick}
              >
                <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {isOffline && <span>Offline</span>}
          {hasHistory && <span className="tabular">{dueCount} due</span>}
        </div>
      </aside>

      <header className={`mobile-topbar ${tab === 'practice' || tab === 'mushaf' || PARENT[tab] ? 'is-hidden' : ''}`}>
        <button type="button" className="brand" onClick={() => leaveSub(() => setTab('home'))}>
          <BrandMark />
          <span>Quran Scribe</span>
        </button>
        {(isOffline || (dueCount > 0 && tab !== 'home')) && (
          <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
            {isOffline ? 'Offline' : `${dueCount} due`}
          </span>
        )}
      </header>

      <main className={`main-area ${tab === 'practice' ? 'is-practicing' : tab === 'mushaf' ? 'is-mushaf' : ''}`}>
        {!ready ? (
          <p className="muted" style={{ margin: '24px 0', fontSize: '0.875rem' }}>
            Loading...
          </p>
        ) : (
          <>
            {tab === 'home' && (
              <HomeView
                surahs={surahs}
                cards={cards}
                attempts={attempts}
                draft={draft}
                begun={begun}
                longestWait={settings.maxIntervalDays}
                justLearned={justLearned}
                plan={plan}
                onContinuePlan={continuePlan}
                onLearnMore={() => {
                  if (!plan) return;
                  const at = Date.now();
                  void handleSavePlan(learnMoreToday(plan, planDay(plan, cards, attempts, at), at));
                }}
                onLearnAnyway={() => plan && void handleSavePlan(learnAnyway(plan, Date.now()))}
                onReviseMore={() => plan && void handleSavePlan(reviseMoreToday(plan, cards, attempts, Date.now()))}
                onMinutesLater={() => plan && void handleSavePlan({ ...plan, minutesLater: true })}
                onOpenPlan={setPlanSheet}
                onResumePlan={() => plan && void handleSavePlan({ ...plan, paused: false })}
                retryQueue={retryQueue}
                onStartPractice={handleStartPractice}
                onChooseSurah={() => setTab('surahs')}
                onResumeDraft={handleResumeDraft}
                onDiscardDraft={handleDiscardDraft}
                offlineReady={offlineReady && !savedNote}
                installInfo={installInfo}
                showInstallOffer={showInstallOffer}
                onDismissInstall={handleDismissInstall}
              />
            )}

            {tab === 'surahs' && (
              <SurahListView
                surahs={surahs}
                cards={cards}
                attempts={attempts}
                longestWait={settings.maxIntervalDays}
                practiceMode={settings.practiceMode}
                readFirst={settings.readFirst}
                onReadFirstChange={(value) => void handleUpdateSettings({ readFirst: value })}
                onStartPractice={(...choice) => leaveSub(() => handleStartPractice(...choice))}
                onBack={() => leaveSub(() => setTab('home'))}
              />
            )}

            {tab === 'practice' && activeRange && (
              <PracticeView
                key={practiceSession}
                surahs={surahs}
                planNote={planRun?.note}
                planNew={planRun?.isNew}
                planMore={planRun?.more}
                range={activeRange}
                mode={activeMode}
                initialInputMethod={activeInputMethod}
                settings={settings}
                initialDraft={resumeDraft}
                slot={draftSlot}
                backTo={practiceFrom === 'surah' ? surahName(surahs, surahShown) : 'Home'}
                onUpdateSettings={handleUpdateSettings}
                onExit={handlePracticeExit}
                onDraftSaved={handleDraftSaved}
                onLeave={setOpened}
                onComplete={handlePracticeComplete}
              />
            )}

            {tab === 'mushaf' && (
              <MushafView
                surahs={surahs}
                onPracticeRange={(range) => handleStartPractice(range, 'practice')}
                audio={settings}
                onAudioChange={(patch) => void handleUpdateSettings(patch)}
                meaningLang={settings.cueLang}
              />
            )}

            {tab === 'progress' && (
              <ProgressView
                surahs={surahs}
                attempts={attempts}
                cards={cards}
                begun={begun}
                waiting={waiting}
                longestWait={settings.maxIntervalDays}
                startLabel={draft ? 'Go on where you left off' : hasPlan ? 'Start today' : 'Start with Al-Ikhlas'}
                onStart={openPracticeTab}
                onOpenSurah={(n) => {
                  if (n !== surahShown) remember('scroll.surah', 0);
                  setSurahShown(n);
                  setTab('surah');
                }}
                translation={settings.cueLang}
                onOpenMushaf={openInMushaf}
              />
            )}

            {tab === 'surah' && (
              <SurahProgressView
                surah={surahShown}
                surahs={surahs}
                attempts={attempts}
                cards={cards}
                begun={begun}
                waiting={waiting}
                justLearned={justLearned}
                longestWait={settings.maxIntervalDays}
                audio={settings}
                onBack={() => leaveSub(() => setTab('progress'))}
                onPractise={(range) => leaveSub(() => practiseHere(range))}
                onOpenMushaf={openInMushaf}
                onRemovePortion={(card) => void handleRemovePortion(card)}
              />
            )}

            {tab === 'settings' && (
              <SettingsView
                settings={settings}
                surahs={surahs}
                plan={plan}
                onOpenPlan={setPlanSheet}
                onUpdateSettings={handleUpdateSettings}
                onOpenMore={() => setTab('more')}
              />
            )}

            {tab === 'more' && (
              <MoreView
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onDataRestored={async () => {
                  const saved = await reloadDbState();
                  if (saved.plan) await handleSavePlan(withTodayOpen(saved.plan));
                }}
                installInfo={installInfo}
                offlineData={offlineData}
                onBack={() => leaveSub(() => setTab('settings'))}
              />
            )}
          </>
        )}
      </main>

      <PlanSheet
        mode={planSheet}
        plan={plan}
        surahs={surahs}
        cards={cards}
        attempts={attempts}
        longestWait={settings.maxIntervalDays}
        onMode={setPlanSheet}
        onSave={(next) => void handleSavePlan(next)}
      />

      {savedNote && tab === 'home' && (
        <p className="offline-ready-line saved-note" role="status" data-testid="saved-note">
          {savedNote}
        </p>
      )}

      {updateReady && tab !== 'practice' && !showOnboarding && (
        <div className="update-banner" role="status" data-testid="update-banner">
          <span>New version ready</span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            data-testid="update-reload-btn"
            onClick={() => applyPwaUpdate()}
          >
            Reload
          </button>
        </div>
      )}

      <nav className={`bottom-nav ${tab === 'practice' ? 'is-hidden' : ''}`} aria-label="Bottom navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`bottom-nav-btn ${isLit(item.id) ? 'is-active' : ''}`}
              aria-current={isLit(item.id) ? 'page' : undefined}
              onClick={item.onClick}
            >
              <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
