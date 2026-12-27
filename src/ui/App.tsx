import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { BarChart3, BookOpen, Home, Keyboard, Settings } from 'lucide-react';
import type { Attempt, AyahRange, SurahMeta } from '../types';
import {
  clearDraft,
  db,
  DEFAULT_SETTINGS,
  getSettings,
  loadDraft,
  requestPersistentStorage,
  updateSettings,
  type AppSettings,
  type PracticeDraft,
  type PracticeInputMode,
} from '../db';
import { dueNowCards, getSurahs, type LearningCard } from './services';
import { applyTheme } from './utils/theme';
import { formatRange, formatWhen } from './utils/format';
import { HomeView } from './components/HomeView';
import { PracticeView } from './components/PracticeView';
import { MushafView } from './components/MushafView';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';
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
import { recall, remember } from './utils/viewState';
import { isNativeAndroid, isNativeApp } from './utils/platform';
import { syncDailyReminder } from './utils/reminders';

type TabId = 'home' | 'practice' | 'mushaf' | 'progress' | 'settings';

/** The screen to open first: the same one after a reload or coming back from the About page. */
function initialTab(): TabId {
  const last = recall<TabId>('tab', 'home');
  // Practice reopens from its saved work on Home.
  return last === 'mushaf' || last === 'progress' || last === 'settings' ? last : 'home';
}

function rangeKey(r: AyahRange): string {
  return `${r.surah}:${r.from}-${r.to}`;
}

export function App() {
  const [hash, setHash] = useState(() => (typeof window !== 'undefined' ? window.location.hash : ''));
  const [tab, setTab] = useState<TabId>(initialTab);
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [cards, setCards] = useState<LearningCard[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [draft, setDraft] = useState<PracticeDraft | null>(null);
  const [activeRange, setActiveRange] = useState<AyahRange | null>(null);
  const [activeMode, setActiveMode] = useState<'practice' | 'joining'>('practice');
  const [activeInputMethod, setActiveInputMethod] = useState<PracticeInputMode | undefined>(undefined);
  // Counts practice starts, so changing a setting never restarts the open practice.
  const [practiceSession, setPracticeSession] = useState(0);
  const [resumeDraft, setResumeDraft] = useState<PracticeDraft | null>(null);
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
  const shortcutHandledRef = useRef(false);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const reloadDbState = useCallback(async () => {
    const [loadedSettings, loadedCards, loadedAttempts, loadedDraft] = await Promise.all([
      getSettings(),
      db.cards.toArray(),
      db.attempts.toArray(),
      loadDraft(),
    ]);
    setSettings(loadedSettings);
    setCards(loadedCards);
    setAttempts(loadedAttempts);
    setDraft(loadedDraft);
    applyTheme(loadedSettings.theme, loadedSettings.palette);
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
  }, [tab, ready]);

  useEffect(() => {
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('system', settings.palette);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme, settings.palette]);

  useEffect(() => {
    if (!ready || !isNativeAndroid() || !settings.notificationsEnabled) return;
    void syncDailyReminder(true, settings.reminderTime);
  }, [ready, settings.notificationsEnabled, settings.reminderTime]);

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
    const due = dueNowCards(cards, Date.now());
    if (due.length === 0) return;

    const timer = window.setInterval(() => {
      const now = new Date();
      const [hh, mm] = settings.reminderTime.split(':').map(Number);
      if (now.getHours() === hh && now.getMinutes() === mm) {
        new Notification('Quran Scribe', {
          body: `${due.length} ${due.length === 1 ? 'portion is' : 'portions are'} due for revision.`,
        });
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [settings.notificationsEnabled, settings.reminderTime, cards]);

  const handleUpdateSettings = async (patch: Partial<Omit<AppSettings, 'id'>>) => {
    const next = await updateSettings(patch);
    setSettings(next);
    if (patch.theme || patch.palette) applyTheme(next.theme, next.palette);
  };

  const handleStartPractice = (
    range: AyahRange,
    mode: 'practice' | 'joining',
    inputMethod?: PracticeInputMode
  ) => {
    if (tab === 'home') {
      // The search has done its job; Home opens at the top after practice.
      remember('home.query', '');
      remember('scroll.home', 0);
    }
    setResumeDraft(null);
    setActiveRange(range);
    setActiveMode(mode);
    setActiveInputMethod(inputMethod);
    setPracticeSession((n) => n + 1);
    if (inputMethod && inputMethod !== settings.practiceMode) {
      void handleUpdateSettings({ practiceMode: inputMethod });
    }
    setTab('practice');
  };

  const handleResumeDraft = () => {
    if (!draft) return;
    setResumeDraft(draft);
    setActiveRange(draft.range);
    setActiveMode(draft.mode);
    setPracticeSession((n) => n + 1);
    setTab('practice');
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
    await clearDraft();
    setDraft(null);
    setResumeDraft(null);
  };

  // Practice saves its last change while closing, after Home has already read the draft.
  const handleDraftSaved = async () => {
    setDraft(await loadDraft());
  };

  const handlePracticeExit = async () => {
    await reloadDbState();
    setTab('home');
  };

  const handlePracticeComplete = async (completedRange: AyahRange, ratedAgain: boolean, nextDue: number) => {
    const key = rangeKey(completedRange);
    setResumeDraft(null);
    setActiveRange(null);

    if (ratedAgain && !retriedKeys.has(key)) {
      setRetriedKeys((prev) => new Set(prev).add(key));
      setRetryQueue((prev) => (prev.some((r) => rangeKey(r) === key) ? prev : [...prev, completedRange]));
    } else {
      setRetryQueue((prev) => prev.filter((r) => rangeKey(r) !== key));
    }

    await reloadDbState();
    const when = formatWhen(nextDue);
    setSavedNote(
      ratedAgain
        ? `Saved. Try ${formatRange(completedRange)} again when you are ready`
        : `Saved. ${formatRange(completedRange)} comes back ${/^(In|Tomorrow|Right)/.test(when) ? when[0].toLowerCase() + when.slice(1) : `on ${when}`}`
    );
    setTab('home');
  };

  const handleRemovePortion = async (card: LearningCard) => {
    await db.cards.delete(card.id);
    setRetryQueue((prev) => prev.filter((r) => rangeKey(r) !== rangeKey(card.range)));
    await reloadDbState();
  };

  const openPracticeTab = () => {
    if (tab === 'practice' && activeRange) return;
    // Unfinished work comes first: opening the range afresh would overwrite it.
    if (draft) {
      handleResumeDraft();
      return;
    }
    if (activeRange) {
      handleStartPractice(activeRange, activeMode);
      return;
    }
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
          setActiveRange({ surah: 112, from: 1, to: surahs.find((s) => s.n === 112)?.ayahs ?? 4 });
          setActiveMode('practice');
          setActiveInputMethod(method);
          setTab('practice');
        }}
      />
    );
  }

  const navItems: Array<{ id: TabId; label: string; icon: typeof Home; onClick: () => void }> = [
    { id: 'home', label: 'Home', icon: Home, onClick: () => setTab('home') },
    { id: 'practice', label: 'Practise', icon: Keyboard, onClick: openPracticeTab },
    { id: 'mushaf', label: 'Mushaf', icon: BookOpen, onClick: () => setTab('mushaf') },
    { id: 'progress', label: 'Progress', icon: BarChart3, onClick: () => setTab('progress') },
    { id: 'settings', label: 'Settings', icon: Settings, onClick: () => setTab('settings') },
  ];

  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const dueCount = dueNowCards(cards, Date.now()).length;
  const hasHistory = cards.length > 0 || attempts.length > 0;
  const offlineReady = showOfflineReady;
  const showInstallOffer =
    ready && !isNativeApp() && attempts.length > 0 && !installInfo.installed && !installDismissed;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <button type="button" className="brand" onClick={() => setTab('home')}>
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
                className={`sidebar-nav-btn ${tab === item.id ? 'is-active' : ''}`}
                aria-current={tab === item.id ? 'page' : undefined}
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

      <header className={`mobile-topbar ${tab === 'practice' ? 'is-hidden' : ''}`}>
        <button type="button" className="brand" onClick={() => setTab('home')}>
          <BrandMark />
          <span>Quran Scribe</span>
        </button>
        {(isOffline || (dueCount > 0 && tab !== 'home')) && (
          <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
            {isOffline ? 'Offline' : `${dueCount} due`}
          </span>
        )}
      </header>

      <main className={`main-area ${tab === 'practice' ? 'is-practicing' : ''}`}>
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
                retryQueue={retryQueue}
                practiceMode={settings.practiceMode}
                readFirst={settings.readFirst}
                onReadFirstChange={(value) => void handleUpdateSettings({ readFirst: value })}
                onStartPractice={handleStartPractice}
                onResumeDraft={handleResumeDraft}
                onDiscardDraft={handleDiscardDraft}
                offlineReady={offlineReady && !savedNote}
                installInfo={installInfo}
                showInstallOffer={showInstallOffer}
                onDismissInstall={handleDismissInstall}
              />
            )}

            {tab === 'practice' && activeRange && (
              <PracticeView
                key={practiceSession}
                range={activeRange}
                mode={activeMode}
                initialInputMethod={activeInputMethod}
                settings={settings}
                initialDraft={resumeDraft}
                onUpdateSettings={handleUpdateSettings}
                onExit={handlePracticeExit}
                onDraftSaved={handleDraftSaved}
                onComplete={handlePracticeComplete}
              />
            )}

            {tab === 'mushaf' && (
              <MushafView
                surahs={surahs}
                onPracticeRange={(range) => handleStartPractice(range, 'practice')}
              />
            )}

            {tab === 'progress' && (
              <ProgressView
                surahs={surahs}
                attempts={attempts}
                cards={cards}
                onRemovePortion={(card) => void handleRemovePortion(card)}
              />
            )}

            {tab === 'settings' && (
              <SettingsView
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onDataRestored={reloadDbState}
                installInfo={installInfo}
                offlineData={offlineData}
              />
            )}
          </>
        )}
      </main>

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
              className={`bottom-nav-btn ${tab === item.id ? 'is-active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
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
