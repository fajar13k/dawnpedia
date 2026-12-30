/**
 * Homepage 2D grid controller (works with Astro ClientRouter).
 *
 * - The homepage `.reel` lives inside a persisted `.home-reel-host` so the live
 *   grid stays mounted (paused + hidden) while a gallery page is open and
 *   resumes at the same offset on return — no reload, no loader.
 * - First load preloads the 27 cover images behind the preload bar (bar + % +
 *   skeleton cards) so the plane appears with real photos. If the covers are
 *   already in the browser cache the preload resolves immediately and the bar
 *   is never shown.
 * - No auto-motion: the grid only moves on drag / wheel / trackpad / touch /
 *   keyboard / HUD Prev-Next. Activating a cover plays the fullscreen cover
 *   zoom and navigates with Astro's client router to `/gallery/<slug>/`.
 * - Reduced motion or no JS: the server-rendered static grid of 27 real links
 *   stays as-is (normal page scroll, native navigation).
 */
import { navigate } from 'astro:transitions/client';
import { consumeReturnGallery, markFromHome, playCollapseTransition, playExpandTransition } from './page-transition';
import { createGridScene, type GridScene } from './grid-scene';
import { pad2 } from '../lib/format';
import { prefersReducedMotion } from './motion';
import type { ReelGallery } from '../lib/types';

interface ReelController {
  root: HTMLElement;
  scene: GridScene | null;
  live: boolean;
  booting: boolean;
  transitioning: boolean;
  activeIndex: number;
}

/** Wait this long before showing the preload bar: cached covers never flash it. */
const LOADER_DELAY = 120;
/** Give up waiting for slow/broken covers and reveal the grid anyway. */
const PRELOAD_TIMEOUT = 12000;

const controllers = new Map<HTMLElement, ReelController>();

function parseGalleries(raw: string | null | undefined): ReelGallery[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReelGallery[]) : [];
  } catch {
    return [];
  }
}

function leaveHome(controller: ReelController): void {
  if (controller.live && controller.scene) controller.scene.pause();
}

/** Gallery → home: the cover clone shrinks back into its grid tile while the
 *  brand/HUD stay hidden, then the grid chrome fades in. Falls back to a soft
 *  grid fade if the returned tile is outside the viewport (or reduced motion). */
async function playReturnTransition(controller: ReelController): Promise<void> {
  const { root } = controller;
  const tile = root.querySelector<HTMLElement>('.reel-tile.is-active');
  const link = tile?.querySelector<HTMLAnchorElement>('a.reel-card') ?? null;
  const img = link?.querySelector<HTMLImageElement>('.reel-card__img') ?? null;
  const cover = img ? img.currentSrc || img.src : '';
  if (!tile || !link || !cover || prefersReducedMotion()) {
    root.classList.remove('is-returning');
    return;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = link.getBoundingClientRect();
  const visible = rect.right > 8 && rect.bottom > 8 && rect.left < vw - 8 && rect.top < vh - 8;

  if (!visible) {
    root.classList.add('is-return-fade');
    window.setTimeout(() => root.classList.remove('is-returning', 'is-return-fade'), 620);
    return;
  }

  const radius = Number.parseFloat(getComputedStyle(link).borderTopLeftRadius) || 0;
  tile.classList.add('is-arriving');
  await playCollapseTransition(
    cover,
    { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    560,
    radius,
  );
  tile.classList.remove('is-arriving');
  root.classList.remove('is-returning');
}

function enterHome(controller: ReelController): void {
  const { root } = controller;
  /* Only a persisted live grid that we zoomed away from plays the return zoom. */
  const returning = controller.live && root.classList.contains('is-transitioning');
  root.classList.remove('is-transitioning');
  controller.transitioning = false;
  if (!controller.live || !controller.scene) return;
  if (!returning) {
    controller.scene.resume();
    return;
  }
  /* Keep the brand/HUD hidden from the very first style pass after the swap
     (before any layout read) so they never flash visible before fading in. */
  root.classList.add('is-returning');
  consumeReturnGallery();
  controller.scene.resume();
  void playReturnTransition(controller);
}

/** Called on initial load and on Astro ClientRouter's `astro:page-load`. */
export function bootReelPage(): void {
  document.querySelectorAll<HTMLElement>('[data-reel]').forEach((root) => {
    let controller = controllers.get(root);
    if (!controller) {
      controller = {
        root,
        scene: null,
        live: false,
        booting: false,
        transitioning: false,
        activeIndex: 0,
      };
      controllers.set(root, controller);
      void initReel(root, controller);
    }
  });

  const onHome = window.location.pathname === '/';
  controllers.forEach((controller, root) => {
    if (!root.isConnected) {
      controllers.delete(root);
      return;
    }
    if (onHome) enterHome(controller);
    else leaveHome(controller);
  });
}

/** Preload every cover through the browser cache, reporting 0–1 progress. */
function preloadImages(urls: string[], onProgress: (progress: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const total = urls.length;
    if (total === 0) {
      resolve();
      return;
    }
    let settled = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      resolve();
    };
    const tick = () => {
      settled += 1;
      onProgress(Math.min(1, settled / total));
      if (settled >= total) finish();
    };
    const timer = window.setTimeout(finish, PRELOAD_TIMEOUT);
    urls.forEach((url) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = tick;
      img.onerror = tick;
      img.src = url;
    });
  });
}

async function initReel(root: HTMLElement, controller: ReelController): Promise<void> {
  const dataEl = root.querySelector<HTMLScriptElement>('[data-reel-galleries]');
  const galleries = parseGalleries(dataEl?.textContent);
  const count = galleries.length;
  if (count === 0) return;

  const stage = root.querySelector<HTMLElement>('[data-reel-stage]');
  const grid = root.querySelector<HTMLElement>('[data-reel-grid]');
  const titleEl = root.querySelector<HTMLElement>('[data-reel-title]');
  const tagEl = root.querySelector<HTMLElement>('[data-reel-tag]');
  const countEl = root.querySelector<HTMLElement>('[data-reel-count]');
  const statusEl = root.querySelector<HTMLElement>('[data-reel-status]');
  const loaderFill = root.querySelector<HTMLElement>('[data-reel-loader-fill]');
  const loaderPct = root.querySelector<HTMLElement>('[data-reel-loader-pct]');
  const prevBtn = root.querySelector<HTMLButtonElement>('[data-reel-prev]');
  const nextBtn = root.querySelector<HTMLButtonElement>('[data-reel-next]');
  if (!stage || !grid) return;

  /* A fresh homepage load after a direct gallery visit reopens on that cover
     (persisted returns already hold their selection). Consume once per boot. */
  const returnSlug = consumeReturnGallery();
  const returnIndex = returnSlug ? galleries.findIndex((gallery) => gallery.id === returnSlug) : -1;

  const goToUrl = (url: string) => {
    void navigate(url).catch(() => {
      window.location.assign(url);
    });
  };

  const updateHud = (index: number, announce = true) => {
    controller.activeIndex = ((index % count) + count) % count;
    const gallery = galleries[controller.activeIndex]!;
    if (titleEl) titleEl.textContent = gallery.title;
    if (tagEl) tagEl.textContent = gallery.tag;
    if (countEl) countEl.textContent = `${pad2(controller.activeIndex + 1)} / ${pad2(count)}`;
    if (statusEl && announce) {
      statusEl.textContent = `Project ${controller.activeIndex + 1} of ${count}: ${gallery.title}. ${gallery.tag}`;
    }
  };

  const openGallery = (index: number, link: HTMLAnchorElement) => {
    if (controller.transitioning) return;
    const gallery = galleries[((index % count) + count) % count];
    if (!gallery) return;
    const url = `/gallery/${gallery.id}/`;
    if (!controller.live || prefersReducedMotion()) {
      markFromHome(gallery.id);
      goToUrl(url);
      return;
    }
    controller.transitioning = true;
    root.classList.add('is-transitioning');
    const rect = link.getBoundingClientRect();
    const radius = Number.parseFloat(getComputedStyle(link).borderTopLeftRadius) || 0;
    void playExpandTransition(
      gallery.coverImage,
      { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      560,
      radius,
    ).then(() => {
      markFromHome(gallery.id);
      goToUrl(url);
    });
  };

  updateHud(0, false);

  /* Reduced motion: keep the static SSR grid of real links, HUD stays hidden. */
  if (prefersReducedMotion()) return;

  /* ---- Enhance to the 2D plane: preload covers behind the preload bar ---- */
  controller.booting = true;
  root.classList.add('is-booting');

  const loaderTimer = window.setTimeout(() => {
    if (!controller.booting) return;
    root.classList.add('is-loading');
  }, LOADER_DELAY);

  const setProgress = (progress: number) => {
    const percent = Math.round(Math.max(0, Math.min(1, progress)) * 100);
    if (loaderFill) loaderFill.style.width = `${percent}%`;
    if (loaderPct) loaderPct.textContent = `${percent}%`;
  };

  try {
    await preloadImages(
      galleries.map((gallery) => gallery.coverImage),
      setProgress,
    );
    window.clearTimeout(loaderTimer);

    const scene = createGridScene({
      root,
      stage,
      grid,
      galleries,
      initialGallery: returnIndex >= 0 ? returnIndex : null,
      onChange: (index, announce) => updateHud(index, announce),
      onOpen: (index, link) => openGallery(index, link),
      onHover: (index) => {
        if (index >= 0) updateHud(index, false);
      },
    });
    controller.scene = scene;
    controller.live = true;
    controller.booting = false;
    root.classList.remove('is-booting', 'is-loading');
    root.classList.add('is-live');
    scene.start();

    /* HUD Prev/Next step the active cover (debounced against ghost taps). */
    let lastHudClick = 0;
    const stepFromHud = (delta: number) => {
      const now = performance.now();
      if (now - lastHudClick < 120) return;
      lastHudClick = now;
      controller.scene?.selectGallery(controller.activeIndex + delta, { announce: true });
    };
    prevBtn?.addEventListener('click', () => stepFromHud(-1));
    nextBtn?.addEventListener('click', () => stepFromHud(1));

    /* Warm the gallery pages so the router swap after the zoom is instant. */
    window.setTimeout(() => {
      galleries.forEach((gallery) => {
        if (document.querySelector(`link[rel="prefetch"][href="/gallery/${gallery.id}/"]`)) return;
        const link = document.createElement('link');
        link.rel = 'prefetch';
        link.href = `/gallery/${gallery.id}/`;
        document.head.append(link);
      });
    }, 900);

    if (window.location.pathname !== '/') scene.pause();
  } catch {
    window.clearTimeout(loaderTimer);
    controller.booting = false;
    root.classList.remove('is-booting', 'is-loading');
    /* The static SSR grid of real links remains fully usable. */
  }
}

/* Pause the grid loop while a gallery page is being swapped in. */
document.addEventListener('astro:before-swap', (event) => {
  const to = (event as Event & { to?: URL }).to;
  if (!to || to.pathname === '/') return;
  controllers.forEach((controller) => leaveHome(controller));
});

/* Resume / pause immediately after the DOM swap (before delayed page-load work). */
document.addEventListener('astro:after-swap', () => {
  const onHome = window.location.pathname === '/';
  controllers.forEach((controller, root) => {
    if (!root.isConnected) {
      controllers.delete(root);
      return;
    }
    if (onHome) enterHome(controller);
    else leaveHome(controller);
  });
});

window.addEventListener('pageshow', (event) => {
  if (event.persisted) consumeReturnGallery();
});
