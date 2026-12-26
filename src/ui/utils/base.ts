/** App base path with a trailing slash, e.g. "/" or "/quran-scribed/". */
export function baseUrl(): string {
  const meta = { env: import.meta.env as { BASE_URL?: string } | undefined }; // Vite only replaces the literal import.meta.env
  const raw = meta.env?.BASE_URL ?? '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function withBase(path: string): string {
  const clean = path.replace(/^\/+/, '');
  return `${baseUrl()}${clean}`;
}

export function absoluteAppUrl(path: string): string {
  if (typeof window === 'undefined') return withBase(path);
  return new URL(withBase(path), window.location.origin).href;
}
