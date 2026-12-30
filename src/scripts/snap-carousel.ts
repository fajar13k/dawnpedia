/**
 * Shared horizontal scroll-snap carousel controller used by the
 * gallery-page PhotoShowcase.
 *
 * The track is a native `overflow-x: auto` scroller; this only adds:
 * - Prev/Next buttons, live `01 / 12` counter and a progress bar
 * - ←/→/Home/End keyboard stepping while focus is inside `keyRoot`
 * - manual-swipe sync (counter follows the nearest slide)
 * - smooth one-slide moves, instant long jumps (Home/End / multi-slide)
 */

import { pad2 } from '../lib/format';
import { prefersReducedMotion } from './motion';

export interface SnapCarouselOptions {
  /** Element that listens for carousel keyboard shortcuts (wraps the track/controls). */
  keyRoot: HTMLElement;
  /** Horizontal scroll-snap list; its direct element children are the slides. */
  track: HTMLElement;
  prev?: HTMLButtonElement | null;
  next?: HTMLButtonElement | null;
  count?: HTMLElement | null;
  progress?: HTMLElement | null;
  /** Called when the snapped/active slide changes (also once on boot). */
  onChange?: (index: number, total: number) => void;
  /** Called when a slide's activation button is clicked. */
  onActivate?: (index: number, button: HTMLButtonElement) => void;
  /** Selector for the button inside each slide (must carry `data-index`). */
  buttonSelector?: string;
}

export interface SnapCarouselController {
  /** Re-read the slides from the track DOM. `reset` (default true) returns to the first slide. */
  refresh(reset?: boolean): void;
  goTo(index: number): void;
  current(): number;
  total(): number;
}

export function createSnapCarousel(options: SnapCarouselOptions): SnapCarouselController {
  const { keyRoot, track, prev, next, count, progress, onActivate, onChange } = options;
  const buttonSelector = options.buttonSelector ?? '.shot__button[data-index]';

  let slides: HTMLElement[] = [];
  let total = 0;
  let current = 0;
  let notified = -1;
  /* While a programmatic scroll is in flight this holds its destination;
     scroll-sync ignores intermediate positions so the counter never flickers. */
  let scrollTarget: number | null = null;
  let targetTimer = 0;
  let raf = 0;

  const setCurrent = (index: number) => {
    current = index;
    if (count) count.textContent = `${pad2(index + 1)} / ${pad2(total)}`;
    if (progress) progress.style.width = total > 0 ? `${((index + 1) / total) * 100}%` : '0%';
    if (prev) prev.disabled = index <= 0;
    if (next) next.disabled = index >= total - 1;
    if (index !== notified) {
      notified = index;
      onChange?.(index, total);
    }
  };

  const scrollPad = () => Number.parseFloat(getComputedStyle(track).scrollPaddingLeft) || 0;

  /* Scroll position at which `slide` sits at the snap start line */
  const snapLeftFor = (slide: HTMLElement) =>
    slide.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft - scrollPad();

  const syncFromScroll = () => {
    if (total === 0) return;
    if (scrollTarget !== null) {
      if (Math.abs(track.scrollLeft - scrollTarget) > 2) return;
      scrollTarget = null;
      window.clearTimeout(targetTimer);
    }
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    slides.forEach((slide, index) => {
      const distance = Math.abs(snapLeftFor(slide) - track.scrollLeft);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    if (best !== current) setCurrent(best);
  };

  const goTo = (index: number) => {
    if (total === 0) return;
    const clamped = Math.max(0, Math.min(total - 1, index));
    const slide = slides[clamped];
    if (!slide) return;

    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const target = Math.max(0, Math.min(maxScroll, snapLeftFor(slide)));
    const reduceMotion = prefersReducedMotion();
    /* Smooth for one-slide moves; long jumps (Home / End) land instantly so the
       counter and snap position never lag behind a multi-screen animation. */
    const smooth = !reduceMotion && Math.abs(target - track.scrollLeft) <= track.clientWidth * 1.2;

    setCurrent(clamped);
    window.clearTimeout(targetTimer);
    scrollTarget = smooth ? target : null;
    if (smooth) {
      targetTimer = window.setTimeout(() => {
        if (scrollTarget !== null) {
          scrollTarget = null;
          syncFromScroll();
        }
      }, 1400);
    }
    track.scrollTo({ left: target, behavior: smooth ? 'smooth' : 'auto' });
  };

  const refresh = (reset = true) => {
    slides = Array.from(track.children).filter((el): el is HTMLElement => el instanceof HTMLElement);
    total = slides.length;
    scrollTarget = null;
    window.clearTimeout(targetTimer);
    if (reset) {
      track.scrollTo({ left: 0, behavior: 'auto' });
      current = 0;
      notified = -1;
    }
    setCurrent(Math.max(0, Math.min(total - 1, current)));
  };

  track.addEventListener(
    'scroll',
    () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        syncFromScroll();
      });
    },
    { passive: true },
  );

  track.addEventListener('scrollend', () => {
    syncFromScroll();
  });

  /* Guards against duplicate ghost clicks from a single touch tap. */
  let lastNavClick = 0;
  const stepFromButton = (delta: number) => {
    const now = performance.now();
    if (now - lastNavClick < 120) return;
    lastNavClick = now;
    goTo(current + delta);
  };
  prev?.addEventListener('click', () => stepFromButton(-1));
  next?.addEventListener('click', () => stepFromButton(1));

  keyRoot.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goTo(current - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      goTo(current + 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      goTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      goTo(total - 1);
    }
  });

  window.addEventListener('resize', () => {
    if (raf) return;
    raf = window.requestAnimationFrame(() => {
      raf = 0;
      scrollTarget = null;
      window.clearTimeout(targetTimer);
      syncFromScroll();
    });
  });

  if (onActivate) {
    track.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest<HTMLButtonElement>(buttonSelector);
      if (!button || !track.contains(button)) return;
      const index = Number(button.dataset.index);
      if (Number.isInteger(index)) onActivate(index, button);
    });
  }

  refresh(true);

  return {
    refresh,
    goTo,
    current: () => current,
    total: () => total,
  };
}
