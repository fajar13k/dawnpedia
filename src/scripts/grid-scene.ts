/**
 * Homepage 2D infinite cover grid (DOM/CSS transforms, no WebGL).
 *
 * - The 27 SSR `.reel-tile` cards are laid out on a wrapping cols × rows lattice
 *   (17:9-free: 16:9 tiles, desktop 500px wide / mobile 260px wide). Extra slots
 *   are clones of existing cards so a torus of tiles always covers the viewport.
 * - User-driven panning: pointer drag (mouse/touch/pen) with soft inertia,
 *   trackpad/wheel in both axes, no auto-motion.
 * - Tap/click a card → `onOpen(galleryIndex, link)`; drags (> 6px) never open.
 * - Keyboard (on the focusable stage): arrow keys move the active tile through
 *   the lattice (wrapping rows/cols) and glide it to centre, Home/End jump to
 *   the first/last cover, Enter/Space opens the active cover.
 * - `selectGallery` is used by the HUD Prev/Next and by the return-gallery slug.
 */
import type { ReelGallery } from '../lib/types';

export interface GridSceneOptions {
  root: HTMLElement;
  stage: HTMLElement;
  grid: HTMLElement;
  galleries: ReelGallery[];
  /** Gallery index to centre instantly on start (returning from a gallery page). */
  initialGallery?: number | null;
  /** Snapped/active cover changed (keyboard, HUD, click before opening). */
  onChange?: (galleryIndex: number, announce: boolean) => void;
  /** A card was activated (click/tap/Enter) — caller plays the zoom + navigate. */
  onOpen?: (galleryIndex: number, link: HTMLAnchorElement) => void;
  /** Pointer hovered a card (gallery index) or left the grid (-1). */
  onHover?: (galleryIndex: number) => void;
}

export interface SelectOptions {
  instant?: boolean;
  announce?: boolean;
}

export interface GridScene {
  start(): void;
  pause(): void;
  resume(): void;
  dispose(): void;
  selectGallery(index: number, opts?: SelectOptions): void;
  getActiveGallery(): number;
}

interface Tile {
  el: HTMLElement;
  col: number;
  row: number;
  index: number;
}

const TILE_RATIO = 9 / 16;
const NARROW_MAX = 768;
const DRAG_THRESHOLD = 6;
const GLIDE = 0.16;
const WHEEL_SENSITIVITY = 1;
const INERTIA = 260;

const mod = (n: number, m: number): number => ((n % m) + m) % m;

export function createGridScene(options: GridSceneOptions): GridScene {
  const { root, stage, grid, onChange, onOpen, onHover } = options;
  const count = Math.max(1, options.galleries.length);
  const originals = Array.from(grid.querySelectorAll<HTMLElement>('[data-reel-tile]'));
  const clones: HTMLElement[] = [];
  const abort = new AbortController();
  const { signal } = abort;

  let cols = 0;
  let rows = 0;
  let tileW = 0;
  let tileH = 0;
  let gap = 0;
  let stepX = 0;
  let stepY = 0;
  let planeW = 0;
  let planeH = 0;
  let vw = 1;
  let vh = 1;
  let tiles: Tile[] = [];
  let activeSlot = 0;
  let activeGallery = mod(options.initialGallery ?? 0, count);

  let offsetX = 0;
  let offsetY = 0;
  let targetX = 0;
  let targetY = 0;

  let raf = 0;
  let resizeRaf = 0;
  let settled = true;
  let started = false;
  let paused = false;
  let disposed = false;

  let dragging = false;
  let captured = false;
  let suppressClick = false;
  let suppressTimer = 0;
  let activePointer: number | null = null;
  let pointerStartX = 0;
  let pointerStartY = 0;
  let startOffsetX = 0;
  let startOffsetY = 0;
  let moved = 0;
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let velX = 0;
  let velY = 0;
  let hovered = -1;

  /* ---------------- geometry ---------------- */

  const measure = () => {
    vw = Math.max(1, window.innerWidth);
    vh = Math.max(1, window.innerHeight);
    const narrow = vw <= NARROW_MAX;
    tileW = narrow ? 260 : 500;
    gap = narrow ? 24 : 80;
    tileH = Math.round(tileW * TILE_RATIO * 100) / 100;
    stepX = tileW + gap;
    stepY = tileH + gap;
    /* Enough columns/rows that the wrapped lattice always covers the viewport,
       and enough slots on the torus to hold every gallery (repeats via clones). */
    const minCols = Math.ceil(vw / stepX) + 1;
    const minRows = Math.ceil(vh / stepY) + 1;
    cols = Math.max(minCols, Math.round(Math.sqrt(count * (vw / vh))));
    rows = Math.max(minRows, Math.ceil(count / cols));
    planeW = cols * stepX;
    planeH = rows * stepY;
  };

  const applySize = () => {
    root.style.setProperty('--tile-w', `${tileW}px`);
    root.style.setProperty('--tile-h', `${tileH}px`);
  };

  const rebuild = () => {
    const total = cols * rows;
    while (originals.length + clones.length > total) {
      const extra = clones.pop();
      if (!extra) break;
      extra.remove();
    }
    while (originals.length + clones.length < total) {
      const slot = originals.length + clones.length;
      const source = originals[slot % count]!;
      const clone = source.cloneNode(true) as HTMLElement;
      clone.classList.add('reel-tile--clone');
      clone.setAttribute('aria-hidden', 'true');
      clone.querySelector<HTMLAnchorElement>('a.reel-card')?.setAttribute('tabindex', '-1');
      grid.append(clone);
      clones.push(clone);
    }
    const all = [...originals, ...clones].slice(0, total);
    tiles = all.map((el, slot) => ({ el, col: slot % cols, row: Math.floor(slot / cols), index: slot % count }));

    /* Keep the active cover selected on the nearest tile after a rebuild. */
    const previous = activeSlot;
    let best = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    tiles.forEach((tile, slot) => {
      if (tile.index !== activeGallery) return;
      const dist = Math.abs(slot - previous);
      if (dist < bestDist) {
        bestDist = dist;
        best = slot;
      }
    });
    tiles.forEach((tile) => tile.el.classList.remove('is-active'));
    activeSlot = best >= 0 ? best : 0;
    tiles[activeSlot]?.el.classList.add('is-active');
  };

  const render = () => {
    for (const tile of tiles) {
      const x = mod(tile.col * stepX + offsetX + tileW, planeW) - tileW;
      const y = mod(tile.row * stepY + offsetY + tileH, planeH) - tileH;
      tile.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      /* Collection parallax (demo-style): every tile's cover image shifts toward
         the viewport centre in proportion to its distance from it (−1…1 per axis,
         rendered by CSS as up to ±60px horizontally / ±44px vertically). */
      /* Clamped to ±1 so off-screen/edge tiles saturate at ±60px / ±44px and
         the oversized photo always still covers its tile. */
      const px = Math.max(-1, Math.min(1, ((vw / 2 - (x + tileW / 2)) / vw) * 2));
      const py = Math.max(-1, Math.min(1, ((vh / 2 - (y + tileH / 2)) / vh) * 2));
      tile.el.style.setProperty('--px', px.toFixed(3));
      tile.el.style.setProperty('--py', py.toFixed(3));
    }
  };

  /* ---------------- selection + camera ---------------- */

  const setActiveSlot = (slot: number, announce: boolean) => {
    if (tiles.length === 0) return;
    const next = mod(slot, tiles.length);
    if (next !== activeSlot) tiles[activeSlot]?.el.classList.remove('is-active');
    activeSlot = next;
    const tile = tiles[next]!;
    tile.el.classList.add('is-active');
    activeGallery = tile.index;
    onChange?.(activeGallery, announce);
  };

  /** Glide (or jump) the camera so `slot` sits in the middle of the viewport. */
  const focusSlot = (slot: number, instant: boolean) => {
    const tile = tiles[slot];
    if (!tile) return;
    const rawX = (vw - tileW) / 2 - tile.col * stepX;
    const rawY = (vh - tileH) / 2 - tile.row * stepY;
    targetX = rawX + Math.round((offsetX - rawX) / planeW) * planeW;
    targetY = rawY + Math.round((offsetY - rawY) / planeH) * planeH;
    if (instant) {
      offsetX = targetX;
      offsetY = targetY;
      render();
    } else {
      wake();
    }
  };

  /** After a pan settles, the cover nearest the viewport centre becomes the
      active one (silently) so the HUD / Enter always reflect what is in focus. */
  const syncActiveToCentre = () => {
    if (tiles.length === 0) return;
    let best = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    tiles.forEach((tile, slot) => {
      const x = mod(tile.col * stepX + offsetX + tileW, planeW) - tileW + tileW / 2;
      const y = mod(tile.row * stepY + offsetY + tileH, planeH) - tileH + tileH / 2;
      const dx = x - vw / 2;
      const dy = y - vh / 2;
      const d = dx * dx + dy * dy;
      if (d < bestDist) {
        bestDist = d;
        best = slot;
      }
    });
    if (best >= 0 && best !== activeSlot) setActiveSlot(best, false);
  };

  const latticeDistance = (a: Tile, b: Tile) => {
    const dc = Math.abs(a.col - b.col);
    const dr = Math.abs(a.row - b.row);
    const dx = Math.min(dc, cols - dc);
    const dy = Math.min(dr, rows - dr);
    return dx * dx + dy * dy;
  };

  const selectGallery = (index: number, opts: SelectOptions = {}) => {
    if (!started || disposed || tiles.length === 0) return;
    const gallery = mod(index, count);
    const from = tiles[activeSlot];
    let best = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    tiles.forEach((tile, slot) => {
      if (tile.index !== gallery) return;
      const dist = from ? latticeDistance(from, tile) : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = slot;
      }
    });
    if (best < 0) return;
    setActiveSlot(best, opts.announce ?? true);
    focusSlot(best, opts.instant ?? false);
  };

  const openSlot = (slot: number) => {
    const tile = tiles[slot];
    if (!tile) return;
    const link = tile.el.querySelector<HTMLAnchorElement>('a.reel-card');
    if (!link) return;
    setActiveSlot(slot, false);
    settled = true;
    onOpen?.(activeGallery, link);
  };

  /* ---------------- animation loop ---------------- */

  const tick = () => {
    raf = 0;
    if (!started || paused || disposed) return;
    if (!dragging) {
      const dx = targetX - offsetX;
      const dy = targetY - offsetY;
      if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08) {
        offsetX += dx * GLIDE;
        offsetY += dy * GLIDE;
        render();
      } else if (dx !== 0 || dy !== 0) {
        offsetX = targetX;
        offsetY = targetY;
        render();
      }
    }
    const moving = dragging || Math.abs(targetX - offsetX) > 0.08 || Math.abs(targetY - offsetY) > 0.08;
    if (moving) {
      settled = false;
      raf = window.requestAnimationFrame(tick);
    } else if (!settled) {
      /* Motion finished: the cover nearest the centre becomes active. */
      settled = true;
      syncActiveToCentre();
    }
  };

  const wake = () => {
    if (!raf && started && !paused && !disposed) raf = window.requestAnimationFrame(tick);
  };

  /* ---------------- panning + hover ---------------- */

  stage.addEventListener(
    'pointerdown',
    (event) => {
      if (!started || paused || disposed) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.pointerType !== 'mouse' && !event.isPrimary) return;
      window.clearTimeout(suppressTimer);
      suppressClick = false;
      settled = false;
      dragging = true;
      activePointer = event.pointerId;
      pointerStartX = event.clientX;
      pointerStartY = event.clientY;
      startOffsetX = offsetX;
      startOffsetY = offsetY;
      targetX = offsetX;
      targetY = offsetY;
      moved = 0;
      velX = 0;
      velY = 0;
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = event.timeStamp || performance.now();
      stage.classList.add('is-dragging');
      captured = false;
      wake();
    },
    { signal },
  );

  stage.addEventListener(
    'pointermove',
    (event) => {
      if (!started || paused || disposed) return;
      if (dragging && event.pointerId === activePointer) {
        const dx = event.clientX - pointerStartX;
        const dy = event.clientY - pointerStartY;
        moved = Math.max(moved, Math.hypot(dx, dy));
        /* Capture only once a real drag starts, so a plain click still targets
           its card (pointer capture would retarget the click to the stage). */
        if (!captured && moved > DRAG_THRESHOLD) {
          captured = true;
          try {
            stage.setPointerCapture(event.pointerId);
          } catch {
            /* capture can fail if the pointer already ended */
          }
        }
        offsetX = startOffsetX + dx;
        offsetY = startOffsetY + dy;
        targetX = offsetX;
        targetY = offsetY;
        const now = event.timeStamp || performance.now();
        const dt = now - lastT;
        if (dt > 0) {
          velX = velX * 0.55 + ((event.clientX - lastX) / dt) * 0.45;
          velY = velY * 0.55 + ((event.clientY - lastY) / dt) * 0.45;
          lastX = event.clientX;
          lastY = event.clientY;
          lastT = now;
        }
        render();
        return;
      }
      if (event.pointerType === 'mouse') {
        const el = event.target instanceof Element ? event.target.closest<HTMLElement>('a.reel-card') : null;
        const raw = el ? Number(el.dataset.index) : -1;
        const next = Number.isInteger(raw) && raw >= 0 ? raw % count : -1;
        if (next !== hovered) {
          hovered = next;
          onHover?.(next);
        }
      }
    },
    { signal },
  );

  const endDrag = (event: PointerEvent, allowInertia: boolean) => {
    if (!dragging || event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
    stage.classList.remove('is-dragging');
    if (captured) {
      captured = false;
      try {
        stage.releasePointerCapture(event.pointerId);
      } catch {
        /* already released */
      }
    }
    if (moved > DRAG_THRESHOLD) {
      suppressClick = true;
      window.clearTimeout(suppressTimer);
      suppressTimer = window.setTimeout(() => {
        suppressClick = false;
      }, 60);
      if (allowInertia) {
        const clamp = (value: number) => Math.max(-1400, Math.min(1400, value));
        targetX = offsetX + clamp(velX * INERTIA);
        targetY = offsetY + clamp(velY * INERTIA);
        wake();
      } else {
        targetX = offsetX;
        targetY = offsetY;
      }
    } else {
      targetX = offsetX;
      targetY = offsetY;
    }
  };

  stage.addEventListener('pointerup', (event) => endDrag(event, true), { signal });
  stage.addEventListener('pointercancel', (event) => endDrag(event, false), { signal });
  stage.addEventListener(
    'pointerleave',
    () => {
      if (!dragging && hovered !== -1) {
        hovered = -1;
        onHover?.(-1);
      }
    },
    { signal },
  );

  stage.addEventListener(
    'wheel',
    (event) => {
      if (!started || paused || disposed) return;
      if (event.ctrlKey) return;
      event.preventDefault();
      let dx = event.deltaX;
      let dy = event.deltaY;
      if (event.deltaMode === 1) {
        dx *= 16;
        dy *= 16;
      } else if (event.deltaMode === 2) {
        dx *= vw;
        dy *= vh;
      }
      targetX -= dx * WHEEL_SENSITIVITY;
      targetY -= dy * WHEEL_SENSITIVITY;
      wake();
    },
    { passive: false, signal },
  );

  /* ---------------- click / keyboard ---------------- */

  grid.addEventListener(
    'click',
    (event) => {
      if (!started || paused || disposed) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a.reel-card') : null;
      if (!link || !grid.contains(link)) return;
      if (suppressClick) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick = false;
        return;
      }
      /* Modifier clicks / middle click keep the browser's native new-tab behaviour. */
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      const li = link.closest<HTMLElement>('[data-reel-tile]');
      const slot = tiles.findIndex((tile) => tile.el === li);
      if (slot >= 0) setActiveSlot(slot, false);
      /* Keep the clicked cover active (don't let the settle sync override it). */
      settled = true;
      const raw = Number(link.dataset.index);
      const gallery = Number.isInteger(raw) ? mod(raw, count) : activeGallery;
      onOpen?.(gallery, link);
    },
    { signal },
  );

  stage.addEventListener(
    'keydown',
    (event) => {
      if (!started || paused || disposed) return;
      const tile = tiles[activeSlot];
      if (!tile) return;
      switch (event.key) {
        case 'ArrowLeft':
        case 'ArrowRight':
        case 'ArrowUp':
        case 'ArrowDown': {
          event.preventDefault();
          let col = tile.col;
          let row = tile.row;
          if (event.key === 'ArrowLeft') col = mod(col - 1, cols);
          else if (event.key === 'ArrowRight') col = mod(col + 1, cols);
          else if (event.key === 'ArrowUp') row = mod(row - 1, rows);
          else row = mod(row + 1, rows);
          const slot = row * cols + col;
          setActiveSlot(slot, true);
          focusSlot(slot, false);
          break;
        }
        case 'Home':
          event.preventDefault();
          selectGallery(0, { announce: true });
          break;
        case 'End':
          event.preventDefault();
          selectGallery(count - 1, { announce: true });
          break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          openSlot(activeSlot);
          break;
        default:
          break;
      }
    },
    { signal },
  );

  /* ---------------- resize ---------------- */

  window.addEventListener(
    'resize',
    () => {
      if (!started || disposed || resizeRaf) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0;
        if (paused || disposed) return;
        measure();
        applySize();
        rebuild();
        render();
      });
    },
    { signal },
  );

  /* ---------------- lifecycle ---------------- */

  const start = () => {
    if (started || disposed) return;
    started = true;
    measure();
    applySize();
    rebuild();

    stage.tabIndex = 0;
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-roledescription', 'gallery grid');
    stage.setAttribute('aria-label', 'Dawnpedia gallery grid');
    const hint = root.querySelector<HTMLElement>('[data-reel-hint]');
    if (hint?.id) stage.setAttribute('aria-describedby', hint.id);
    /* Keyboard users drive the plane through the stage (arrows/Enter); cards
       stay focusable in the static no-JS / reduced-motion grid instead. */
    grid.querySelectorAll<HTMLAnchorElement>('a.reel-card').forEach((link) => link.setAttribute('tabindex', '-1'));

    if (options.initialGallery != null) {
      selectGallery(activeGallery, { instant: true, announce: false });
    } else {
      offsetX = 0;
      offsetY = 0;
      targetX = 0;
      targetY = 0;
      render();
      setActiveSlot(0, false);
    }
    wake();
  };

  const pause = () => {
    paused = true;
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
    if (dragging) {
      dragging = false;
      activePointer = null;
      stage.classList.remove('is-dragging');
    }
  };

  const resume = () => {
    if (disposed || !started) return;
    paused = false;
    if (window.innerWidth !== vw || window.innerHeight !== vh) {
      measure();
      applySize();
      rebuild();
      render();
    }
    wake();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    abort.abort();
    if (raf) window.cancelAnimationFrame(raf);
    if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
    window.clearTimeout(suppressTimer);
    raf = 0;
    resizeRaf = 0;
    tiles.forEach((tile) => tile.el.classList.remove('is-active'));
    clones.forEach((clone) => clone.remove());
    clones.length = 0;
    tiles = [];
    stage.removeAttribute('tabindex');
    stage.removeAttribute('role');
    stage.removeAttribute('aria-roledescription');
    stage.removeAttribute('aria-label');
    stage.removeAttribute('aria-describedby');
    stage.classList.remove('is-dragging');
    grid.querySelectorAll<HTMLAnchorElement>('a.reel-card').forEach((link) => link.removeAttribute('tabindex'));
    originals.forEach((el) => {
      el.style.transform = '';
      el.style.removeProperty('--px');
      el.style.removeProperty('--py');
    });
    root.style.removeProperty('--tile-w');
    root.style.removeProperty('--tile-h');
  };

  return {
    start,
    pause,
    resume,
    dispose,
    selectGallery,
    getActiveGallery: () => activeGallery,
  };
}
