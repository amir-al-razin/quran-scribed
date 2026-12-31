import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import type { ComposeLevel } from '../../types';
import {
  db,
  DEFAULT_SETTINGS,
  getPlan,
  getSettings,
  getStorageStatus,
  normalizeCueLanguage,
  normalizePalette,
  requestPersistentStorage,
  savePlan,
  scheduleOnlyWritten,
  withoutOldSettings,
  type AppSettings,
  type FeedbackStyle,
  type InkSnapshot,
  type InputMode,
  type StorageStatus,
  type WordStat,
} from '../../db';
import {
  exportBackup,
  mergePracticeTimes,
  parseBackup,
  parsePracticeTimes,
  parsePlan,
  SOURCES,
  type BackupFile,
  type PracticeTime,
  type JsonObject,
  type StudyPlan,
} from '../services';
import { clearOfflineMushafFonts, getOfflineMushafStatus, type OfflineMushafStatus } from '../utils/mushafFonts';
import { startMushafDownload, stopMushafDownload, useMushafDownload } from '../utils/mushafDownload';
import { downloadTextFile, onlyDigits } from '../utils/format';
import type { InstallInfo } from '../utils/install';
import { prefetchQuranData, type OfflineDataStatus } from '../utils/offlinePrefetch';
import { RECITERS } from '../../audio/reciters';
import { countOf, joinNames } from '../utils/planText';
import { getRecognitionCacheStatus, removeRecognitionDownload } from '../utils/recognition';
import { isNativeAndroid, isNativeApp } from '../utils/platform';
import { openFileWithPicker, saveFileWithPicker } from '../utils/systemBars';
import { Choice, ON_OFF } from './Choice';
import { ConfirmSheet } from './ConfirmSheet';
import { InstallAppActions } from './InstallApp';
import { ScreenHeader } from './ScreenHeader';

interface MoreViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onDataRestored: () => Promise<void>;
  installInfo: InstallInfo;
  offlineData: OfflineDataStatus;
  onBack: () => void;
}

interface PendingImport {
  file: BackupFile;
  /** Nothing is saved on this device yet, so there is nothing to choose between. */
  nothingHere: boolean;
  incomingWordStats: WordStat[];
  incomingInk: InkSnapshot[];
  incomingPlan: StudyPlan | null;
  incomingTimes: PracticeTime[];
}

/** Pages opened in the mushaf are kept as well. Only a real download is worth offering to remove. */
const A_FEW_PAGES = 60;

function backupContents(file: BackupFile): string {
  return `${countOf(file.cards.length, 'portion')} and ${countOf(file.attempts.length, 'practice')}`;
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

const WORD_MEANING_CREDIT = {
  id: 'quran-foundation-words',
  name: 'Word meanings',
  version: 'fetched when needed, not included in the app',
  licence: 'Quran Foundation developer terms',
  url: 'https://quran.com',
  attribution: 'Quran.com (Quran Foundation), in English and Bangla. Shown as received, and kept for less than a week.',
};

/** The number is saved when it is finished, so typing 90 does not turn the 9 into something else. */
function LongestWait({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const [text, setText] = useState(String(value));
  const save = () => {
    const days = Math.max(7, Math.min(365, Number(text) || 30));
    setText(String(days));
    if (days !== value) onChange(days);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      className="input tabular"
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const digits = onlyDigits(e.target.value).slice(0, 3);
        setText(digits);
        // A usable number counts at once, in case the app is closed right here.
        if (Number(digits) >= 7 && Number(digits) <= 365) onChange(Number(digits));
      }}
      onBlur={save}
      style={{ width: 72, textAlign: 'center' }}
      aria-label="Longest wait in days"
    />
  );
}

/** Everything that is set once or looked up rarely. */
export function MoreView({
  settings,
  onUpdateSettings,
  onDataRestored,
  installInfo,
  offlineData,
  onBack,
}: MoreViewProps) {
  const native = isNativeAndroid();
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [protectNote, setProtectNote] = useState<string | null>(null);
  const [recognition, setRecognition] = useState<{ cached: boolean; bytes: number | null }>({
    cached: false,
    bytes: null,
  });
  const [recognitionBusy, setRecognitionBusy] = useState(false);
  const [recognitionNotice, setRecognitionNotice] = useState<string | null>(null);
  const [mushafStatus, setMushafStatus] = useState<OfflineMushafStatus | null>(null);
  const mushafProgress = useMushafDownload();
  const mushafBusy = mushafProgress !== null;
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [replaceAsk, setReplaceAsk] = useState(false);
  const [notifyNote, setNotifyNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getRecognitionCacheStatus().then(setRecognition);
    void getStorageStatus().then(setStorage);
  }, []);

  useEffect(() => {
    void getOfflineMushafStatus().then(setMushafStatus);
  }, [mushafBusy]);

  useEffect(() => {
    if (pendingImport) confirmRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [pendingImport]);

  const handleProtect = async () => {
    await requestPersistentStorage();
    const next = await getStorageStatus();
    setStorage(next);
    setProtectNote(
      next.persisted ? 'Your progress is protected.' : 'This browser does not allow it yet. Save a backup now and then instead.'
    );
  };

  const handleRemoveRecognition = async () => {
    setRecognitionBusy(true);
    setRecognitionNotice(null);
    try {
      await removeRecognitionDownload();
      await onUpdateSettings({ handwritingAutoCheck: 'ask' });
      setRecognition(await getRecognitionCacheStatus());
      setRecognitionNotice('The download was removed.');
    } catch {
      setRecognitionNotice('The download could not be removed.');
    } finally {
      setRecognitionBusy(false);
    }
  };

  const handleSaveOffline = () => {
    void prefetchQuranData().catch(() => {});
    startMushafDownload();
  };

  const handleRemoveOffline = async () => {
    await clearOfflineMushafFonts();
    setMushafStatus(await getOfflineMushafStatus());
  };

  const handleNotifyWhileOpen = async (on: boolean) => {
    setNotifyNote(null);
    if (on) {
      const allowed = typeof Notification !== 'undefined' && (await Notification.requestPermission()) === 'granted';
      if (!allowed) {
        setNotifyNote('This browser does not allow notifications. Your calendar can remind you, see Settings.');
        return;
      }
    }
    await onUpdateSettings({ notificationsEnabled: on });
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
      const practiceTimes = await db.practiceTimes.toArray();
      if (practiceTimes.length > 0) extras.practiceTimes = practiceTimes as unknown as JsonObject[];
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
        if (res === 'saved') setBackupMessage('Backup saved. Keep the file somewhere safe.');
        else if (res === 'cancelled') setBackupMessage('No backup was saved.');
        return;
      }
      downloadTextFile(filename, json, 'application/json;charset=utf-8');
      setBackupMessage('Backup saved. Keep the file somewhere safe.');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'The backup could not be saved.');
    }
  };

  const parseAndStageBackup = async (text: string) => {
    setBackupMessage(null);
    setBackupError(null);
    setPendingImport(null);
    try {
      const parsed = parseBackup(text);
      const [cardsHere, attemptsHere, plansHere] = await Promise.all([
        db.cards.count(),
        db.attempts.count(),
        db.plans.count(),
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
        nothingHere: cardsHere + attemptsHere + plansHere === 0,
        incomingWordStats,
        incomingInk,
        incomingPlan: parsePlan(rawExtras.plan),
        incomingTimes: parsePracticeTimes(rawExtras.practiceTimes),
      });
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'This is not a backup of Quran Scribe. Nothing was changed.');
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
        setBackupError(err instanceof Error ? err.message : 'The backup could not be opened.');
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

  const handleConfirmImport = async (mode: 'merge' | 'replace') => {
    if (!pendingImport) return;
    const { file, incomingWordStats, incomingInk, incomingPlan, incomingTimes } = pendingImport;
    const nextSettings =
      file.settings && Object.keys(file.settings).length > 0
        ? {
            ...DEFAULT_SETTINGS,
            ...withoutOldSettings(file.settings as Partial<AppSettings>),
            cueLang: normalizeCueLanguage((file.settings as { cueLang?: unknown }).cueLang),
            palette: normalizePalette((file.settings as { palette?: unknown }).palette),
            // A backup from before these notes existed does not bring them back.
            hasSeenSmallAlifTip: settings.hasSeenSmallAlifTip || file.settings.hasSeenSmallAlifTip === true,
            hasSeenWordMeaningTip: settings.hasSeenWordMeaningTip || file.settings.hasSeenWordMeaningTip === true,
            hasSeenBlankTip: settings.hasSeenBlankTip || file.settings.hasSeenBlankTip === true,
            hasSeenMarkTip: settings.hasSeenMarkTip || file.settings.hasSeenMarkTip === true,
            id: 'app' as const,
          }
        : null;

    await db.transaction(
      'rw',
      [db.settings, db.cards, db.attempts, db.wordStats, db.inkSnapshots, db.plans, db.practiceTimes],
      async () => {
        if (mode === 'replace') {
          await Promise.all([
            db.cards.clear(),
            db.attempts.clear(),
            db.wordStats.clear(),
            db.inkSnapshots.clear(),
            db.plans.clear(),
            db.practiceTimes.clear(),
          ]);
        }
        // Merging never replaces a plan the user is following here.
        if (incomingPlan && !(await db.plans.get('active'))) await savePlan(incomingPlan);
        if (nextSettings) await db.settings.put(nextSettings);
        if (file.cards.length > 0) await db.cards.bulkPut(file.cards);
        if (file.attempts.length > 0) await db.attempts.bulkPut(file.attempts);
        if (incomingWordStats.length > 0) await db.wordStats.bulkPut(incomingWordStats);
        if (incomingInk.length > 0) await db.inkSnapshots.bulkPut(incomingInk);
        await db.practiceTimes.bulkPut(mergePracticeTimes(await db.practiceTimes.toArray(), incomingTimes));
        // A backup of an older version may also schedule ayahs that were never written.
        await scheduleOnlyWritten(db.cards, db.attempts);
      }
    );

    setPendingImport(null);
    await onDataRestored();
    setBackupMessage(`Restored ${backupContents(file)}.`);
  };

  // Amiri Quran is not loaded anywhere in v2; only UthmanicHafs is used for Quran text.
  const visibleSources = SOURCES.filter((s) => s.id !== 'font-amiri-quran');
  const baseSources = visibleSources.some((s) => s.url.includes('quran.com-frontend-next'))
    ? visibleSources
    : [QURAN_COM_CREDIT, ...visibleSources];
  const allSources = [
    ...baseSources,
    WORD_MEANING_CREDIT,
    RECITATION_CREDIT,
    RECOGNITION_MODEL_CREDIT,
    ONNX_RUNTIME_CREDIT,
  ];

  const everyPage = mushafStatus !== null && mushafStatus.cached >= mushafStatus.total;
  const allOffline = isNativeApp() || (everyPage && offlineData.state === 'ready');
  const offlineText = isNativeApp()
    ? 'The whole app works. Only listening and word meanings need internet.'
    : mushafProgress
      ? `Saving, ${Math.round((mushafProgress.done / mushafProgress.total) * 100)}%. You can go on using the app.`
      : mushafStatus && !mushafStatus.supported
        ? 'This browser cannot save the app for use without internet.'
        : allOffline
          ? 'Everything is saved. Only listening and word meanings need internet.'
          : offlineData.state === 'ready'
            ? 'Practice already does. Save the mushaf too, about 46 MB.'
            : 'Save practice and the whole mushaf on this device, about 46 MB.';

  const autoCheckOn = settings.handwritingAutoCheck === 'on' || (native && settings.handwritingAutoCheck === 'ask');

  return (
    <div className="settings-stack">
      <ScreenHeader title="More" backLabel="Back to Settings" onBack={onBack} />

      <section className="settings-group" aria-label="Backup">
        <h2 className="settings-group-title">Backup</h2>
        <p className="setting-desc settings-intro">
          Your progress is only on this device. Save a copy, so you can get it back or move it to another device.
        </p>
        <div className="backup-actions">
          <button type="button" className="btn btn-primary" onClick={handleExport} data-testid="export-backup-btn">
            <Download size={16} strokeWidth={1.6} aria-hidden="true" />
            <span>Save a backup</span>
          </button>
          <button type="button" className="btn" onClick={() => void handleImportClick()} data-testid="import-backup-btn">
            <Upload size={16} strokeWidth={1.6} aria-hidden="true" />
            <span>Restore</span>
          </button>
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
            className="notice stack-sm backup-choice"
            role="group"
            aria-label="Restore this backup"
            data-testid="backup-confirm-dialog"
          >
            <strong>This backup has {backupContents(pendingImport.file)}.</strong>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleConfirmImport('merge')}
              data-testid="restore-add"
            >
              {pendingImport.nothingHere ? 'Restore' : 'Add to what is here'}
            </button>
            {!pendingImport.nothingHere && (
              <button type="button" className="btn" onClick={() => setReplaceAsk(true)} data-testid="restore-replace">
                Replace what is here
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => setPendingImport(null)}>
              Cancel
            </button>
          </div>
        )}
        {backupError && (
          <div className="notice notice-error" role="alert" data-testid="backup-error">
            {backupError}
          </div>
        )}
        {backupMessage && (
          <div className="notice" role="status" data-testid="backup-status">
            {backupMessage}
          </div>
        )}

        <label className="setting-row is-compact">
          <span className="setting-info">
            <span className="setting-name">Include my handwriting</span>
            <span className="setting-desc">Makes the backup larger</span>
          </span>
          <span className="qs-checkbox-hit">
            <input
              type="checkbox"
              className="qs-checkbox"
              checked={settings.includeInkInBackup}
              onChange={(e) => void onUpdateSettings({ includeInkInBackup: e.target.checked })}
              aria-label="Include my handwriting in the backup"
            />
          </span>
        </label>

        {!isNativeApp() && storage?.supported && (!storage.persisted || protectNote) && (
          <div className="setting-row is-compact">
            <div className="setting-info">
              <span className="setting-name">Protect my progress</span>
              <span className="setting-desc" role={protectNote ? 'status' : undefined}>
                {protectNote ?? 'Ask this browser not to delete it when space runs low'}
              </span>
            </div>
            {!storage.persisted && (
              <button type="button" className="btn btn-sm" onClick={() => void handleProtect()} data-testid="protect-btn">
                Protect
              </button>
            )}
          </div>
        )}
      </section>

      <section className="settings-group" aria-label="On this device">
        <h2 className="settings-group-title">On this device</h2>
        <div className="setting-row is-compact" data-testid="offline-row">
          <div className="setting-info">
            <span className="setting-name">Works without internet</span>
            <span className="setting-desc tabular" data-testid="offline-data-status">
              {offlineText}
            </span>
            {!isNativeApp() && !mushafBusy && !allOffline && (mushafStatus?.cached ?? 0) > A_FEW_PAGES && (
              <span className="setting-desc">
                <button type="button" className="text-btn" onClick={() => void handleRemoveOffline()}>
                  Remove the saved pages
                </button>
              </span>
            )}
          </div>
          {!isNativeApp() && mushafStatus?.supported && (
            <button
              type="button"
              className={`btn btn-sm ${allOffline && !mushafBusy ? 'btn-quiet' : ''}`}
              onClick={
                mushafBusy ? stopMushafDownload : allOffline ? () => void handleRemoveOffline() : handleSaveOffline
              }
              data-testid="offline-btn"
            >
              {mushafBusy ? 'Stop' : allOffline ? 'Remove' : 'Save'}
            </button>
          )}
          {mushafProgress && (
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.round((mushafProgress.done / mushafProgress.total) * 100)}%` }}
              />
            </div>
          )}
        </div>

        {!installInfo.installed && !isNativeApp() && (
          <div className="setting-row" data-testid="install-row">
            <div className="setting-info">
              <span className="setting-name">Install the app</span>
              {installInfo.canPrompt && (
                <span className="setting-desc">Open it from your home screen, like any other app</span>
              )}
            </div>
            <InstallAppActions info={installInfo} />
          </div>
        )}

        {!native && (
          <div className="setting-row is-compact">
            <div className="setting-info">
              <span className="setting-name">Notify me while the app is open</span>
              <span className="setting-desc" role={notifyNote ? 'status' : undefined}>
                {notifyNote ?? 'At the time of your daily reminder'}
              </span>
            </div>
            <Choice
              label="Notify me while the app is open"
              value={settings.notificationsEnabled}
              options={ON_OFF}
              onChange={(on) => void handleNotifyWhileOpen(on)}
            />
          </div>
        )}
      </section>

      <section className="settings-group" aria-label="Writing">
        <h2 className="settings-group-title">Writing with letters</h2>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">What you write</span>
          </div>
          <Choice<ComposeLevel>
            label="What you write"
            value={settings.composeLevel}
            options={[
              { id: 'letters', label: 'Letters only' },
              { id: 'full', label: 'Letters and marks' },
            ]}
            onChange={(composeLevel) => void onUpdateSettings({ composeLevel })}
          />
        </div>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Feedback style</span>
            <span className="setting-desc">Guided checks each word as soon as you finish it</span>
          </div>
          <Choice<FeedbackStyle>
            label="Feedback style"
            value={settings.feedbackStyle}
            options={[
              { id: 'memory', label: 'From memory' },
              { id: 'guided', label: 'Guided' },
            ]}
            onChange={(feedbackStyle) => void onUpdateSettings({ feedbackStyle })}
          />
        </div>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Vibrate on key press</span>
          </div>
          <Choice
            label="Vibrate on key press"
            value={settings.haptics}
            options={ON_OFF}
            onChange={(haptics) => void onUpdateSettings({ haptics })}
          />
        </div>
      </section>

      <section className="settings-group" aria-label="Handwriting">
        <h2 className="settings-group-title">Handwriting</h2>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Automatic check</span>
            <span className="setting-desc" data-testid="auto-check-desc">
              Marks the words it is sure about and asks you about the rest.
              {native || recognition.cached ? '' : ' Needs one download of about 23 MB, offered when you press Check.'}
            </span>
            {recognition.cached && !native && (
              <span className="setting-desc">
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void handleRemoveRecognition()}
                  disabled={recognitionBusy}
                  data-testid="remove-handwriting-model"
                >
                  Remove the download
                </button>
              </span>
            )}
            {recognitionNotice && (
              <span className="setting-desc" role="status" data-testid="recognition-status">
                {recognitionNotice}
              </span>
            )}
          </div>
          <Choice
            label="Automatic check"
            value={autoCheckOn}
            options={ON_OFF}
            onChange={(on) => void onUpdateSettings({ handwritingAutoCheck: on ? 'on' : 'off' })}
          />
        </div>
        <div className="setting-row">
          <div className="setting-info">
            <span className="setting-name">Write with</span>
          </div>
          <Choice<InputMode>
            label="Write with"
            value={settings.inputMode}
            options={[
              { id: 'finger-too', label: 'Finger or stylus' },
              { id: 'stylus-only', label: 'Stylus only' },
            ]}
            onChange={(inputMode) => void onUpdateSettings({ inputMode })}
          />
        </div>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Space between lines</span>
          </div>
          <input
            type="range"
            min={64}
            max={120}
            step={4}
            value={settings.lineHeight}
            onChange={(e) => void onUpdateSettings({ lineHeight: Number(e.target.value) })}
            style={{ width: 140 }}
            aria-label="Space between lines"
          />
        </div>
      </section>

      <section className="settings-group" aria-label="Revision">
        <h2 className="settings-group-title">Revision</h2>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Longest wait, in days</span>
            <span className="setting-desc">Nothing you know stays away longer than this</span>
          </div>
          <LongestWait value={settings.maxIntervalDays} onChange={(maxIntervalDays) => void onUpdateSettings({ maxIntervalDays })} />
        </div>
      </section>

      <section className="settings-group" aria-label="Help and about">
        <h2 className="settings-group-title">Help and about</h2>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Introduction</span>
            <span className="setting-desc">The three first steps once more. Your progress stays.</span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            data-testid="replay-onboarding-btn"
            aria-label="Show the introduction again"
            onClick={() => void onUpdateSettings({ hasCompletedOnboardingV2: false })}
          >
            Show
          </button>
        </div>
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
          <div key={row.name} className="setting-row is-compact">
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
          from QuranEnc. Word meanings from Quran Foundation (Quran.com). Recitations from Quran Foundation (Quran.com), by {joinNames(RECITERS.map((r) => r.name))}.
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

      <ConfirmSheet
        open={replaceAsk && pendingImport !== null}
        title="Replace what is here?"
        text="Your progress and daily plan on this device will be deleted, and those from the backup take their place."
        cancelLabel="Keep what is here"
        confirmLabel="Replace"
        onCancel={() => setReplaceAsk(false)}
        onConfirm={() => {
          setReplaceAsk(false);
          void handleConfirmImport('replace');
        }}
        testId="replace-sheet"
      />
    </div>
  );
}
