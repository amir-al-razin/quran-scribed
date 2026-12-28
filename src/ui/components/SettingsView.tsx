import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Download, HardDrive, Trash2, Upload } from 'lucide-react';
import type { Attempt, ComposeLevel, SurahMeta } from '../../types';
import {
  db,
  DEFAULT_SETTINGS,
  getPlan,
  getSettings,
  getStorageStatus,
  normalizeCueLanguage,
  normalizePalette,
  savePlan,
  requestPersistentStorage,
  type AppSettings,
  type CueLanguage,
  type FeedbackStyle,
  type InkSnapshot,
  type InputMode,
  type PaletteId,
  type StorageStatus,
  type ThemeMode,
  type WordStat,
} from '../../db';
import {
  buildIcs,
  exportBackup,
  firstPractised,
  parseBackup,
  parsePlan,
  planSize,
  SOURCES,
  type BackupFile,
  type JsonObject,
  type LearningCard,
  type StudyPlan,
} from '../services';
import {
  clearOfflineMushafFonts,
  getOfflineMushafStatus,
  type OfflineMushafStatus,
} from '../utils/mushafFonts';
import { startMushafDownload, stopMushafDownload, useMushafDownload } from '../utils/mushafDownload';
import { downloadTextFile, formatBytes } from '../utils/format';
import type { InstallInfo } from '../utils/install';
import type { OfflineDataStatus } from '../utils/offlinePrefetch';
import { InstallAppActions } from './InstallApp';
import { ReciterSheet, repeatLabel } from './AyahPlayer';
import { getReciter, RECITERS } from '../../audio/reciters';
import { countOf, joinNames, planName } from '../utils/planText';
import { getRecognitionCacheStatus, removeRecognitionDownload } from '../utils/recognition';
import { isNativeAndroid, isNativeApp } from '../utils/platform';
import { cancelDailyReminder, enableDailyReminder, syncDailyReminder } from '../utils/reminders';
import { openFileWithPicker, saveFileWithPicker } from '../utils/systemBars';

interface SettingsViewProps {
  surahs: SurahMeta[];
  cards: LearningCard[];
  attempts: Attempt[];
  plan: StudyPlan | null;
  onOpenPlan: (mode: 'choose' | 'change') => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onDataRestored: () => Promise<void>;
  installInfo: InstallInfo;
  offlineData: OfflineDataStatus;
}

interface PendingImport {
  file: BackupFile;
  mode: 'merge' | 'replace';
  existingCards: number;
  existingAttempts: number;
  incomingWordStats: WordStat[];
  incomingInk: InkSnapshot[];
  incomingPlan: StudyPlan | null;
}

const RECOGNITION_MODEL_CREDIT = {
  id: 'ppocrv5-arabic',
  name: 'PP-OCRv5 Arabic handwriting model',
  version: 'mobile-rec ONNX',
  licence: 'Apache-2.0',
  url: 'https://huggingface.co/PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx',
  attribution: 'Reads handwriting on this device.',
};

const ONNX_RUNTIME_CREDIT = {
  id: 'onnxruntime-web',
  name: 'ONNX Runtime Web',
  version: '1.31.1',
  licence: 'MIT',
  url: 'https://www.npmjs.com/package/onnxruntime-web',
  attribution: 'Runs the handwriting model on this device.',
};

const QURAN_COM_CREDIT = {
  id: 'quran-com-frontend',
  name: 'Quran.com',
  version: 'frontend-next',
  licence: 'MIT',
  url: 'https://github.com/quran/quran.com-frontend-next',
  attribution: 'Design system, colors, Figtree/Surah name/Mushaf font setup adapted from quran.com-frontend-next.',
};

const RECITATION_CREDIT = {
  id: 'quran-foundation-audio',
  name: 'Recitations',
  version: 'streamed, not included in the app',
  licence: 'Quran Foundation developer terms',
  url: 'https://quran.foundation',
  attribution: `Quran Foundation (Quran.com). Reciters: ${joinNames(RECITERS.map((r) => (r.note ? `${r.name} (${r.note})` : r.name)))}.`,
};

export function SettingsView({
  surahs,
  cards,
  attempts,
  plan,
  onOpenPlan,
  settings,
  onUpdateSettings,
  onDataRestored,
  installInfo,
  offlineData,
}: SettingsViewProps) {
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [recognition, setRecognition] = useState<{ cached: boolean; bytes: number | null }>({
    cached: false,
    bytes: null,
  });
  const [recognitionBusy, setRecognitionBusy] = useState(false);
  const [recognitionNotice, setRecognitionNotice] = useState<string | null>(null);
  const [mushafStatus, setMushafStatus] = useState<OfflineMushafStatus>({ cached: 0, total: 604, supported: false });
  const mushafProgress = useMushafDownload();
  const mushafBusy = mushafProgress !== null;
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const [listenOpen, setListenOpen] = useState(false);
  const planLearned = useMemo(() => {
    if (!plan) return null;
    const size = planSize(plan.ranges, firstPractised(cards, attempts));
    return `${size.total - size.fresh} of ${countOf(size.total, 'ayah')} learned`;
  }, [plan, cards, attempts]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getRecognitionCacheStatus().then(setRecognition);
  }, []);

  useEffect(() => {
    if (mushafBusy) return;
    void getOfflineMushafStatus().then(setMushafStatus);
    void getStorageStatus().then(setStorage);
  }, [mushafBusy]);

  useEffect(() => {
    if (pendingImport) {
      confirmRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [pendingImport]);

  const handleRequestPersist = async () => {
    await requestPersistentStorage();
    setStorage(await getStorageStatus());
  };

  const handleRemoveRecognition = async () => {
    setRecognitionBusy(true);
    setRecognitionNotice(null);
    try {
      await removeRecognitionDownload();
      await onUpdateSettings({ handwritingAutoCheck: 'ask' });
      setRecognition(await getRecognitionCacheStatus());
      setRecognitionNotice('Handwriting model removed from this device.');
    } catch {
      setRecognitionNotice('Could not remove the handwriting model.');
    } finally {
      setRecognitionBusy(false);
    }
  };

  const handleDownloadMushaf = () => {
    if (mushafBusy) stopMushafDownload();
    else startMushafDownload();
  };

  const handleClearMushaf = async () => {
    await clearOfflineMushafFonts();
    setMushafStatus(await getOfflineMushafStatus());
    setStorage(await getStorageStatus());
  };

  const handleDownloadIcs = () => {
    const [hhRaw, mmRaw] = settings.reminderTime.split(':');
    const hour = Math.max(0, Math.min(23, Number(hhRaw) || 7));
    const minute = Math.max(0, Math.min(59, Number(mmRaw) || 0));
    const ics = buildIcs({ hour, minute, title: 'Quran Scribe revision' });
    downloadTextFile('quran-scribe-daily.ics', ics, 'text/calendar;charset=utf-8');
  };

  const handleToggleNotifications = async () => {
    if (isNativeAndroid()) {
      if (settings.notificationsEnabled) {
        await cancelDailyReminder();
        await onUpdateSettings({ notificationsEnabled: false });
        setNotifStatus('Daily reminder turned off.');
        return;
      }
      const res = await enableDailyReminder(settings.reminderTime, plan !== null && !plan.paused);
      if (res === 'enabled') {
        await onUpdateSettings({ notificationsEnabled: true });
        setNotifStatus(`Daily reminder scheduled for ${settings.reminderTime}.`);
      } else if (res === 'denied') {
        setNotifStatus('Notification permission was not granted. You can still use the calendar file.');
      } else {
        setNotifStatus('Could not schedule the daily reminder. You can still use the calendar file.');
      }
      return;
    }
    if (settings.notificationsEnabled) {
      await onUpdateSettings({ notificationsEnabled: false });
      setNotifStatus(null);
      return;
    }
    if (typeof Notification === 'undefined') {
      setNotifStatus('Browser notifications are not supported on this device. Use the calendar file instead.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      await onUpdateSettings({ notificationsEnabled: true });
      setNotifStatus('Open-tab reminders enabled.');
    } else {
      setNotifStatus('Permission was not granted. Use the calendar file instead.');
    }
  };

  const handleExport = async () => {
    setBackupMessage(null);
    setBackupError(null);
    try {
      const [currentSettings, cards, attempts, wordStats] = await Promise.all([
        getSettings(),
        db.cards.toArray(),
        db.attempts.toArray(),
        db.wordStats.toArray(),
      ]);
      const extras: JsonObject = {
        wordStats: wordStats as unknown as JsonObject[],
      };
      const savedPlan = await getPlan();
      if (savedPlan) extras.plan = savedPlan as unknown as JsonObject;
      if (settings.includeInkInBackup) {
        const inkSnapshots = await db.inkSnapshots.toArray();
        extras.inkSnapshots = inkSnapshots as unknown as JsonObject[];
      }
      const json = exportBackup({
        cards,
        attempts,
        settings: currentSettings as unknown as JsonObject,
        extras,
      });
      const date = new Date().toISOString().slice(0, 10);
      const filename = `quran-scribe-backup-${date}.json`;
      if (isNativeAndroid()) {
        const res = await saveFileWithPicker(filename, json, 'application/json');
        if (res === 'saved') setBackupMessage('Backup exported.');
        else if (res === 'cancelled') setBackupMessage('Export cancelled.');
        return;
      }
      downloadTextFile(filename, json, 'application/json;charset=utf-8');
      setBackupMessage('Backup exported.');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not export backup.');
    }
  };

  const parseAndStageBackup = async (text: string) => {
    setBackupMessage(null);
    setBackupError(null);
    setPendingImport(null);
    try {
      const parsed = parseBackup(text);
      const [existingCards, existingAttempts] = await Promise.all([
        db.cards.count(),
        db.attempts.count(),
      ]);
      const rawExtras = parsed.extras ?? {};
      const incomingWordStats = Array.isArray(rawExtras.wordStats)
        ? (rawExtras.wordStats as unknown as WordStat[])
        : [];
      const incomingInk = Array.isArray(rawExtras.inkSnapshots)
        ? (rawExtras.inkSnapshots as unknown as InkSnapshot[])
        : [];

      setPendingImport({
        file: parsed,
        mode: importMode,
        existingCards,
        existingAttempts,
        incomingWordStats,
        incomingInk,
        incomingPlan: parsePlan(rawExtras.plan),
      });
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Invalid backup file. Nothing was changed.');
    }
  };

  const handleImportClick = async () => {
    if (isNativeAndroid()) {
      setBackupMessage(null);
      setBackupError(null);
      try {
        const picked = await openFileWithPicker('application/json');
        if (picked.status === 'picked') {
          await parseAndStageBackup(picked.content);
        }
      } catch (err) {
        setBackupError(err instanceof Error ? err.message : 'Could not open backup file.');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await parseAndStageBackup(await file.text());
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    const { file, mode, incomingWordStats, incomingInk, incomingPlan } = pendingImport;
    const nextSettings =
      file.settings && Object.keys(file.settings).length > 0
        ? {
            ...DEFAULT_SETTINGS,
            ...(file.settings as Partial<AppSettings>),
            cueLang: normalizeCueLanguage((file.settings as { cueLang?: unknown }).cueLang),
            palette: normalizePalette((file.settings as { palette?: unknown }).palette),
            id: 'app' as const,
          }
        : null;

    await db.transaction(
      'rw',
      [db.settings, db.cards, db.attempts, db.wordStats, db.inkSnapshots, db.plans],
      async () => {
        if (mode === 'replace') {
          await Promise.all([
            db.cards.clear(),
            db.attempts.clear(),
            db.wordStats.clear(),
            db.inkSnapshots.clear(),
            db.plans.clear(),
          ]);
        }
        // Merging never replaces a plan the user is following here.
        if (incomingPlan && !(await db.plans.get('active'))) await savePlan(incomingPlan);
        if (nextSettings) await db.settings.put(nextSettings);
        if (file.cards.length > 0) await db.cards.bulkPut(file.cards);
        if (file.attempts.length > 0) await db.attempts.bulkPut(file.attempts);
        if (incomingWordStats.length > 0) await db.wordStats.bulkPut(incomingWordStats);
        if (incomingInk.length > 0) await db.inkSnapshots.bulkPut(incomingInk);
      }
    );

    setPendingImport(null);
    await onDataRestored();
    setBackupMessage(
      `Restored ${file.cards.length} cards, ${file.attempts.length} reviews, and ${incomingWordStats.length} word records (${mode}).`
    );
  };

  // Amiri Quran is not loaded anywhere in v2; only UthmanicHafs is used for Quran text.
  const visibleSources = SOURCES.filter((s) => s.id !== 'font-amiri-quran');
  const baseSources = visibleSources.some((s) => s.url.includes('quran.com-frontend-next'))
    ? visibleSources
    : [QURAN_COM_CREDIT, ...visibleSources];
  const allSources = [
    ...baseSources,
    RECITATION_CREDIT,
    RECOGNITION_MODEL_CREDIT,
    ONNX_RUNTIME_CREDIT,
  ];

  return (
    <div className="settings-stack">
      <h1 className="sr-only">Settings</h1>
      <section className="settings-group" aria-label="Practice and appearance">
        <h2 className="settings-group-title">Practice</h2>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Theme</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Theme">
            {([
              { id: 'system', label: 'System' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
            ] as Array<{ id: ThemeMode; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented-btn ${settings.theme === opt.id ? 'is-active' : ''}`}
                aria-pressed={settings.theme === opt.id}
                onClick={() => void onUpdateSettings({ theme: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Colour</span>
          </div>
          <div className="palette-group" role="radiogroup" aria-label="Colour">
            {([
              { id: 'ink', label: 'Ink', fillLight: '#161616', fillDark: '#ededed', bgLight: '#ffffff', bgDark: '#121212' },
              { id: 'lapis', label: 'Lapis', fillLight: '#2c42a3', fillDark: '#4a62cf', bgLight: '#eef1fc', bgDark: '#13182b' },
              { id: 'plum', label: 'Plum', fillLight: '#6f3167', fillDark: '#91498a', bgLight: '#f9f0f8', bgDark: '#1f1a20' },
            ] as Array<{ id: PaletteId; label: string; fillLight: string; fillDark: string; bgLight: string; bgDark: string }>).map((opt) => {
              const active = settings.palette === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`palette-btn ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  data-testid={`palette-btn-${opt.id}`}
                  onClick={() => void onUpdateSettings({ palette: opt.id })}
                >
                  <span
                    className="palette-swatch"
                    aria-hidden="true"
                    style={{ borderColor: opt.fillLight, backgroundColor: opt.bgLight }}
                  >
                    <span className="palette-swatch-fill" style={{ backgroundColor: opt.fillLight }} />
                  </span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Translation language</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Translation language">
            {([
              { id: 'en', label: 'English' },
              { id: 'bn', label: 'Bangla' },
            ] as Array<{ id: CueLanguage; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented-btn ${settings.cueLang === opt.id ? 'is-active' : ''}`}
                aria-pressed={settings.cueLang === opt.id}
                onClick={() => void onUpdateSettings({ cueLang: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Level</span>
            <span className="setting-desc">Letters only, or letters and vowel marks</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Compose level">
            {([
              { id: 'letters', label: 'Letters' },
              { id: 'full', label: 'Letters + marks' },
            ] as Array<{ id: ComposeLevel; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented-btn ${settings.composeLevel === opt.id ? 'is-active' : ''}`}
                aria-pressed={settings.composeLevel === opt.id}
                onClick={() => void onUpdateSettings({ composeLevel: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Feedback style</span>
            <span className="setting-desc">Guided marks each finished word immediately</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Feedback style">
            {([
              { id: 'memory', label: 'From memory' },
              { id: 'guided', label: 'Guided' },
            ] as Array<{ id: FeedbackStyle; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented-btn ${settings.feedbackStyle === opt.id ? 'is-active' : ''}`}
                aria-pressed={settings.feedbackStyle === opt.id}
                onClick={() => void onUpdateSettings({ feedbackStyle: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row" aria-label="Automatic handwriting check">
          <div className="setting-info">
            <span className="setting-name">Automatic handwriting check</span>
            <span className="setting-desc">
              {isNativeAndroid()
                ? settings.handwritingAutoCheck === 'off'
                  ? 'Built into this app - nothing to download. Turned off; handwriting is marked by you.'
                  : 'Built into this app - nothing to download. Works offline. Checks words it is sure about and asks you about the rest. Paper photos are marked by you.'
                : recognition.cached
                  ? `On-device model saved${recognition.bytes ? ` (${formatBytes(recognition.bytes)})` : ''}. ${
                      settings.handwritingAutoCheck === 'on'
                        ? 'Checks words it is sure about and asks you about the rest. Paper photos are marked by you.'
                        : 'Turned off - handwriting is marked by you.'
                    }`
                  : 'Optional one-time 23 MB download (8 MB model + 15 MB runtime), then works offline. Checks words it is sure about and asks you about the rest. Paper photos are marked by you.'}
            </span>
            {recognitionNotice && (
              <span className="setting-desc" role="status" data-testid="recognition-status">
                {recognitionNotice}
              </span>
            )}
          </div>
          <div className="row-wrap">
            {settings.handwritingAutoCheck === 'on' || (isNativeAndroid() && settings.handwritingAutoCheck === 'ask') ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void onUpdateSettings({ handwritingAutoCheck: 'off' })}
              >
                Turn off
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void onUpdateSettings({ handwritingAutoCheck: 'on' })}
              >
                Turn on
              </button>
            )}
            {recognition.cached && !isNativeAndroid() && (
              <button
                type="button"
                className="btn btn-sm btn-quiet"
                onClick={() => void handleRemoveRecognition()}
                disabled={recognitionBusy}
                data-testid="remove-handwriting-model"
                aria-label="Remove downloaded handwriting model"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Introduction</span>
            <span className="setting-desc">Walk through the three-step guide again. Your progress stays.</span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            data-testid="replay-onboarding-btn"
            onClick={() => void onUpdateSettings({ hasCompletedOnboardingV2: false })}
          >
            Show the introduction again
          </button>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Vibrate on key press</span>
            <span className="setting-desc">Light tap vibration where supported</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Vibrate on key press">
            {([
              { id: true, label: 'On' },
              { id: false, label: 'Off' },
            ] as const).map((opt) => (
              <button
                key={String(opt.id)}
                type="button"
                className={`segmented-btn ${settings.haptics === opt.id ? 'is-active' : ''}`}
                aria-pressed={settings.haptics === opt.id}
                onClick={() => void onUpdateSettings({ haptics: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Handwriting input</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Writing input">
            {([
              { id: 'finger-too', label: 'Finger + stylus' },
              { id: 'stylus-only', label: 'Stylus only' },
            ] as Array<{ id: InputMode; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented-btn ${settings.inputMode === opt.id ? 'is-active' : ''}`}
                aria-pressed={settings.inputMode === opt.id}
                onClick={() => void onUpdateSettings({ inputMode: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Line height</span>
            <span className="setting-desc tabular">{settings.lineHeight} px</span>
          </div>
          <input
            type="range"
            min={64}
            max={120}
            step={4}
            value={settings.lineHeight}
            onChange={(e) => void onUpdateSettings({ lineHeight: Number(e.target.value) })}
            style={{ width: 160 }}
            aria-label="Ruled line height"
          />
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Longest gap</span>
            <span className="setting-desc">Days between revisions</span>
          </div>
          <input
            type="number"
            className="input tabular"
            min={7}
            max={365}
            value={settings.maxIntervalDays}
            onChange={(e) =>
              void onUpdateSettings({
                maxIntervalDays: Math.max(7, Math.min(365, Number(e.target.value) || 30)),
              })
            }
            style={{ width: 92 }}
            aria-label="Longest gap in days"
          />
        </div>
      </section>

      <section className="settings-group" aria-label="Daily plan" data-testid="settings-plan">
        <h2 className="settings-group-title">Daily plan</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">{plan ? planName(plan, surahs) : 'No plan'}</span>
            <span className="setting-desc tabular">
              {plan
                ? `${plan.paused ? 'Paused · ' : ''}${countOf(plan.perDay, 'new ayah')} a day · ${planLearned}`
                : 'Learn a few new ayahs each day, with revision first.'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenPlan(plan ? 'change' : 'choose')}
            data-testid="settings-plan-btn"
          >
            {plan ? 'Change' : 'Set up'}
          </button>
        </div>
      </section>

      <section className="settings-group" aria-label="Listening">
        <h2 className="settings-group-title">Listening</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">{getReciter(settings.reciter).name}</span>
            <span className="setting-desc">
              {settings.audioRepeat === 1 ? 'Plays once' : settings.audioRepeat === 0 ? 'Repeats until stopped' : `Plays ${repeatLabel(settings.audioRepeat)}`}
              {settings.audioSpeed === 1 ? '' : ', slower'}. Needs internet: pressing Play fetches the recitation from
              Quran.com&rsquo;s audio servers.
            </span>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setListenOpen(true)} data-testid="settings-reciter-btn">
            Change
          </button>
        </div>
        <ReciterSheet
          open={listenOpen}
          settings={settings}
          onChange={(patch) => void onUpdateSettings(patch)}
          onClose={() => setListenOpen(false)}
        />
      </section>

      {!installInfo.installed && !isNativeApp() && (
        <section className="settings-group" aria-label="Install app">
          <h2 className="settings-group-title">Install app</h2>
          <div className="setting-row">
            <div className="setting-info">
              <span className="setting-name">Install Quran Scribe</span>
              <span className="setting-desc">
                Add it to your home screen and open it without a network after the first load.
              </span>
            </div>
            <InstallAppActions info={installInfo} />
          </div>
        </section>
      )}

      <section className="settings-group" aria-label="Offline use">
        <h2 className="settings-group-title">Offline use</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Quran data for offline use</span>
            <span className="setting-desc tabular" data-testid="offline-data-status">
              {isNativeApp()
                ? 'All Quran data and 604 mushaf pages are included in this app. Only listening needs internet.'
                : offlineData.state === 'ready'
                  ? 'Ready for offline use'
                  : offlineData.state === 'partial'
                    ? `Partly saved (${offlineData.done} / ${offlineData.total} files) - will retry when online`
                    : offlineData.total > 0
                      ? `Saving for offline use… ${offlineData.done} / ${offlineData.total} files`
                      : 'Preparing to save Quran data in the background'}
            </span>
          </div>
          {offlineData.state === 'ready' && (
            <span className="offline-pill" aria-label="Offline ready">Saved</span>
          )}
        </div>
      </section>

      {!isNativeApp() && (
      <section className="settings-group" aria-label="Offline mushaf">
        <h2 className="settings-group-title">Mushaf offline</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Keep the whole mushaf offline</span>
            <span className="setting-desc tabular">
              {mushafBusy && mushafProgress
                ? `Downloading ${mushafProgress.done} / ${mushafProgress.total} pages`
                : `${mushafStatus.cached} / ${mushafStatus.total} page fonts cached (~46 MB total)`}
            </span>
          </div>
          <div className="row">
            {mushafStatus.cached > 0 && !mushafBusy && (
              <button
                type="button"
                className="btn btn-sm btn-quiet"
                onClick={handleClearMushaf}
                aria-label="Remove cached mushaf fonts"
              >
                <Trash2 size={15} strokeWidth={1.6} aria-hidden="true" />
                <span>Remove</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleDownloadMushaf}
              disabled={!mushafStatus.supported}
            >
              <Download size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>{mushafBusy ? 'Stop' : mushafStatus.cached >= mushafStatus.total ? 'Saved' : 'Download'}</span>
            </button>
          </div>
        </div>
        {mushafBusy && mushafProgress && (
          <div className="progress-track" style={{ marginTop: 8 }}>
            <div
              className="progress-fill"
              style={{ width: `${Math.round((mushafProgress.done / mushafProgress.total) * 100)}%` }}
            />
          </div>
        )}
      </section>
      )}

      <section className="settings-group" aria-label="Daily reminders">
        <h2 className="settings-group-title">Reminders</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Daily time</span>
          </div>
          <input
            type="time"
            className="input tabular"
            value={settings.reminderTime}
            onChange={(e) => {
              const nextTime = e.target.value || '07:00';
              void onUpdateSettings({ reminderTime: nextTime });
              if (isNativeAndroid() && settings.notificationsEnabled) {
                void syncDailyReminder(true, nextTime, plan !== null && !plan.paused);
                setNotifStatus(`Daily reminder scheduled for ${nextTime}.`);
              }
            }}
            style={{ width: 132 }}
            aria-label="Daily reminder time"
          />
        </div>
        <div className="row-wrap" style={{ paddingTop: 12 }}>
          <button type="button" className="btn btn-sm" onClick={handleDownloadIcs}>
            <Calendar size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>Calendar file (.ics)</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={handleToggleNotifications} data-testid="toggle-reminder-btn">
            <span>
              {isNativeAndroid()
                ? settings.notificationsEnabled
                  ? 'Turn off daily reminder'
                  : 'Turn on daily reminder'
                : settings.notificationsEnabled
                  ? 'Disable alert'
                  : 'Open-tab alert'}
            </span>
          </button>
        </div>
        {notifStatus && <div className="notice" role="status" style={{ marginTop: 8 }}>{notifStatus}</div>}
      </section>

      <section className="settings-group" aria-label="Storage and backup">
        <h2 className="settings-group-title">Data & backup</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Device storage</span>
            <span className="setting-desc">Your progress and drafts are saved only on this device.</span>
            <span className="setting-desc tabular">
              {storage
                ? `${storage.persisted ? 'Persistent' : 'Standard'} · ${formatBytes(storage.usageBytes)}`
                : 'Checking...'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleRequestPersist}
            disabled={!storage?.supported || storage.persisted}
          >
            <HardDrive size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>{storage?.persisted ? 'Protected' : 'Protect'}</span>
          </button>
        </div>

        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Include handwriting in backup</span>
          </div>
          <label className="qs-checkbox-hit">
            <input
              type="checkbox"
              className="qs-checkbox"
              checked={settings.includeInkInBackup}
              onChange={(e) => void onUpdateSettings({ includeInkInBackup: e.target.checked })}
              aria-label="Include handwriting in backup"
            />
          </label>
        </div>

        <div className="backup-actions" style={{ paddingTop: 12 }}>
          <button type="button" className="btn btn-sm btn-primary" onClick={handleExport} data-testid="export-backup-btn">
            <Download size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>Export backup</span>
          </button>

          <div className="backup-import-group">
            <select
              className="select"
              style={{ width: 'auto' }}
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
              aria-label="Import mode"
            >
              <option value="merge">Merge</option>
              <option value="replace">Replace</option>
            </select>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleImportClick()}
              data-testid="import-backup-btn"
            >
              <Upload size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>Import backup</span>
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            hidden
            data-testid="import-backup-input"
          />
        </div>

        {pendingImport && (
          <div
            ref={confirmRef}
            className="notice notice-warn stack-sm"
            role="alertdialog"
            aria-label="Confirm backup import"
            data-testid="backup-confirm-dialog"
            style={{ marginTop: 12 }}
          >
            <div style={{ fontWeight: 500 }}>
              {pendingImport.mode === 'replace'
                ? 'Replace all local data with this backup?'
                : 'Merge this backup with your local data?'}
            </div>
            <div style={{ fontSize: '0.8125rem' }}>
              {pendingImport.mode === 'replace' && (
                <span>
                  Current: {pendingImport.existingCards} cards, {pendingImport.existingAttempts} reviews.{' '}
                </span>
              )}
              Backup: {pendingImport.file.cards.length} cards, {pendingImport.file.attempts.length} reviews,{' '}
              {pendingImport.incomingWordStats.length} word records, {pendingImport.incomingInk.length} ink snapshots.
            </div>
            <div className="row">
              <button type="button" className="btn btn-sm btn-primary" onClick={handleConfirmImport} data-testid="confirm-import-btn">
                {pendingImport.mode === 'replace' ? 'Replace and restore' : 'Merge and restore'}
              </button>
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => setPendingImport(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {backupError && (
          <div className="notice notice-error" role="alert" data-testid="backup-error" style={{ marginTop: 8 }}>
            {backupError}
          </div>
        )}
        {backupMessage && (
          <div className="notice" role="status" data-testid="backup-status" style={{ marginTop: 8 }}>
            {backupMessage}
          </div>
        )}
      </section>

      <section className="settings-group" aria-label="About">
        <h2 className="settings-group-title">About</h2>
        {[
          {
            name: 'How Quran Scribe works',
            desc: 'An illustrated introduction.',
            // Capacitor's local server only finds these pages by their full file name.
            href: `${import.meta.env.BASE_URL}welcome/${isNativeApp() ? 'index.html' : ''}`,
            action: 'Open',
          },
          {
            name: 'Privacy',
            desc: 'Your writing and progress stay on this device.',
            href: `${import.meta.env.BASE_URL}privacy/${isNativeApp() ? 'index.html' : ''}`,
            action: 'Read',
          },
          {
            name: 'Report a problem',
            desc: `Opens GitHub. Version ${__APP_VERSION__}.`,
            href: `https://github.com/amir-al-razin/quran-scribed/issues/new?body=${encodeURIComponent(
              `What happened:\n\nWhat I expected:\n\nVersion ${__APP_VERSION__}${isNativeApp() ? ' (Android app)' : ' (web)'}`
            )}`,
            action: 'Report',
            external: true,
          },
        ].map((row) => (
          <div key={row.name} className="setting-row">
            <div className="setting-info">
              <span className="setting-name">{row.name}</span>
              <span className="setting-desc">{row.desc}</span>
            </div>
            <a
              href={row.href}
              {...(row.external ? { target: '_blank', rel: 'noreferrer' } : {})}
              className="btn btn-sm"
              aria-label={`${row.action}: ${row.name}`}
              style={{ flexShrink: 0, textDecoration: 'none' }}
            >
              {row.action}
            </a>
          </div>
        ))}
      </section>

      <section className="settings-group" aria-label="Credits and sources">
        <h2 className="settings-group-title">Credits</h2>
        <p className="secondary" style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.55 }}>
          Mushaf fonts, layout and design from Quran.com and the King Fahd Complex.
          Quran text from Tanzil. Translations
          from QuranEnc. Recitations from Quran Foundation (Quran.com), by {joinNames(RECITERS.map((r) => r.name))}.
        </p>
        <details className="credits-details">
          <summary>All sources and licences</summary>
          <ul className="list-clean">
            {allSources.map((src) => (
              <li key={src.id} className="list-row">
                <div className="stack-xs">
                  <div style={{ fontSize: '0.875rem', fontWeight: 500 }}>{src.name}</div>
                  <div className="muted" style={{ fontSize: '0.75rem' }}>{src.attribution}</div>
                  <div className="muted" style={{ fontSize: '0.75rem' }}>
                    {src.licence} · {/^\d/.test(src.version) ? `v${src.version}` : src.version}
                  </div>
                </div>
                <a
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Source: ${src.name}`}
                  style={{ fontSize: '0.8125rem', flexShrink: 0 }}
                >
                  Source
                </a>
              </li>
            ))}
          </ul>
        </details>
      </section>
    </div>
  );
}
