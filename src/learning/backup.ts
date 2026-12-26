import { APP_ID, BACKUP_SCHEMA_VERSION, LEGACY_APP_IDS, MAX_BACKUP_BYTES } from './constants';
import type { BackupData, BackupFile, JsonObject, TimeInput } from './types';
import { hasOwn, toMs } from './util';
import {
  assertAllowedKeys,
  validateAttemptsArray,
  validateCardsArray,
  validateJsonObject,
  validateSettingsObject,
} from './validation';

const TOP_LEVEL_ALLOWED = [
  'app',
  'schemaVersion',
  'exportedAt',
  'cards',
  'attempts',
  'settings',
  'extras',
] as const;
const TOP_LEVEL_REQUIRED = ['app', 'schemaVersion', 'exportedAt', 'cards', 'attempts'] as const;
const INPUT_ALLOWED = ['cards', 'attempts', 'settings', 'extras'] as const;
const INPUT_REQUIRED = ['cards', 'attempts'] as const;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Serialise validated learning data into a versioned backup envelope.
 * `settings` and `extras` must be plain JSON; put app-owned collections such
 * as word statistics or ink snapshots under `extras`.
 */
export function exportBackup(data: BackupData, now: TimeInput = Date.now()): string {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('exportBackup expects { cards, attempts, settings?, extras? }');
  }
  const obj = data as unknown as Record<string, unknown>;
  assertAllowedKeys(obj, INPUT_ALLOWED, 'backup data', INPUT_REQUIRED);
  const cards = validateCardsArray(obj.cards, 'cards');
  const attempts = validateAttemptsArray(obj.attempts, 'attempts');
  const settings: JsonObject =
    hasOwn(obj, 'settings') && obj.settings !== undefined
      ? validateSettingsObject(obj.settings, 'settings')
      : {};
  const extras: JsonObject | undefined =
    hasOwn(obj, 'extras') && obj.extras !== undefined
      ? validateJsonObject(obj.extras, 'extras')
      : undefined;
  const exportedAt = toMs(now, 'now');
  if (exportedAt < 0) throw new RangeError('exportedAt must be non-negative');

  const file: BackupFile = {
    app: APP_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    cards,
    attempts,
    settings,
  };
  if (extras !== undefined) file.extras = extras;

  const text = JSON.stringify(file) + '\n';
  if (byteLength(text) > MAX_BACKUP_BYTES) {
    throw new Error(`Backup is too large (${byteLength(text)} bytes; maximum ${MAX_BACKUP_BYTES})`);
  }
  return text;
}

/**
 * Parse and fully validate a backup. Rejects wrong app/version, malformed
 * JSON, oversized files, dangerous keys, duplicate ids, invalid ranges/marks,
 * non-JSON values, and deeply nested or circular structures.
 */
export function parseBackup(text: string): BackupFile {
  if (typeof text !== 'string') throw new TypeError('Backup must be a string');
  if (text.length > MAX_BACKUP_BYTES) {
    throw new Error(`Backup is too large (maximum ${MAX_BACKUP_BYTES} bytes)`);
  }
  if (byteLength(text) > MAX_BACKUP_BYTES) {
    throw new Error(`Backup is too large (maximum ${MAX_BACKUP_BYTES} bytes)`);
  }
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (withoutBom.trim() === '') throw new Error('Backup is empty');

  let parsed: unknown;
  try {
    parsed = JSON.parse(withoutBom);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Backup is not valid JSON: ${message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup must be a JSON object');
  }
  const obj = parsed as Record<string, unknown>;
  assertAllowedKeys(obj, TOP_LEVEL_ALLOWED, 'backup', TOP_LEVEL_REQUIRED);

  if (obj.app !== APP_ID && !(typeof obj.app === 'string' && LEGACY_APP_IDS.includes(obj.app))) {
    throw new Error('This is not a Quran Scribe backup (missing or wrong "app" field)');
  }
  if (typeof obj.schemaVersion !== 'number' || !Number.isInteger(obj.schemaVersion)) {
    throw new Error('Backup schemaVersion must be an integer');
  }
  if (obj.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup schema version ${obj.schemaVersion}; this app supports version ${BACKUP_SCHEMA_VERSION}`,
    );
  }
  if (typeof obj.exportedAt !== 'number' || !Number.isFinite(obj.exportedAt) || obj.exportedAt < 0) {
    throw new Error('backup.exportedAt must be a non-negative finite number');
  }

  const cards = validateCardsArray(obj.cards, 'cards');
  const attempts = validateAttemptsArray(obj.attempts, 'attempts');
  const settings: JsonObject = hasOwn(obj, 'settings')
    ? validateSettingsObject(obj.settings, 'settings')
    : {};
  const extras: JsonObject | undefined = hasOwn(obj, 'extras')
    ? validateJsonObject(obj.extras, 'extras')
    : undefined;

  const file: BackupFile = {
    app: obj.app as BackupFile['app'],
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: obj.exportedAt,
    cards,
    attempts,
    settings,
  };
  if (extras !== undefined) file.extras = extras;
  return file;
}
