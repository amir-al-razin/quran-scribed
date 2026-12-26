import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SURAH_AYAH_COUNTS } from './constants';
import { similarAyahs } from './index';

const ROOT = process.cwd();
const DATA_FILE = resolve(ROOT, 'public/data/mutashabihat.json');
const SOURCE_FILE = resolve(ROOT, 'scripts/mutashabihat/source/mutashabiha_data.json');
const dataText = readFileSync(DATA_FILE, 'utf8');
const data = JSON.parse(dataText) as {
  version: number;
  ayahCount: number;
  pairCount: number;
  source: { commit: string; sha256: string; license: string };
  ayahs: Record<string, Array<{ surah: number; ayah: number; ctx?: number }>>;
};

function mockFetch(body: string, status = 200) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status }));
}

describe('generated mutashabihat.json', () => {
  it('has pinned CC0 provenance and a matching source checksum', () => {
    expect(data.version).toBe(1);
    expect(data.ayahCount).toBe(6236);
    expect(data.source.commit).toBe('7b259fc73669701695df1e9902215972255a18ee');
    expect(data.source.license).toBe('CC0-1.0');
    const sourceBytes = readFileSync(SOURCE_FILE);
    const actual = createHash('sha256').update(sourceBytes).digest('hex');
    expect(actual).toBe(data.source.sha256);
    expect(data.pairCount).toBe(3282);
    expect(Object.keys(data.ayahs).length).toBe(1555);
  });

  it('only references existing ayahs, is symmetric, and has no self-pairs', () => {
    const valid = (surah: number, ayah: number) =>
      Number.isInteger(surah) &&
      surah >= 1 &&
      surah <= 114 &&
      Number.isInteger(ayah) &&
      ayah >= 1 &&
      ayah <= SURAH_AYAH_COUNTS[surah - 1];

    let count = 0;
    for (const [key, list] of Object.entries(data.ayahs)) {
      const [s, a] = key.split(':').map(Number);
      expect(valid(s, a), key).toBe(true);
      for (const target of list) {
        expect(valid(target.surah, target.ayah), `${key} -> ${target.surah}:${target.ayah}`).toBe(true);
        expect(target.surah === s && target.ayah === a, `${key} self-pair`).toBe(false);
        const back = data.ayahs[`${target.surah}:${target.ayah}`];
        expect(back, `${key} -> ${target.surah}:${target.ayah} has no reverse`).toBeDefined();
        const reverse = back.find((x) => x.surah === s && x.ayah === a);
        expect(reverse, `reverse missing for ${key} -> ${target.surah}:${target.ayah}`).toBeDefined();
        expect(reverse?.ctx ?? 0).toBe(target.ctx ?? 0);
        count++;
      }
    }
    expect(count).toBe(data.pairCount);
  });

  it('contains the pairs checked by hand against the Tanzil text', () => {
    const expectTargets = (key: string, targets: string[]) => {
      const got = data.ayahs[key].map((t) => `${t.surah}:${t.ayah}`);
      for (const target of targets) expect(got, `${key} -> ${target}`).toContain(target);
    };
    expectTargets('2:3', ['8:3', '27:3', '31:4']);
    expectTargets('2:5', ['31:5']);
    expectTargets('2:6', ['36:10']);
    expectTargets('2:16', ['2:175']);
    expectTargets('2:24', ['2:279']);
    expectTargets('2:27', ['13:25']);
    expectTargets('2:34', ['7:11', '20:116']);
    expectTargets('2:35', ['7:19']);
    expectTargets('2:38', ['20:123']);
    expectTargets('2:47', ['2:122', '2:123']);
    expectTargets('2:48', ['2:122', '2:123']);
    expectTargets('2:49', ['7:141']);
    expectTargets('2:58', ['7:161']);
    // Multi-ayah block entries carry the source ctx flag.
    expect(data.ayahs['2:47'].find((t) => t.surah === 2 && t.ayah === 122)?.ctx).toBe(2);
  });
});

describe('similarAyahs', () => {
  it('loads from the app base URL and returns sorted look-alikes', async () => {
    const fetchMock = mockFetch(dataText);
    const result = await similarAyahs(
      { surah: 2, ayah: 3 },
      { baseUrl: '/app/', fetch: fetchMock as unknown as typeof fetch },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/app/data/mutashabihat.json');
    expect(result).toEqual([
      { surah: 8, ayah: 3 },
      { surah: 27, ayah: 3 },
      { surah: 31, ayah: 4 },
    ]);
  });

  it('adds a slash to the base URL when needed and returns reverse pairs', async () => {
    const fetchMock = mockFetch(dataText);
    const result = await similarAyahs(
      { surah: 8, ayah: 3 },
      { baseUrl: '/app-noslash', fetch: fetchMock as unknown as typeof fetch },
    );
    expect(fetchMock.mock.calls[0][0]).toBe('/app-noslash/data/mutashabihat.json');
    expect(result.map((r) => `${r.surah}:${r.ayah}`)).toContain('2:3');
  });

  it('includes the ctx flag when the dataset has one', async () => {
    const fetchMock = mockFetch(dataText);
    const result = await similarAyahs(
      { surah: 2, ayah: 47 },
      { baseUrl: '/ctx/', fetch: fetchMock as unknown as typeof fetch },
    );
    expect(result.find((r) => r.surah === 2 && r.ayah === 122)?.ctx).toBe(2);
  });

  it('caches the file per URL', async () => {
    const fetchMock = mockFetch(dataText);
    const opts = { baseUrl: '/cache/', fetch: fetchMock as unknown as typeof fetch };
    await similarAyahs({ surah: 2, ayah: 3 }, opts);
    await similarAyahs({ surah: 2, ayah: 5 }, opts);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list for a valid ayah with no look-alikes', async () => {
    const fetchMock = mockFetch(dataText);
    const result = await similarAyahs(
      { surah: 114, ayah: 1 },
      { baseUrl: '/none/', fetch: fetchMock as unknown as typeof fetch },
    );
    expect(result).toEqual([]);
  });

  it('rejects invalid references', async () => {
    await expect(similarAyahs({ surah: 0, ayah: 1 })).rejects.toThrow(/Invalid ayah reference/);
    await expect(similarAyahs({ surah: 2, ayah: 287 })).rejects.toThrow(/Invalid ayah reference/);
    await expect(similarAyahs(null as never)).rejects.toThrow(/ref must be/);
  });

  it('reports HTTP errors, malformed JSON and bad data, and can retry after a failure', async () => {
    const fail = vi.fn(async () => new Response('', { status: 500 }));
    await expect(
      similarAyahs(
        { surah: 2, ayah: 3 },
        { baseUrl: '/fail/', fetch: fail as unknown as typeof fetch },
      ),
    ).rejects.toThrow(/HTTP 500/);

    // A failed load is not cached, so the next call can succeed.
    const ok = mockFetch(dataText);
    const result = await similarAyahs(
      { surah: 2, ayah: 3 },
      { baseUrl: '/fail/', fetch: ok as unknown as typeof fetch },
    );
    expect(result.length).toBe(3);

    const badJson = mockFetch('not json');
    await expect(
      similarAyahs(
        { surah: 2, ayah: 3 },
        { baseUrl: '/badjson/', fetch: badJson as unknown as typeof fetch },
      ),
    ).rejects.toThrow(/parse mutashabihat data/i);

    const wrongShape = mockFetch(JSON.stringify({ version: 2, ayahs: {} }));
    await expect(
      similarAyahs(
        { surah: 2, ayah: 3 },
        { baseUrl: '/badshape/', fetch: wrongShape as unknown as typeof fetch },
      ),
    ).rejects.toThrow(/Unsupported mutashabihat data version/i);

    const badEntry = mockFetch(
      JSON.stringify({ version: 1, ayahs: { '2:3': [{ surah: 999, ayah: 1 }] } }),
    );
    await expect(
      similarAyahs(
        { surah: 2, ayah: 3 },
        { baseUrl: '/badentry/', fetch: badEntry as unknown as typeof fetch },
      ),
    ).rejects.toThrow(/bad reference/i);
  });

  it('passes an abort signal through to fetch', async () => {
    const fetchMock = mockFetch(dataText);
    const controller = new AbortController();
    await similarAyahs(
      { surah: 2, ayah: 3 },
      {
        baseUrl: '/signal/',
        fetch: fetchMock as unknown as typeof fetch,
        signal: controller.signal,
      },
    );
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });
});
