import { useCallback, useEffect, useRef, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import {
  Eraser,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Ink, Point, Stroke } from '../../types';
import type { InputMode } from '../../db';

interface LawhCanvasProps {
  ink: Ink | null;
  onChange?: (next: Ink) => void;
  lineHeight: number;
  inputMode: InputMode;
  readOnly?: boolean;
  hero?: boolean;
  label?: string;
}

function getSvgPathFromStroke(stroke: number[][]): string {
  if (!stroke.length) return '';
  const d = stroke.reduce<Array<string | number>>(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ['M', ...stroke[0], 'Q']
  );
  d.push('Z');
  return d.join(' ');
}

function drawRuledLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scaledLineHeight: number,
  ruleColor: string,
  marginColor: string
): void {
  const step = Math.max(24, scaledLineHeight);
  ctx.save();
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;

  for (let y = step; y < height - 10; y += step) {
    ctx.beginPath();
    ctx.moveTo(14, Math.round(y) + 0.5);
    ctx.lineTo(width - 14, Math.round(y) + 0.5);
    ctx.stroke();
  }

  ctx.strokeStyle = marginColor;
  ctx.beginPath();
  ctx.moveTo(Math.round(width - 20) + 0.5, 14);
  ctx.lineTo(Math.round(width - 20) + 0.5, height - 14);
  ctx.stroke();
  ctx.restore();
}

function renderStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  scale: number,
  inkColor: string,
  strokeLimit?: { strokeIdx: number; pointCount: number }
): void {
  ctx.save();
  ctx.fillStyle = inkColor;

  for (let i = 0; i < strokes.length; i += 1) {
    if (strokeLimit && i > strokeLimit.strokeIdx) break;
    const raw = strokes[i].points;
    const pts =
      strokeLimit && i === strokeLimit.strokeIdx
        ? raw.slice(0, strokeLimit.pointCount)
        : raw;
    if (pts.length === 0) continue;

    if (pts.length === 1) {
      const p = pts[0];
      ctx.beginPath();
      ctx.arc(p.x * scale, p.y * scale, Math.max(1.8, (p.p || 0.5) * 4), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    const outline = getStroke(
      pts.map((pt) => [pt.x * scale, pt.y * scale, pt.p || 0.5]),
      {
        size: Math.max(2.6, 4.2 * Math.min(1.35, Math.max(0.8, scale))),
        thinning: 0.45,
        smoothing: 0.5,
        streamline: 0.45,
        simulatePressure: false,
      }
    );
    const pathStr = getSvgPathFromStroke(outline);
    if (pathStr) {
      ctx.fill(new Path2D(pathStr));
    }
  }

  ctx.restore();
}

function strokeHitTest(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const r2 = radius * radius;
  for (const pt of stroke.points) {
    const dx = pt.x - x;
    const dy = pt.y - y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}

export function LawhCanvas({
  ink,
  onChange,
  lineHeight,
  inputMode,
  readOnly = false,
  hero = false,
  label = 'Writing tablet',
}: LawhCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [extraLines, setExtraLines] = useState(0);
  const [cssWidth, setCssWidth] = useState(360);
  const [heroMinHeight, setHeroMinHeight] = useState(520);
  const [zoom, setZoom] = useState(1);
  const [isReplaying, setIsReplaying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [washedBackup, setWashedBackup] = useState<Ink | null>(null);

  const activePointerRef = useRef<number | null>(null);
  const activePenIdRef = useRef<number | null>(null);
  const panRef = useRef<{ id: number; y: number; moved: boolean; target: Element } | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const strokesRef = useRef<Stroke[]>(ink?.strokes ?? []);
  const replayRafRef = useRef<number | null>(null);

  // Preserve the ink's own coordinate space (width, lineHeight) so strokes and
  // ruled lines always scale together across resize and orientation changes.
  const hasSavedSpace = !!(ink && ink.width > 0 && ink.strokes.length > 0);
  const sourceW = hasSavedSpace ? ink!.width : cssWidth;
  const sourceLineHeight = hasSavedSpace && ink!.lineHeight > 0 ? ink!.lineHeight : lineHeight;
  const scale = (readOnly ? cssWidth * zoom : cssWidth) / Math.max(1, sourceW);

  const baseSourceHeight = hero
    ? Math.max(Math.round(heroMinHeight / Math.max(0.25, scale)), sourceLineHeight * 4)
    : readOnly
      ? Math.max(200, ink?.height || sourceLineHeight * 3)
      : sourceLineHeight * 4;

  const logicalHeight = hasSavedSpace
    ? Math.max(ink!.height || 0, baseSourceHeight) + extraLines * sourceLineHeight
    : Math.max(hero ? heroMinHeight : readOnly ? 200 : lineHeight * 4, 200) +
      extraLines * lineHeight;

  const displayWidth = readOnly ? Math.round(cssWidth * zoom) : cssWidth;
  const displayHeight = Math.max(
    200,
    Math.round(hasSavedSpace ? logicalHeight * scale : readOnly ? logicalHeight * zoom : logicalHeight)
  );
  const ruledLineStep = hasSavedSpace ? sourceLineHeight * scale : lineHeight * (readOnly ? zoom : 1);

  useEffect(() => {
    strokesRef.current = ink?.strokes ?? [];
  }, [ink]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) setCssWidth(Math.round(rect.width));
      if (hero) {
        const vh = window.innerHeight || 844;
        const target = Math.max(Math.round(vh * 0.64), vh - 210, 240);
        setHeroMinHeight(target);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [hero]);

  const paint = useCallback(
    (strokeLimit?: { strokeIdx: number; pointCount: number }) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const styles = getComputedStyle(document.documentElement);
      const tabletBg =
        styles.getPropertyValue('--tablet-bg').trim() ||
        styles.getPropertyValue('--bg').trim() ||
        '#ffffff';
      const inkColor = styles.getPropertyValue('--ink-color').trim() || '#1a1714';
      const ruleColor = styles.getPropertyValue('--rule-color').trim() || 'rgba(118,108,96,0.28)';
      const marginColor =
        styles.getPropertyValue('--margin-color').trim() || 'rgba(180, 30, 39, 0.16)';

      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const targetW = Math.max(1, Math.round(displayWidth * dpr));
      const targetH = Math.max(1, Math.round(displayHeight * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = tabletBg;
      ctx.fillRect(0, 0, displayWidth, displayHeight);

      drawRuledLines(ctx, displayWidth, displayHeight, ruledLineStep, ruleColor, marginColor);

      const strokesToDraw = activeStrokeRef.current
        ? [...strokesRef.current, activeStrokeRef.current]
        : strokesRef.current;

      renderStrokes(ctx, strokesToDraw, scale, inkColor, strokeLimit);
    },
    [displayWidth, displayHeight, ruledLineStep, scale]
  );

  useEffect(() => {
    paint();
    const observer = new MutationObserver(() => paint());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [paint, ink]);

  useEffect(() => {
    return () => {
      if (replayRafRef.current !== null) cancelAnimationFrame(replayRafRef.current);
    };
  }, []);

  const commitInk = useCallback(
    (nextInk: Ink) => {
      strokesRef.current = nextInk.strokes;
      onChange?.(nextInk);
    },
    [onChange]
  );

  const commitStrokes = useCallback(
    (nextStrokes: Stroke[], resetHeight = false) => {
      const nextWidth = resetHeight ? cssWidth : hasSavedSpace ? ink!.width : cssWidth;
      const nextLineHeight = resetHeight ? lineHeight : sourceLineHeight;
      const nextHeight = resetHeight
        ? Math.max(hero ? heroMinHeight : lineHeight * 4, 200)
        : Math.max(ink?.height ?? 0, Math.round(displayHeight / Math.max(0.25, scale)));
      commitInk({
        strokes: nextStrokes,
        width: nextWidth,
        height: nextHeight,
        lineHeight: nextLineHeight,
      });
    },
    [commitInk, cssWidth, hasSavedSpace, ink, lineHeight, sourceLineHeight, hero, heroMinHeight, displayHeight, scale]
  );

  const getLocalPoint = (ev: PointerEvent): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, t: performance.now(), p: 0.5 };
    const rect = canvas.getBoundingClientRect();
    const invScale = sourceW / Math.max(1, rect.width);
    const pressure = ev.pressure && ev.pressure > 0 ? ev.pressure : 0.5;
    return {
      x: (ev.clientX - rect.left) * invScale,
      y: (ev.clientY - rect.top) * invScale,
      t: Math.round(performance.now()),
      p: Number(pressure.toFixed(3)),
    };
  };

  const eraseAt = (pt: Point) => {
    const radius = 18;
    const filtered = strokesRef.current.filter((s) => !strokeHitTest(s, pt.x, pt.y, radius));
    if (filtered.length !== strokesRef.current.length) {
      setWashedBackup(null);
      commitStrokes(filtered);
      paint();
    }
  };

  // One finger writes, so two fingers scroll. With Stylus only on, one finger scrolls.
  const beginPan = (ev: PointerEvent) => {
    let el: HTMLElement | null = canvasRef.current?.parentElement ?? null;
    while (el && !(/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)) {
      el = el.parentElement;
    }
    panRef.current = {
      id: ev.pointerId,
      y: ev.clientY,
      moved: false,
      target: el && el !== document.body ? el : document.scrollingElement ?? document.documentElement,
    };
    canvasRef.current?.setPointerCapture(ev.pointerId);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    e.preventDefault();
    const ev = e.nativeEvent;

    if (ev.pointerType === 'touch' && !ev.isPrimary && activePenIdRef.current === null && !panRef.current) {
      // A second finger: drop the mark the first one began and scroll instead.
      activePointerRef.current = null;
      activeStrokeRef.current = null;
      paint();
      beginPan(ev);
      return;
    }

    if (!ev.isPrimary) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;

    if (ev.pointerType === 'pen') {
      activePenIdRef.current = ev.pointerId;
    } else if (ev.pointerType === 'touch' && activePenIdRef.current !== null) {
      return;
    }

    if (inputMode === 'stylus-only' && ev.pointerType === 'touch') {
      beginPan(ev);
      return;
    }

    setStatusMessage(null);
    e.currentTarget.setPointerCapture(ev.pointerId);
    activePointerRef.current = ev.pointerId;

    const pt = getLocalPoint(ev);
    if (tool === 'eraser') {
      eraseAt(pt);
      return;
    }

    setWashedBackup(null);
    activeStrokeRef.current = {
      points: [pt],
      pointerType: ev.pointerType || 'unknown',
    };
    paint();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    const ev = e.nativeEvent;
    const pan = panRef.current;
    if (pan?.id === ev.pointerId) {
      e.preventDefault();
      const dy = pan.y - ev.clientY;
      if (Math.abs(dy) > 4) pan.moved = true;
      if (pan.moved) {
        pan.target.scrollTop += dy;
        pan.y = ev.clientY;
      }
      return;
    }
    if (activePointerRef.current !== ev.pointerId) return;
    e.preventDefault();

    const coalesced = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    const events = coalesced.length > 0 ? coalesced : [ev];

    if (tool === 'eraser') {
      for (const cev of events) eraseAt(getLocalPoint(cev));
      return;
    }

    if (!activeStrokeRef.current) return;
    for (const cev of events) {
      activeStrokeRef.current.points.push(getLocalPoint(cev));
    }
    paint();
  };

  // Normal pointerup commits the active stroke.
  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ev = e.nativeEvent;
    if (panRef.current?.id === ev.pointerId) {
      if (!panRef.current.moved && inputMode === 'stylus-only') {
        setStatusMessage('Stylus only is on. Switch in Settings to draw by finger.');
      }
      panRef.current = null;
      return;
    }
    if (activePenIdRef.current === ev.pointerId) {
      activePenIdRef.current = null;
    }
    if (activePointerRef.current !== ev.pointerId) return;
    activePointerRef.current = null;

    if (tool === 'pen' && activeStrokeRef.current) {
      const done = activeStrokeRef.current;
      activeStrokeRef.current = null;
      commitStrokes([...strokesRef.current, done]);
      paint();
    }
  };

  // pointercancel discards the active in-progress stroke without touching finished strokes.
  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ev = e.nativeEvent;
    if (panRef.current?.id === ev.pointerId) panRef.current = null;
    if (activePenIdRef.current === ev.pointerId) {
      activePenIdRef.current = null;
    }
    if (activePointerRef.current !== ev.pointerId) return;
    activePointerRef.current = null;
    if (activeStrokeRef.current) {
      activeStrokeRef.current = null;
      paint();
    }
  };

  // lostpointercapture after pointerup must NEVER delete or duplicate a finished stroke.
  const handleLostPointerCapture = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ev = e.nativeEvent;
    if (panRef.current?.id === ev.pointerId) panRef.current = null;
    if (activePenIdRef.current === ev.pointerId) {
      activePenIdRef.current = null;
    }
    if (activePointerRef.current === ev.pointerId) {
      activePointerRef.current = null;
      activeStrokeRef.current = null;
      paint();
    }
  };

  const handleUndo = () => {
    if (washedBackup && strokesRef.current.length === 0) {
      commitInk(washedBackup);
      setWashedBackup(null);
      setExtraLines(0);
      paint();
      return;
    }
    if (strokesRef.current.length === 0) return;
    commitStrokes(strokesRef.current.slice(0, -1));
    paint();
  };

  const handleWash = () => {
    if (strokesRef.current.length === 0 && extraLines === 0) return;
    if (strokesRef.current.length > 0) {
      setWashedBackup({
        strokes: strokesRef.current,
        width: sourceW,
        height: ink?.height ?? logicalHeight,
        lineHeight: sourceLineHeight,
      });
    }
    setExtraLines(0);
    commitStrokes([], true);
    paint();
  };

  const stopReplay = () => {
    if (replayRafRef.current !== null) {
      cancelAnimationFrame(replayRafRef.current);
      replayRafRef.current = null;
    }
    setIsReplaying(false);
    paint();
  };

  const startReplay = () => {
    const strokes = strokesRef.current;
    if (strokes.length === 0) return;
    stopReplay();
    setIsReplaying(true);

    const totalPoints = strokes.reduce((sum, s) => sum + s.points.length, 0);
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || totalPoints <= 2) {
      paint();
      setIsReplaying(false);
      return;
    }

    const startTime = performance.now();
    const durationMs = Math.min(3600, Math.max(800, totalPoints * 16));

    const step = (now: number) => {
      const frac = Math.min(1, (now - startTime) / durationMs);
      let remaining = Math.max(1, Math.round(totalPoints * frac));
      let sIdx = 0;
      let pCount = 0;
      for (let i = 0; i < strokes.length; i += 1) {
        if (remaining <= strokes[i].points.length) {
          sIdx = i;
          pCount = remaining;
          break;
        }
        remaining -= strokes[i].points.length;
        sIdx = i;
        pCount = strokes[i].points.length;
      }
      paint({ strokeIdx: sIdx, pointCount: pCount });
      if (frac < 1) {
        replayRafRef.current = requestAnimationFrame(step);
      } else {
        setIsReplaying(false);
        replayRafRef.current = null;
      }
    };

    replayRafRef.current = requestAnimationFrame(step);
  };

  const strokeCount = ink?.strokes.length ?? 0;
  const canUndo = strokeCount > 0 || washedBackup !== null;

  return (
    <div className={`lawh-frame ${hero ? 'is-hero' : ''}`}>
      <div className="lawh-toolbar" role="toolbar" aria-label="Writing tablet tools">
        {!readOnly ? (
          <>
            <div className="lawh-tool-group">
              <button
                type="button"
                className={`tool-btn ${tool === 'pen' ? 'is-active' : ''}`}
                onClick={() => setTool('pen')}
                aria-label="Pen"
                aria-pressed={tool === 'pen'}
                title="Pen"
              >
                <PenLine size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className="tool-label">Pen</span>
              </button>
              <button
                type="button"
                className={`tool-btn ${tool === 'eraser' ? 'is-active' : ''}`}
                onClick={() => setTool('eraser')}
                aria-label="Erase"
                aria-pressed={tool === 'eraser'}
                title="Erase"
              >
                <Eraser size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className="tool-label">Erase</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label={washedBackup && strokeCount === 0 ? 'Undo clear' : 'Undo last stroke'}
                title={washedBackup && strokeCount === 0 ? 'Undo clear' : 'Undo'}
              >
                <RotateCcw size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className="tool-label">Undo</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => setExtraLines((prev) => prev + 1)}
                aria-label="Add another line"
                title="Add line"
              >
                <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className="tool-label">Line</span>
              </button>
            </div>
            <button
              type="button"
              className="tool-btn"
              onClick={handleWash}
              disabled={strokeCount === 0 && extraLines === 0}
              aria-label="Clear the tablet"
              title="Clear the tablet"
            >
              <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="tool-label">Clear</span>
            </button>
          </>
        ) : (
          <>
            <span className="secondary" style={{ fontSize: '0.8125rem', paddingInlineStart: 6 }}>
              Your writing
            </span>
            <div className="lawh-tool-group">
              <button
                type="button"
                className="tool-btn"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                aria-label="Zoom out"
                disabled={zoom <= 0.75}
              >
                <ZoomOut size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="tool-btn tabular"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom"
                style={{ fontSize: '0.75rem', padding: '0 6px' }}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoom in"
                disabled={zoom >= 2.5}
              >
                <ZoomIn size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
              {strokeCount > 0 && (
                <button
                  type="button"
                  className="tool-btn"
                  onClick={isReplaying ? stopReplay : startReplay}
                  aria-label={isReplaying ? 'Stop replay' : 'Replay strokes'}
                >
                  {isReplaying ? (
                    <Square size={15} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Play size={15} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span className="tool-label">{isReplaying ? 'Stop' : 'Replay'}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      <div
        className={`lawh-canvas-wrap ${readOnly ? 'check-zoom-scroll' : ''}`}
        ref={wrapRef}
      >
        <canvas
          ref={canvasRef}
          className={`lawh-canvas ${readOnly ? 'is-readonly' : ''}`}
          style={{
            width: readOnly ? `${displayWidth}px` : '100%',
            height: `${displayHeight}px`,
          }}
          aria-label={label}
          data-testid={readOnly ? 'lawh-replay-canvas' : 'lawh-write-canvas'}
          data-source-width={sourceW}
          data-source-line-height={sourceLineHeight}
          data-scale={scale.toFixed(4)}
          data-ruled-step={ruledLineStep.toFixed(2)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
        />
      </div>

      <div className="lawh-footer">
        <span className="tabular">
          {strokeCount === 0
            ? readOnly
              ? 'No strokes saved'
              : washedBackup
                ? 'Tablet washed - tap Undo to restore'
                : 'Write right to left'
            : `${strokeCount} ${strokeCount === 1 ? 'stroke' : 'strokes'}`}
        </span>
        <span>
          {readOnly
            ? 'Use zoom buttons above'
            : inputMode === 'stylus-only'
              ? 'Stylus only'
              : 'Stylus + finger'}
        </span>
      </div>

      {statusMessage && (
        <div className="notice" role="status" style={{ margin: 8 }}>
          {statusMessage}
        </div>
      )}
    </div>
  );
}
