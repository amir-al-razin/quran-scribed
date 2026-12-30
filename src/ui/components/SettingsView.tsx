import { useState } from 'react';
import { CalendarPlus, ChevronRight } from 'lucide-react';
import type { SurahMeta } from '../../types';
import type { AppSettings, CueLanguage, PaletteId, ThemeMode } from '../../db';
import { buildIcs, type StudyPlan } from '../services';
import { downloadTextFile } from '../utils/format';
import { getReciter } from '../../audio/reciters';
import { loadText } from '../utils/loadText';
import { countOf, planName } from '../utils/planText';
import { isNativeAndroid } from '../utils/platform';
import { cancelDailyReminder, enableDailyReminder, syncDailyReminder } from '../utils/reminders';
import { saveFileWithPicker } from '../utils/systemBars';
import { ReciterSheet } from './AyahPlayer';
import { Choice, ON_OFF } from './Choice';

interface SettingsViewProps {
  surahs: SurahMeta[];
  plan: StudyPlan | null;
  onOpenPlan: (mode: 'choose' | 'change') => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onOpenMore: () => void;
}

const ICS_NAME = 'quran-scribe-daily.ics';

/** What people change now and then. Everything else is one tap further, under More. */
export function SettingsView({
  surahs,
  plan,
  onOpenPlan,
  settings,
  onUpdateSettings,
  onOpenMore,
}: SettingsViewProps) {
  const [listenOpen, setListenOpen] = useState(false);
  const [reminderNote, setReminderNote] = useState<string | null>(null);
  /** Android said no to notifications, so the calendar is offered instead. */
  const [reminderRefused, setReminderRefused] = useState(false);
  const native = isNativeAndroid();
  const planRuns = plan !== null && !plan.paused;

  const handleAddToCalendar = async () => {
    const [hhRaw, mmRaw] = settings.reminderTime.split(':');
    const hour = Math.max(0, Math.min(23, Number(hhRaw) || 7));
    const minute = Math.max(0, Math.min(59, Number(mmRaw) || 0));
    const ics = buildIcs({ hour, minute, title: 'Quran Scribe revision' });
    if (native) {
      const saved = await saveFileWithPicker(ICS_NAME, ics, 'text/calendar').catch(() => 'cancelled' as const);
      if (saved !== 'saved') return;
    } else {
      downloadTextFile(ICS_NAME, ics, 'text/calendar;charset=utf-8');
    }
    setReminderNote('Now open the saved file to add it to your calendar.');
  };

  const handleReminder = async (on: boolean) => {
    if (on === settings.notificationsEnabled) return;
    setReminderNote(null);
    setReminderRefused(false);
    if (!on) {
      await cancelDailyReminder();
      await onUpdateSettings({ notificationsEnabled: false });
      return;
    }
    const result = await enableDailyReminder(settings.reminderTime, planRuns);
    if (result === 'enabled') {
      await onUpdateSettings({ notificationsEnabled: true });
      return;
    }
    setReminderRefused(true);
    setReminderNote(
      result === 'denied'
        ? 'Your phone does not allow notifications from Quran Scribe. Allow them in the phone settings, or use your calendar.'
        : 'The reminder could not be set. You can use your calendar instead.'
    );
  };

  return (
    <div className="settings-stack settings-everyday">
      <h1 className="sr-only">Settings</h1>

      <section className="settings-group" aria-label="Every day">
        <h2 className="settings-group-title">Every day</h2>
        <div className="setting-row is-compact" data-testid="settings-plan">
          <div className="setting-info">
            <span className="setting-name">Daily plan</span>
            <span className="setting-desc tabular">
              {plan
                ? `${plan.paused ? 'Paused · ' : ''}${planName(plan, surahs)} · ${countOf(plan.perDay, 'new ayah')} a day${plan.minutes === undefined ? '' : ` · ${loadText.perDay(plan.minutes)}`}`
                : 'No plan. Learn a few new ayahs each day.'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenPlan(plan ? 'change' : 'choose')}
            aria-label={plan ? 'Change the daily plan' : 'Set up a daily plan'}
            data-testid="settings-plan-btn"
          >
            {plan ? 'Change' : 'Set up'}
          </button>
        </div>

        <div className="setting-row" data-testid="settings-reminder">
          <div className="setting-info">
            <span className="setting-name">Daily reminder</span>
            {!native && (
              <span className="setting-desc">
                A website cannot remind you while it is closed, but your calendar can.
              </span>
            )}
          </div>
          <div className="row">
            <input
              type="time"
              className="input tabular"
              value={settings.reminderTime}
              onChange={(e) => {
                const nextTime = e.target.value || '07:00';
                void onUpdateSettings({ reminderTime: nextTime });
                if (native && settings.notificationsEnabled) void syncDailyReminder(true, nextTime, planRuns);
              }}
              style={{ width: 142 }}
              aria-label="Daily reminder time"
            />
            {native && (
              <Choice
                label="Daily reminder"
                value={settings.notificationsEnabled}
                options={ON_OFF}
                onChange={(on) => void handleReminder(on)}
              />
            )}
            {(!native || reminderRefused) && (
              <button type="button" className="btn btn-sm" onClick={() => void handleAddToCalendar()} data-testid="add-to-calendar">
                <CalendarPlus size={16} strokeWidth={1.6} aria-hidden="true" />
                <span>Add to calendar</span>
              </button>
            )}
          </div>
          {reminderNote && (
            <p className="setting-note" role="status" data-testid="reminder-note">
              {reminderNote}
            </p>
          )}
        </div>
      </section>

      <section className="settings-group" aria-label="Listening and reading">
        <h2 className="settings-group-title">Listening and reading</h2>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Reciter</span>
            <span className="setting-desc">{getReciter(settings.reciter).name}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setListenOpen(true)}
            aria-label="Change the reciter"
            data-testid="settings-reciter-btn"
          >
            Change
          </button>
        </div>
        <ReciterSheet
          open={listenOpen}
          settings={settings}
          onChange={(patch) => void onUpdateSettings(patch)}
          onClose={() => setListenOpen(false)}
        />

        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Translation language</span>
          </div>
          <Choice<CueLanguage>
            label="Translation language"
            value={settings.cueLang}
            options={[
              { id: 'en', label: 'English' },
              { id: 'bn', label: 'Bangla' },
            ]}
            onChange={(cueLang) => void onUpdateSettings({ cueLang })}
          />
        </div>
      </section>

      <section className="settings-group" aria-label="Look">
        <h2 className="settings-group-title">Look</h2>
        <div className="setting-row is-compact">
          <div className="setting-info">
            <span className="setting-name">Theme</span>
          </div>
          <Choice<ThemeMode>
            label="Theme"
            value={settings.theme}
            options={[
              { id: 'system', label: 'System' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
            ]}
            onChange={(theme) => void onUpdateSettings({ theme })}
          />
        </div>

        <div className="setting-row is-compact">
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
      </section>

      <button type="button" className="more-row" onClick={onOpenMore} data-testid="settings-more">
        <span className="setting-info">
          <span className="setting-name">More</span>
          <span className="setting-desc">Backup, use without internet, writing, help and about</span>
        </span>
        <ChevronRight size={18} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </div>
  );
}
