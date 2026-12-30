/**
 * Shared transition helpers between the homepage and gallery pages:
 * - session flags for the cover settle-in animation and return-gallery memory
 * - DOM cover-zoom used by static fallback cards (`playExpandTransition`)
 * The live WebGL forward/reverse morph lives in `reel-scene.ts`
 * (`scene.expand()` / `scene.collapse()`), driven by Astro's ClientRouter.
 */

export interface TransitionRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

import { prefersReducedMotion } from './motion';

export { prefersReducedMotion } from './motion';

const FROM_HOME_KEY = 'dawnpedia:from-home';
const RETURN_SLUG_KEY = 'dawnpedia:return-slug';

export function supportsZoomAnimation(): boolean {
  return typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

export function markFromHome(slug?: string): void {
  try {
    sessionStorage.setItem(FROM_HOME_KEY, '1');
    void slug;
  } catch {
    /* ignore */
  }
}

export function consumeFromHome(): boolean {
  try {
    const value = sessionStorage.getItem(FROM_HOME_KEY) === '1';
    sessionStorage.removeItem(FROM_HOME_KEY);
    return value;
  } catch {
    return false;
  }
}

export function rememberReturnGallery(slug: string): void {
  try {
    sessionStorage.setItem(RETURN_SLUG_KEY, slug);
  } catch {
    /* ignore */
  }
}

export function consumeReturnGallery(): string | null {
  try {
    const value = sessionStorage.getItem(RETURN_SLUG_KEY);
    sessionStorage.removeItem(RETURN_SLUG_KEY);
    return value;
  } catch {
    return null;
  }
}

/** Cover cards: DOM cover zoom from the card rect to fullscreen.
 *  `startRadius` lets the clone start with the source card's own corner radius. */
export function playExpandTransition(
  cover: string,
  from: TransitionRect,
  duration = 560,
  startRadius?: number,
): Promise<void> {
  if (!supportsZoomAnimation() || prefersReducedMotion()) return Promise.resolve();
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'page-transition';
    wrap.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.src = cover;
    img.alt = '';
    img.draggable = false;
    wrap.append(img);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const radius = startRadius ?? Math.min(20, from.width * 0.045);
    wrap.style.left = `${from.left}px`;
    wrap.style.top = `${from.top}px`;
    wrap.style.width = `${from.width}px`;
    wrap.style.height = `${from.height}px`;
    wrap.style.borderRadius = `${radius}px`;
    document.body.append(wrap);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      resolve();
    };

    const anim = wrap.animate(
      [
        {
          left: `${from.left}px`,
          top: `${from.top}px`,
          width: `${from.width}px`,
          height: `${from.height}px`,
          borderRadius: `${radius}px`,
        },
        { left: '0px', top: '0px', width: `${vw}px`, height: `${vh}px`, borderRadius: '0px' },
      ],
      { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.addEventListener('finish', finish, { once: true });
    anim.addEventListener('cancel', finish, { once: true });
    window.setTimeout(finish, duration + 120);
  });
}

/** Reverse cover zoom (gallery → home): a fullscreen clone shrinks into the
 *  active grid tile's rect and corner radius, then removes itself. */
export function playCollapseTransition(
  cover: string,
  toRect: TransitionRect,
  duration = 560,
  endRadius = 0,
): Promise<void> {
  if (!supportsZoomAnimation() || prefersReducedMotion()) return Promise.resolve();
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'page-transition';
    wrap.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.src = cover;
    img.alt = '';
    img.draggable = false;
    wrap.append(img);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    wrap.style.left = '0px';
    wrap.style.top = '0px';
    wrap.style.width = `${vw}px`;
    wrap.style.height = `${vh}px`;
    wrap.style.borderRadius = '0px';
    document.body.append(wrap);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      wrap.remove();
      resolve();
    };

    const anim = wrap.animate(
      [
        { left: '0px', top: '0px', width: `${vw}px`, height: `${vh}px`, borderRadius: '0px' },
        {
          left: `${toRect.left}px`,
          top: `${toRect.top}px`,
          width: `${toRect.width}px`,
          height: `${toRect.height}px`,
          borderRadius: `${endRadius}px`,
        },
      ],
      { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.addEventListener('finish', finish, { once: true });
    anim.addEventListener('cancel', finish, { once: true });
    window.setTimeout(finish, duration + 120);
  });
}
