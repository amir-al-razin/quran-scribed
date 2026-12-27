import { Component, type ReactNode } from 'react';
import { db, getSettings } from '../../db';
import { exportBackup, type JsonObject } from '../services';
import { downloadTextFile } from '../utils/format';
import { isNativeAndroid } from '../utils/platform';
import { saveFileWithPicker } from '../utils/systemBars';

interface State {
  failed: boolean;
  message: string | null;
}

/** Shown instead of a blank page when something breaks. Saved work lives on the device and is untouched. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, message: null };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Quran Scribe stopped:', error);
  }

  private saveBackup = async () => {
    try {
      const [cards, attempts, settings, wordStats] = await Promise.all([
        db.cards.toArray(),
        db.attempts.toArray(),
        getSettings(),
        db.wordStats.toArray(),
      ]);
      const json = exportBackup({
        cards,
        attempts,
        settings: settings as unknown as JsonObject,
        extras: { wordStats: wordStats as unknown as JsonObject[] },
      });
      const name = 'quran-scribe-backup.json';
      if (isNativeAndroid()) await saveFileWithPicker(name, json, 'application/json');
      else downloadTextFile(name, json, 'application/json');
      this.setState({ message: 'Backup saved.' });
    } catch {
      this.setState({ message: 'The backup could not be saved.' });
    }
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="crash-screen" role="alert" data-testid="crash-screen">
        <h1>Something went wrong</h1>
        <p>Your saved practice is still on this device. Open the app again to continue.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Open again
        </button>
        <button type="button" className="btn" onClick={() => void this.saveBackup()}>
          Save a backup
        </button>
        {this.state.message && <p role="status">{this.state.message}</p>}
      </main>
    );
  }
}
