/// <reference types="vite/client" />
/**
 * Motion for the landing page. Everything follows the scroll position, so going
 * back rewinds it. The one exception is the opening, which writes itself once.
 * Without this file, or with reduced motion, the page is complete and still.
 */

type LayoutName = 'line' | 'stack';
interface AyahLayout {
  view: [number, number, number, number];
  pos: [number, number][];
}
interface PageData {
  layouts: Record<LayoutName, AyahLayout>;
  /** pen[word][stroke] = x, y, width, x, y, width ... in font units */
  pen: number[][][];
  marks: { d: string; s: number[][] }[][];
}

const root = document.documentElement;
const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T>(q)!;
const $$ = <T extends Element = HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const data = JSON.parse($('#wl-data').textContent!) as PageData;
const anim = root.classList.contains('anim');
const wide = matchMedia('(min-width: 800px)');
const upright = matchMedia('(min-width: 800px) and (max-aspect-ratio: 1 / 1)');

/* ---------------- colours ---------------- */

const PALETTES = ['ink', 'lapis', 'plum'];
function paintControls() {
  $$('[data-set-palette]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.setPalette === root.dataset.palette))
  );
  $$('[data-set-theme]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.setTheme === root.dataset.theme))
  );
  loadShots();
  onRepaint.forEach((f) => f());
}
const onRepaint: (() => void)[] = [];

function choose(button: HTMLElement, apply: () => void) {
  const run = () => {
    apply();
    paintControls();
  };
  const doc = document as Document & { startViewTransition?: (f: () => void) => { ready: Promise<void> } };
  if (!anim || !doc.startViewTransition) return run();
  // the new ink spreads from the drop you touched
  const r = button.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  doc
    .startViewTransition(run)
    .ready.then(() =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
        { duration: 620, easing: 'cubic-bezier(.3,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
      )
    )
    .catch(() => {});
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode: the page still changes, it just will not be remembered
  }
}
$$<HTMLButtonElement>('[data-set-palette]').forEach((b) =>
  b.addEventListener('click', () => {
    const v = b.dataset.setPalette!;
    if (!PALETTES.includes(v)) return;
    choose(b, () => (root.dataset.palette = v));
    save('quran-scribed-palette', v);
  })
);
$$<HTMLButtonElement>('[data-set-theme]').forEach((b) =>
  b.addEventListener('click', () => {
    const v = b.dataset.setTheme === 'dark' ? 'dark' : 'light';
    choose(b, () => (root.dataset.theme = v));
    save('quran-scribed-theme', v);
  })
);

/* ---------------- app screens and drawings, loaded as they come near ---------------- */

const shotUrls = import.meta.glob<string>('./screens/*.webp', { eager: true, query: '?url', import: 'default' });
const shotUrl = (name: string) => shotUrls[`./screens/${name}-${root.dataset.palette}-${root.dataset.theme}.webp`];
const LETTER_FRAMES = Object.keys(shotUrls).filter((k) => /letters-\d+-ink-light/.test(k)).length;

function loadShots() {
  $$<HTMLImageElement>('.near img[data-shot]').forEach((img) => {
    const u = shotUrl(img.dataset.shot!);
    if (u && img.getAttribute('src') !== u) img.src = u;
  });
  if ($('#scene-letters').classList.contains('near')) {
    for (let i = 0; i < LETTER_FRAMES; i++) new Image().src = shotUrl(`letters-${i}`)!;
  }
}

const nearby = new IntersectionObserver(
  (es) => {
    let changed = false;
    for (const e of es) {
      if (e.isIntersecting && !e.target.classList.contains('near')) {
        e.target.classList.add('near');
        nearby.unobserve(e.target);
        changed = true;
      }
    }
    if (changed) loadShots();
  },
  { rootMargin: '110% 0px' }
);

/* ---------------- a pen that uncovers the real letters ---------------- */

interface Step {
  t: number;
  x: number;
  y: number;
  w: number;
  word: number;
  /** pen in the air on the way to this point */
  up: boolean;
}

class Writer {
  steps: Step[] = [];
  total = 0;
  at = 0;
  drawn = 0;
  ctx: CanvasRenderingContext2D;
  paths: { base: Path2D; marks: { d: Path2D; s: number[][] }[] }[];
  layout!: AyahLayout;
  scale = 1;
  constructor(
    public canvas: HTMLCanvasElement,
    public pick: () => LayoutName,
    public marksWithWord: boolean
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.paths = data.pen.map((_, i) => ({
      base: new Path2D($(`#w${i}b`).getAttribute('d')!),
      marks: data.marks[i]!.map((m) => ({ d: new Path2D(m.d), s: m.s })),
    }));
    this.fit();
  }
  fit() {
    this.layout = data.layouts[this.pick()];
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    const w = this.canvas.clientWidth;
    this.scale = w / this.layout.view[2];
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(this.layout.view[3] * this.scale * dpr);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    const k = (this.scale * this.canvas.width) / w;
    this.ctx.setTransform(k, 0, 0, k, -this.layout.view[0] * k, -this.layout.view[1] * k);
    this.ctx.lineCap = 'round';
    // timing: distance on the page, a little quicker through the air
    this.steps = [];
    let t = 0;
    let px = 0;
    let py = 0;
    data.pen.forEach((strokes, word) => {
      const [ox, oy] = this.layout.pos[word]!;
      strokes.forEach((s, si) => {
        for (let i = 0; i < s.length; i += 3) {
          const x = s[i]! + ox;
          const y = s[i + 1]! + oy;
          const d = Math.hypot(x - px, y - py);
          const up = i === 0;
          if (this.steps.length) t += up ? Math.min(420, d * 0.32) + (si ? 40 : 160) : d;
          this.steps.push({ t, x, y, w: s[i + 2]!, word, up });
          px = x;
          py = y;
        }
      });
    });
    this.total = t;
    this.drawn = 0;
  }
  clear() {
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();
    this.drawn = 0;
  }
  /** Show the ink as it is at p (0 to 1) and return where the nib is. */
  seek(p: number) {
    const t = clamp(p) * this.total;
    if (t < this.at || !this.drawn) this.clear();
    this.at = t;
    const c = this.ctx;
    const style = getComputedStyle(this.canvas);
    const ink = style.color;
    let i = Math.max(1, this.drawn);
    let word = -1;
    const S = this.steps;
    for (; i < S.length && S[i]!.t <= t; i++) {
      const s = S[i]!;
      const q = S[i - 1]!;
      if (s.word !== word) {
        if (word >= 0) c.restore();
        word = s.word;
        c.save();
        c.translate(...this.layout.pos[word]!);
        c.clip(this.paths[word]!.base);
        c.strokeStyle = c.fillStyle = ink;
      }
      if (!s.up) {
        const [ox, oy] = this.layout.pos[word]!;
        c.lineWidth = Math.max(s.w, q.w);
        c.beginPath();
        c.moveTo(q.x - ox, q.y - oy);
        c.lineTo(s.x - ox, s.y - oy);
        c.stroke();
      }
      const next = S[i + 1];
      if (!next || next.word !== word) {
        c.fill(this.paths[word]!.base);
        if (this.marksWithWord) {
          c.restore();
          c.save();
          c.translate(...this.layout.pos[word]!);
          c.fillStyle = style.getPropertyValue('--mark') || ink;
          for (const m of this.paths[word]!.marks) c.fill(m.d);
          c.restore();
          word = -1;
        }
      }
    }
    if (word >= 0) c.restore();
    this.drawn = i;
    const a = S[Math.min(i, S.length) - 1]!;
    const b = S[Math.min(i, S.length - 1)]!;
    const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t)) : 0;
    const lift = b.up ? Math.sin(k * Math.PI) : 0;
    return this.toCss(mix(a.x, b.x, k), mix(a.y, b.y, k), lift);
  }
  toCss(x: number, y: number, lift = 0) {
    const [vx, vy] = this.layout.view;
    return { x: (x - vx) * this.scale, y: (y - vy) * this.scale - lift * 10, lift };
  }
  /** The scribe's second pass: vowel marks, right to left, in red. */
  marks(p: number, from: number) {
    const all = this.paths.flatMap((w, i) => w.marks.map((m) => ({ ...m, i })));
    const c = this.ctx;
    const red = getComputedStyle(this.canvas).getPropertyValue('--mark');
    const n = all.length;
    all.forEach((m, k) => {
      const q = (v: number) => clamp(v * (n + 2) - k, 0, 3) / 3;
      const a = q(from);
      const b = q(p);
      if (b <= a) return;
      c.save();
      c.translate(...this.layout.pos[m.i]!);
      c.clip(m.d);
      c.strokeStyle = c.fillStyle = red;
      const len = m.s.reduce((s, v) => s + v.length / 3, 0);
      let seen = 0;
      for (const s of m.s) {
        for (let j = 3; j < s.length; j += 3) {
          const f = (seen + j / 3) / len;
          if (f > b) break;
          if (f < a) continue;
          c.lineWidth = Math.max(s[j + 2]!, s[j - 1]!);
          c.beginPath();
          c.moveTo(s[j - 3]!, s[j - 2]!);
          c.lineTo(s[j]!, s[j + 1]!);
          c.stroke();
        }
        seen += s.length / 3;
      }
      if (b === 1) c.fill(m.d);
      c.restore();
    });
  }
}

/* ---------------- 1. the opening writes itself, once ---------------- */

function opening() {
  const hand = $('#op-hand');
  const canvas = $<HTMLCanvasElement>('#op-canvas');
  const stage = $('#op-stage');
  const layout = (): LayoutName => (wide.matches && !upright.matches ? 'line' : 'stack');
  root.classList.add('writing');
  let w = new Writer(canvas, layout, false);
  const WRITE = 6800;
  const MARKS = 1300;
  let start = 0;
  let done = false;
  let lastMarks = 0;
  let nib = { x: 0, y: 0 };
  hand.style.left = hand.style.top = '0';

  const place = (x: number, y: number, tilt = 0) => {
    nib = { x, y };
    hand.style.transform = `translate(${x}px, ${y}px) rotate(${tilt}deg)`;
  };
  const finish = () => {
    done = true;
    root.classList.remove('writing');
    w.clear();
    canvas.hidden = true;
  };
  const frame = (now: number) => {
    if (done) return;
    if (!start) start = now;
    const e = now - start;
    const first = w.toCss(w.steps[0]!.x, w.steps[0]!.y);
    if (e < 550) {
      const k = smooth(e / 550);
      place(first.x + (1 - k) * 160, first.y + (1 - k) * innerHeight * 0.55);
    } else if (e < 550 + WRITE) {
      const n = w.seek((e - 550) / WRITE);
      place(n.x, n.y, n.lift * 1.5 + Math.sin(e / 420) * 0.7);
    } else {
      w.seek(1);
      const q = part(e, 550 + WRITE, 550 + WRITE + MARKS);
      const end = w.toCss(w.steps.at(-1)!.x, w.steps.at(-1)!.y);
      const k = smooth(clamp(q * 2.4));
      place(end.x + k * 6, end.y + k * stage.clientHeight * 0.09);
      w.marks(q, lastMarks);
      lastMarks = q;
      if (q >= 1) return finish();
    }
    requestAnimationFrame(frame);
  };
  // the letters are ready with the page; wait only for the first paint
  requestAnimationFrame(() => requestAnimationFrame(frame));

  const refit = () => {
    if (done) {
      const L = data.layouts[layout()];
      const end = data.pen[3]!.at(-1)!;
      const s = stage.clientWidth / L.view[2];
      place(
        (end.at(-3)! + L.pos[3]![0] - L.view[0]) * s + 6,
        (end.at(-2)! + L.pos[3]![1] - L.view[1]) * s + stage.clientHeight * 0.09
      );
    } else {
      w = new Writer(canvas, layout, false);
      lastMarks = 0;
    }
  };
  let width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth !== width) {
      width = innerWidth;
      refit();
    }
  });
  onRepaint.push(() => !done && refit());

  // Scrolling takes the hand off the page to the left. If the reader does not
  // wait for the writing, the ayah is completed at once and the hand lets go.
  const art = hand.firstElementChild as HTMLElement;
  return (y: number) => {
    const k = clamp(y / (innerHeight * 0.32));
    if (!done) {
      if (k < 0.15) return;
      finish();
      refit();
      hand.classList.add('glide');
      setTimeout(() => hand.classList.remove('glide'), 420);
    }
    art.style.translate = `${-k * (nib.x + art.offsetWidth * 0.8)}px ${k * innerHeight * 0.12}px`;
    art.style.visibility = k === 1 ? 'hidden' : '';
  };
}

/* ---------------- scenes that follow the scroll ---------------- */

type Draw = (p: number, el: HTMLElement) => void;

function ribbonOf(scene: string) {
  const runs = $$<SVGPathElement>(`#${scene} .ribbon-run`);
  return (p: number) => runs.forEach((r) => (r.style.strokeDashoffset = String(1 - p)));
}

/** Place a flat w x h box on four corners. */
function quadMatrix(w: number, h: number, q: number[][]) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q as [number, number][];
  const dx1 = x1! - x2!, dx2 = x3! - x2!, sx = x0! - x1! + x2! - x3!;
  const dy1 = y1! - y2!, dy2 = y3! - y2!, sy = y0! - y1! + y2! - y3!;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h2 = (dx1 * sy - sx * dy1) / det;
  const a = x1! - x0! + g * x1!, b = x3! - x0! + h2 * x3!;
  const d = y1! - y0! + g * y1!, e = y3! - y0! + h2 * y3!;
  return `matrix3d(${[a / w, d / w, 0, g / w, b / h, e / h, 0, h2 / h, 0, 0, 1, 0, x0, y0, 0, 1].map((v) => +v!.toFixed(7)).join(',')})`;
}

function scenes(): Record<string, Draw> {
  /* 2 */
  const flood = $('#flood');
  const floodIn = flood.querySelector<HTMLElement>('.flood-in')!;
  const stream = $('.stream i');
  const pbSaid = $('#h-problem');
  const pbAsked = $$('.flood-in > *');
  const pbWords = [0, 1, 2, 3].map((i) => $$<SVGElement>(`.pb-ayah .w${i}`));

  const pbLines = [0, 1, 2, 3].map((i) => $$<SVGElement>(`.pb-ayah .bl${i}`));

  /* 4a */
  const letterImg = $<HTMLImageElement>('#lt-phone img');
  const lts = $$('.lt');
  const lettersRibbon = ribbonOf('scene-letters');

  /* 4b */
  const hwCanvas = $<HTMLCanvasElement>('#hw-canvas');
  const hwFinger = $('#hw-finger');
  let hw: Writer | null = null;
  $('#hw-ink').classList.add('live');
  const hwReset = () => (hw = null);
  addEventListener('resize', hwReset);
  onRepaint.push(hwReset);

  /* 4c */
  const sheet = $('#pa-sheet');
  const book = $('#pa-book');
  const paperRibbon = ribbonOf('scene-paper');

  /* 5 */
  const ck = [0, 1, 2, 3].map((i) =>
    $$<SVGElement>(`.ck-ayah .ayah > g:nth-child(${i + 1})`)
  );
  ck[3]!.forEach((g) => g.classList.add('no-mark'));
  const ckA = $('.ck-a');
  const ckB = $('.ck-b');
  const ckC = $('.ck-c');

  /* 6 */
  const land = $('#land');
  const run = $<SVGPathElement>('#ridge-run');
  const walker = $('#walker');
  const mm = [0, 1, 2, 3].map((i) => $$<SVGElement>(`.mm-sky .w${i}`));
  const steps = $$('.mm-steps li');
  const len = run.getTotalLength();
  const table: [number, number, number][] = [];
  for (let i = 0; i <= 260; i++) {
    const q = run.getPointAtLength((len * i) / 260);
    table.push([q.x, q.y, i / 260]);
  }
  const ridgeAt = (x: number) => {
    let i = table.findIndex((q) => q[0] >= x);
    if (i < 1) i = 1;
    const a = table[i - 1]!;
    const b = table[i]!;
    const k = clamp((x - a[0]) / (b[0] - a[0] || 1));
    return { y: mix(a[1], b[1], k), f: mix(a[2], b[2], k) };
  };
  /** How much of the ayah is still in memory at a place on the hills. */
  const memory = (x: number) => {
    if (x < 80) return 1;
    if (x < 303) return mix(1, 0.06, smooth(part(x, 90, 300)));
    if (x < 440) return mix(0.06, 1, part(x, 305, 430));
    if (x < 985) return mix(1, 0.24, smooth(part(x, 620, 980)));
    if (x < 1080) return mix(0.24, 1, part(x, 990, 1070));
    return 1;
  };

  /* 7 */
  const spread = $('#spread');
  const others = $$('.mp-604 .mp-line span:not(.ours), .mp-604 .mp-head:not(:first-child), .mp-604 .mp-bas:not(:nth-child(2))');

  return {
    'scene-problem': (p) => {
      const h = flood.offsetHeight;
      const y = (1 - part(p, 0.12, 0.52)) * (h + 70);
      // The ink never cuts through words: what it is about to cover has gone,
      // and what it uncovers appears only once the surface is above it.
      const said = pbSaid.offsetTop + pbSaid.offsetHeight;
      const level = Math.min(y, (1 - (p - 0.12) / 0.4) * (h + 70));
      const asked = pbAsked.map((e) => e.offsetTop);
      pbSaid.style.opacity = String(clamp((y - 60 - said) / 90));
      pbAsked.forEach((e, i) => (e.style.opacity = String(clamp((asked[i]! - 30 - level) / 90))));
      flood.style.transform = `translateY(${y}px)`;
      floodIn.style.transform = `translateY(${-y}px)`;
      stream.style.transform = `translateY(${(part(p, -0.25, 0.05) - 1) * 100}%)`;
      pbWords.forEach((w, i) => {
        const o = 1 - smooth(part(p, 0.6 + i * 0.065, 0.69 + i * 0.065));
        w.forEach((e) => (e.style.opacity = String(o)));
        pbLines[i]!.forEach((e) => (e.style.opacity = String(part(p, 0.685 + i * 0.065, 0.71 + i * 0.065))));
      });
    },
    'scene-letters': (p) => {
      lettersRibbon(part(p, 0, 0.92));
      const n = Math.min(LETTER_FRAMES - 1, Math.floor(part(p, 0.1, 0.86) * LETTER_FRAMES));
      const name = `letters-${n}`;
      if (letterImg.dataset.shot !== name) {
        letterImg.dataset.shot = name;
        const u = shotUrl(name);
        if (u) letterImg.src = u;
      }
      const used = LETTER_SEEN[n] ?? 0;
      lts.forEach((l, i) => l.classList.toggle('on', i < used));
    },
    'scene-handwriting': (p) => {
      if (!hw) hw = new Writer(hwCanvas, () => 'line', true);
      const n = hw.seek(part(p, 0.12, 0.84));
      const pin = hwFinger.parentElement!.getBoundingClientRect();
      const c = hwCanvas.getBoundingClientRect();
      const away = smooth(part(p, 0.86, 1)) + (1 - smooth(part(p, -0.1, 0.1)));
      hwFinger.style.transform = `translate(${c.left - pin.left + n.x + away * 60}px, ${c.top - pin.top + n.y + away * pin.height * 0.35}px)`;
    },
    'scene-paper': (p) => {
      paperRibbon(part(p, 0, 0.92));
      const k = smooth(part(p, 0.22, 0.72));
      const u = book.offsetWidth / 1248;
      const ox = book.offsetLeft - sheet.offsetLeft;
      const oy = book.offsetTop - sheet.offsetTop;
      const w = sheet.offsetWidth;
      const h = sheet.offsetHeight;
      const from = [[163, 299], [498, 219], [728, 562], [334, 684]].map(([x, y]) => [x! * u + ox, y! * u + oy]);
      const to = [[0, 0], [w, 0], [w, h], [0, h]];
      const q = from.map((c, i) => [mix(c[0]!, to[i]![0]!, k), mix(c[1]!, to[i]![1]!, k) - Math.sin(k * Math.PI) * 30]);
      sheet.style.transformOrigin = '0 0';
      sheet.style.transform = quadMatrix(w, h, q);
      sheet.style.setProperty('--sheet', String(smooth(part(k, 0, 0.12))));
      sheet.style.setProperty('--cn', String(part(p, 0.06, 0.14) * (1 - part(p, 0.9, 1))));
    },
    'scene-check': (p) => {
      ck.forEach((gs, i) =>
        gs.forEach((g) => {
          const seen = p > 0.1 + i * 0.13;
          g.classList.toggle('is-ok', seen && i < 3);
          g.classList.toggle('is-near', seen && i === 3 && p < 0.86);
          if (i === 3) {
            g.classList.toggle('no-mark', p < 0.76);
            g.classList.toggle('is-done', p >= 0.86);
            if (p >= 0.86) g.classList.add('is-ok');
          }
        })
      );
      ckA.style.opacity = String(part(p, 0.36, 0.42));
      ckB.style.opacity = String(part(p, 0.5, 0.56));
      ckC.style.opacity = String(part(p, 0.78, 0.84));
    },
    'scene-memory': (p) => {
      const x = mix(66, 1880, part(p, 0.04, 0.95));
      const k = land.offsetWidth / 2592;
      const r = ridgeAt(x);
      const view = innerWidth;
      const pan = clamp(x * k - view * (wide.matches ? 0.42 : 0.46), 0, land.offsetWidth - view);
      // On whole screen pixels, or a light line shows where the two pictures meet.
      const dpr = devicePixelRatio || 1;
      land.style.transform = `translateX(${-Math.round(pan * dpr) / dpr}px)`;
      run.style.strokeDashoffset = String(1 - r.f);
      walker.style.translate = `${x * k}px ${r.y * k}px`;
      const m = memory(x);
      const rising = (x > 303 && x < 440) || (x > 985 && x < 1080);
      mm.forEach((w, i) => {
        // it leaves together, unevenly, and comes back in reading order
        const o = rising ? clamp(m * 2.6 - i * 0.5, x < 500 ? 0.06 : 0.24, 1) : clamp(m + (m < 1 ? [0.06, -0.04, 0.1, -0.05][i]! * (1 - m) * 2 : 0), 0.05, 1);
        w.forEach((e) => (e.style.opacity = String(o)));
      });
      const s = x < 303 ? 0 : x < 1000 ? 1 : 2;
      steps.forEach((li, i) => li.classList.toggle('on', i === s));
    },
    'scene-mushaf': (p) => {
      if (!wide.matches) {
        const u = spread.offsetWidth / 1248;
        // from the right-hand page to the left, the way the book is read
        const reach = 215 * u;
        spread.style.transform = `translateX(${mix(-reach, reach, smooth(part(p, 0.12, 0.7)))}px)`;
      } else spread.style.transform = '';
      const dim = part(p, 0.66, 0.74);
      others.forEach((e) => (e.style.opacity = dim > 0.5 ? '0.28' : '1'));
    },
    'scene-yours': ribbonOf('scene-yours'),
    'scene-ending': (() => {
      const q = $<SVGPathElement>('.q-run');
      const dot = $<SVGElement>('.q-dot');
      return (p: number) => {
        q.style.strokeDashoffset = String(1 - part(p, 0.42, 0.86));
        const d = part(p, 0.86, 0.94);
        dot.style.opacity = String(d);
        dot.style.fill = p > 0.985 ? '' : 'var(--mark)';
      };
    })(),
  };
}

/** How many of the eight letters have been met by each app frame. */
const LETTER_SEEN = [0, 1, 1, 2, 2, 3, 4, 5, 5, 5, 6, 7, 8];

/* ---------------- run ---------------- */

paintControls();
$$('.scene').forEach((s) => nearby.observe(s));

if (anim) {
  const lift = opening();
  const draws = scenes();
  const list = Object.keys(draws).map((id) => ({ id, el: $(`#${id}`), top: 0, height: 0, last: NaN }));
  const measure = () => {
    for (const s of list) {
      s.top = s.el.offsetTop;
      s.height = s.el.offsetHeight;
      s.last = NaN;
    }
  };
  let queued = false;
  const draw = () => {
    queued = false;
    const y = scrollY;
    const h = innerHeight;
    if (y < h * 1.6) lift(y);
    for (const s of list) {
      const pinned = s.height > h * 1.4 && s.el.querySelector('.pin') && getComputedStyle(s.el.querySelector('.pin')!).position === 'sticky';
      const p = pinned ? (y - s.top) / (s.height - h) : (y + h - s.top) / Math.min(s.height + 1, document.body.scrollHeight - s.top);
      const q = clamp(p, -0.3, 1.3);
      if (q !== s.last) {
        s.last = q;
        draws[s.id]!(q, s.el);
      }
    }
  };
  const ask = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(draw);
    }
  };
  measure();
  draw();
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask, { passive: true });
  new ResizeObserver(() => {
    measure();
    ask();
  }).observe(document.body);
  onRepaint.push(() => {
    list.forEach((s) => (s.last = NaN));
    ask();
  });
}
