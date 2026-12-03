import { useEffect, useRef, useState } from 'react';
import type { Pt } from '../game/types';
import { drawScene, type RenderOpts } from '../game/render';

interface Props extends Omit<RenderOpts, 'tile' | 'now'> {
  maxHeight?: number;
  maxTile?: number;
  onTile?: (p: Pt, kind: 'down' | 'drag' | 'up') => void;
  onHover?: (p: Pt | null) => void;
  className?: string;
}

/** Responsive canvas that redraws every animation frame from the latest props. */
export default function MapCanvas({ maxHeight = 640, maxTile = 56, onTile, onHover, className, ...opts }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(opts);
  latest.current = opts;
  const [tile, setTile] = useState(32);
  const dragging = useRef(false);
  const lastTile = useRef<string>('');

  const { level } = opts;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      const t = Math.floor(Math.min(w / level.width, maxHeight / level.height, maxTile));
      setTile(Math.max(10, t));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [level.width, level.height, maxHeight, maxTile]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = level.width * tile * dpr;
    cv.height = level.height * tile * dpr;
    const ctx = cv.getContext('2d')!;
    let raf = 0;
    const loop = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      try {
        drawScene(ctx, { ...latest.current, tile, now });
      } catch (e) {
        // a half-edited level should never crash the page
        console.error(e);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [tile, level.width, level.height]);

  const toTile = (e: React.PointerEvent): Pt | null => {
    const r = canvas.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * level.width);
    const y = Math.floor(((e.clientY - r.top) / r.height) * level.height);
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) return null;
    return { x, y };
  };

  return (
    <div ref={wrap} className={`map-wrap ${className ?? ''}`}>
      <canvas
        ref={canvas}
        style={{ width: level.width * tile, height: level.height * tile }}
        onPointerDown={(e) => {
          const p = toTile(e);
          if (!p) return;
          dragging.current = true;
          lastTile.current = `${p.x},${p.y}`;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          onTile?.(p, 'down');
        }}
        onPointerMove={(e) => {
          const p = toTile(e);
          onHover?.(p);
          if (dragging.current && p) {
            const k = `${p.x},${p.y}`;
            if (k !== lastTile.current) {
              // walk every tile between the last sample and this one so fast drags leave no gaps
              const [lx, ly] = lastTile.current.split(',').map(Number);
              const steps = Math.max(Math.abs(p.x - lx), Math.abs(p.y - ly));
              let prev = lastTile.current;
              for (let i = 1; i <= steps; i++) {
                const q = { x: Math.round(lx + ((p.x - lx) * i) / steps), y: Math.round(ly + ((p.y - ly) * i) / steps) };
                const qk = `${q.x},${q.y}`;
                if (qk === prev) continue;
                prev = qk;
                onTile?.(q, 'drag');
              }
              lastTile.current = k;
            }
          }
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          const p = toTile(e);
          if (p) onTile?.(p, 'up');
        }}
        onPointerLeave={() => onHover?.(null)}
      />
    </div>
  );
}
