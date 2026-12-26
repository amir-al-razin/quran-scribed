import { useRef, useState } from 'react';
import type { CornerPoints, LoadedPaperSource } from '../../recognition';

interface PaperCropEditorProps {
  source: LoadedPaperSource;
  busy: boolean;
  onConfirm: (corners: CornerPoints, useOriginal: boolean) => void;
  onCancel: () => void;
}

type HandleKey = keyof CornerPoints;
const HANDLES: Array<{ key: HandleKey; label: string }> = [
  { key: 'topLeft', label: 'Top left corner' },
  { key: 'topRight', label: 'Top right corner' },
  { key: 'bottomRight', label: 'Bottom right corner' },
  { key: 'bottomLeft', label: 'Bottom left corner' },
];

export function PaperCropEditor({
  source,
  busy,
  onConfirm,
  onCancel,
}: PaperCropEditorProps) {
  const [corners, setCorners] = useState<CornerPoints>(source.corners);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragKeyRef = useRef<HandleKey | null>(null);

  const updateHandleFromEvent = (e: React.PointerEvent) => {
    const key = dragKeyRef.current;
    const frame = frameRef.current;
    if (!key || !frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setCorners((prev) => ({
      ...prev,
      [key]: {
        x: Math.round(nx * source.width),
        y: Math.round(ny * source.height),
      },
    }));
  };

  const pct = (pt: { x: number; y: number }) => ({
    x: (pt.x / Math.max(1, source.width)) * 100,
    y: (pt.y / Math.max(1, source.height)) * 100,
  });

  const tl = pct(corners.topLeft);
  const tr = pct(corners.topRight);
  const br = pct(corners.bottomRight);
  const bl = pct(corners.bottomLeft);
  const polyPoints = `${tl.x},${tl.y} ${tr.x},${tr.y} ${br.x},${br.y} ${bl.x},${bl.y}`;

  return (
    <div className="surface stack-sm" role="dialog" aria-label="Adjust paper corners" data-testid="paper-crop-editor">
      <div className="row-between">
        <div>
          <div style={{ fontSize: '0.95rem', fontWeight: 500 }}>
            {source.detected ? 'Check detected corners' : 'Adjust corners if needed'}
          </div>
          <div className="muted" style={{ fontSize: '0.8rem' }}>
            Drag the four handles to match the page edges.
          </div>
        </div>
      </div>

      <div
        ref={frameRef}
        className="crop-stage"
        onPointerMove={updateHandleFromEvent}
        onPointerUp={() => {
          dragKeyRef.current = null;
        }}
        onPointerCancel={() => {
          dragKeyRef.current = null;
        }}
      >
        <img
          src={source.dataUrl}
          alt="Uploaded paper photo for corner adjustment"
          className="crop-stage-img"
          draggable={false}
        />
        <svg
          className="crop-stage-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points={polyPoints}
            fill="rgba(44, 164, 171, 0.12)"
            stroke="#2ca4ab"
            strokeWidth="0.8"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {HANDLES.map(({ key, label }) => {
          const pos = pct(corners[key]);
          return (
            <button
              key={key}
              type="button"
              className="crop-handle"
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              aria-label={label}
              data-testid={`crop-handle-${key}`}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                dragKeyRef.current = key;
              }}
            />
          );
        })}
      </div>

      <div className="row-wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
        <button type="button" className="btn btn-sm btn-quiet" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <div className="row-wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onConfirm(corners, true)}
            disabled={busy}
            data-testid="paper-use-original-btn"
          >
            Use original photo
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onConfirm(corners, false)}
            disabled={busy}
            data-testid="paper-apply-crop-btn"
          >
            {busy ? 'Cleaning...' : 'Straighten and clean'}
          </button>
        </div>
      </div>
    </div>
  );
}
