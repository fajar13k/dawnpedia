/**
 * Homepage reel controller (works with Astro ClientRouter).
 *
 * - The homepage `.reel` lives inside a persisted `.home-reel-host` so the live
 *   WebGL marquee scene stays mounted (paused + hidden) while a gallery page is
 *   open and resumes instantly on return — no reload, no loader.
 * - Three curved rows auto-drift (rows 1 & 3 left→right, row 2 right→left; one
 *   row on phones). Motion pauses on hover/focus and via the Pause button.
 * - Selecting a cover plays the reference shader morph (`scene.expand`) and
 *   navigates with Astro's client router; returning plays `scene.collapse()`.
 */
import { navigate } from 'astro:transitions/client';
import {
  consumeReturnGallery,
  markFromHome,
  playExpandTransition,
  prefersReducedMotion,
  supportsZoomAnimation,
} from './page-transition';
import type { ReelScene } from './reel-scene';

interface ReelGallery {
  id: string;
  title: string;
  tag: string;
  coverImage: string;
}

interface ReelController {
  root: HTMLElement;
  live: boolean;
  scene: ReelScene | null;
  transitioning: boolean;
  collapsing: boolean;
  activeIndex: number;
  userPaused: boolean;
  hoverPaused: boolean;
  focusPaused: boolean;
  pauseBtn: HTMLButtonElement | null;
}

const pad = (value: number) => String(value).padStart(2, '0');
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

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function syncMotion(controller: ReelController): void {
  const paused = controller.userPaused || controller.hoverPaused || controller.focusPaused;
  controller.scene?.setAutoPaused(paused);
  controller.root.dataset.motion = paused ? 'paused' : 'playing';
  if (controller.pauseBtn) {
    controller.pauseBtn.setAttribute('aria-pressed', String(controller.userPaused));
    const label = controller.userPaused ? 'Play auto-scroll' : 'Pause auto-scroll';
    controller.pauseBtn.setAttribute('aria-label', label);
    controller.pauseBtn.setAttribute('title', label);
  }
}

/* The single theme toggle lives fixed top-right on gallery pages; while the
   live homepage HUD is on screen it is moved into the HUD slot next to Next
   (and put back for static/reduced-motion/fallback states). Moving the node
   keeps the click handler bound by BaseLayout. */
function mountToggleInHud(controller: ReelController): void {
  const slot = controller.root.querySelector<HTMLElement>('[data-reel-toggle-slot]');
  const fixed = document.querySelector<HTMLButtonElement>('body > .theme-toggle[data-theme-toggle]');
  if (slot && fixed) slot.replaceChildren(fixed);
}

function restoreToggleFromHud(controller: ReelController): void {
  const slot = controller.root.querySelector<HTMLElement>('[data-reel-toggle-slot]');
  const mounted = slot?.querySelector<HTMLButtonElement>('.theme-toggle[data-theme-toggle]');
  if (!slot || !mounted) return;
  slot.replaceChildren();
  document.body.append(mounted);
}

function leaveHome(controller: ReelController): void {
  restoreToggleFromHud(controller);
  if (controller.live && controller.scene) controller.scene.pause();
}

function enterHome(controller: ReelController): void {
  const { root } = controller;
  if (!controller.live || !controller.scene) {
    restoreToggleFromHud(controller);
    root.classList.remove('is-transitioning');
    return;
  }
  mountToggleInHud(controller);
  const scene = controller.scene;
  controller.hoverPaused = false;
  controller.focusPaused = false;
  syncMotion(controller);
  if (scene.isExpanded()) {
    if (controller.collapsing) {
      scene.resume();
      return;
    }
    consumeReturnGallery();
    controller.collapsing = true;
    root.classList.add('is-transitioning');
    scene.resume();
    void scene.collapse().then(() => {
      controller.collapsing = false;
      controller.transitioning = false;
      root.classList.remove('is-transitioning');
    });
  } else {
    root.classList.remove('is-transitioning');
    controller.transitioning = false;
    scene.resume();
  }
}

/** Called on initial load and on Astro ClientRouter's `astro:page-load`. */
export function bootReelPage(): void {
  const roots = document.querySelectorAll<HTMLElement>('[data-reel]');
  roots.forEach((root) => {
    let controller = controllers.get(root);
    if (!controller) {
      controller = {
        root,
        live: false,
        scene: null,
        transitioning: false,
        collapsing: false,
        activeIndex: 0,
        userPaused: false,
        hoverPaused: false,
        focusPaused: false,
        pauseBtn: root.querySelector<HTMLButtonElement>('[data-reel-pause]'),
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

async function initReel(root: HTMLElement, controller: ReelController): Promise<void> {
  const dataEl = root.querySelector<HTMLScriptElement>('[data-reel-galleries]');
  const galleries = parseGalleries(dataEl?.textContent);
  if (galleries.length === 0) return;

  const count = galleries.length;

  const viewport = root.querySelector<HTMLElement>('[data-reel-viewport]');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-reel-canvas]');
  const prevBtn = root.querySelector<HTMLButtonElement>('[data-reel-prev]');
  const nextBtn = root.querySelector<HTMLButtonElement>('[data-reel-next]');
  const titleEl = root.querySelector<HTMLElement>('[data-reel-title]');
  const tagEl = root.querySelector<HTMLElement>('[data-reel-tag]');
  const countEl = root.querySelector<HTMLElement>('[data-reel-count]');
  const statusEl = root.querySelector<HTMLElement>('[data-reel-status]');
  const loaderFill = root.querySelector<HTMLElement>('[data-reel-loader-fill]');
  const loaderPct = root.querySelector<HTMLElement>('[data-reel-loader-pct]');

  if (!viewport || !canvas) return;

  /* A fresh homepage load after a direct gallery visit reopens the reel on
     that gallery (persisted returns already hold their selection). */
  const returnSlug = consumeReturnGallery();
  const returnIndex = returnSlug ? galleries.findIndex((gallery) => gallery.id === returnSlug) : -1;
  if (returnIndex >= 0) controller.activeIndex = returnIndex;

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
    if (countEl) countEl.textContent = `${pad(controller.activeIndex + 1)} / ${pad(count)}`;
    if (statusEl && announce) {
      statusEl.textContent = `Project ${controller.activeIndex + 1} of ${count}: ${gallery.title}. ${gallery.tag}`;
    }
  };

  const openGallery = (index: number) => {
    const gallery = galleries[((index % count) + count) % count];
    if (!gallery || controller.transitioning) return;
    const url = `/gallery/${gallery.id}/`;
    if (!controller.live || !controller.scene || prefersReducedMotion()) {
      markFromHome(gallery.id);
      goToUrl(url);
      return;
    }
    controller.transitioning = true;
    root.classList.add('is-transitioning');
    void controller.scene.expand(((index % count) + count) % count).then(() => {
      markFromHome(gallery.id);
      goToUrl(url);
    });
  };

  const stepActive = (delta: number) => {
    const next = ((controller.activeIndex + delta) % count + count) % count;
    updateHud(next, true);
    controller.scene?.ensureVisible(next);
  };

  const openActive = () => {
    updateHud(controller.activeIndex, true);
    controller.scene?.ensureVisible(controller.activeIndex);
    openGallery(controller.activeIndex);
  };

  updateHud(controller.activeIndex, false);

  /* ---- HUD controls ---- */
  let lastHudClick = 0;
  const stepFromHud = (delta: number) => {
    const now = performance.now();
    if (now - lastHudClick < 120) return;
    lastHudClick = now;
    stepActive(delta);
  };
  prevBtn?.addEventListener('click', () => stepFromHud(-1));
  nextBtn?.addEventListener('click', () => stepFromHud(1));
  controller.pauseBtn?.addEventListener('click', () => {
    controller.userPaused = !controller.userPaused;
    syncMotion(controller);
  });

  /* Marquee pauses while a cover is hovered (scene reports card hover) and
     whenever focus is anywhere inside the reel. The Pause button stays explicit. */
  /* Pause on keyboard focus only: a mouse/touch click that merely lands focus
     on the viewport or a HUD button must not leave the marquee stuck paused. */
  root.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    let keyboardFocus = false;
    try {
      keyboardFocus = target.matches(':focus-visible');
    } catch {
      keyboardFocus = true;
    }
    if (!keyboardFocus) return;
    controller.focusPaused = true;
    syncMotion(controller);
  });
  root.addEventListener('focusout', (event) => {
    const next = event.relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    controller.focusPaused = false;
    syncMotion(controller);
  });
  /* Any pointer press ends a keyboard-focus pause (hover still pauses over a
     cover) so clicking empty paper/outside a card never leaves motion stuck. */
  window.addEventListener(
    'pointerdown',
    () => {
      if (!controller.focusPaused) return;
      window.requestAnimationFrame(() => {
        controller.focusPaused = false;
        syncMotion(controller);
      });
    },
    { capture: true, passive: true },
  );
  root.dataset.motion = 'playing';

  viewport.addEventListener('keydown', (event) => {
    if (!controller.live || !controller.scene) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      stepActive(-1);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      stepActive(1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      updateHud(0, true);
      controller.scene.ensureVisible(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      updateHud(count - 1, true);
      controller.scene.ensureVisible(count - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openActive();
    }
  });

  /* Static fallback cards keep their DOM cover zoom when JS + motion are on;
     otherwise the anchor is handled natively by the client router. */
  const reducedAtLoad = prefersReducedMotion();
  root.querySelectorAll<HTMLAnchorElement>('[data-reel-link]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      if (controller.live) return;
      const index = Number(link.dataset.index);
      const gallery = Number.isInteger(index) ? galleries[index] : undefined;
      if (!gallery) return;
      if (reducedAtLoad || controller.transitioning || !supportsZoomAnimation()) {
        markFromHome(gallery.id);
        return;
      }
      event.preventDefault();
      const media = link.querySelector<HTMLElement>('.reel-fallback__media') ?? link;
      const rect = media.getBoundingClientRect();
      controller.transitioning = true;
      void playExpandTransition(gallery.coverImage, {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      }).then(() => {
        markFromHome(gallery.id);
        goToUrl(`/gallery/${gallery.id}/`);
      });
    });
  });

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

  /* ---- Live scene boot ---- */
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || !hasWebGL()) return;

  let cancelled = false;
  root.classList.add('is-loading');
  if (loaderFill) loaderFill.style.width = '0%';
  if (loaderPct) loaderPct.textContent = '0%';

  const resetLoader = () => {
    if (loaderFill) loaderFill.style.width = '0%';
    if (loaderPct) loaderPct.textContent = '0%';
  };

  const bootTimer = window.setTimeout(() => {
    if (controller.live) return;
    cancelled = true;
    root.classList.remove('is-loading');
    resetLoader();
  }, 15000);

  const fallbackToStatic = () => {
    window.clearTimeout(bootTimer);
    root.classList.remove('is-live', 'is-loading');
    controller.live = false;
    restoreToggleFromHud(controller);
    const oldScene = controller.scene;
    controller.scene = null;
    oldScene?.dispose();
    resetLoader();
  };

  try {
    const { createReelScene } = await import('./reel-scene');
    const created = await createReelScene({
      canvas,
      covers: galleries.map((gallery) => gallery.coverImage),
      labels: galleries.map((gallery) => gallery.title),
      onProgress: (progress) => {
        const percent = Math.round(Math.max(0, Math.min(1, progress)) * 100);
        if (loaderFill) loaderFill.style.width = `${percent}%`;
        if (loaderPct) loaderPct.textContent = `${percent}%`;
      },
      onHover: (index) => {
        controller.hoverPaused = index !== -1;
        syncMotion(controller);
        if (index !== -1) updateHud(index, false);
      },
      onSelect: (index) => {
        updateHud(index, false);
        openGallery(index);
      },
      onContextLost: fallbackToStatic,
    });

    window.clearTimeout(bootTimer);
    if (cancelled) {
      created.dispose();
      root.classList.remove('is-loading');
      resetLoader();
      return;
    }

    controller.scene = created;
    controller.live = true;
    root.classList.remove('is-loading');
    root.classList.add('is-live');
    mountToggleInHud(controller);
    const mobile = window.innerWidth <= 720;
    root.dataset.layout = mobile ? 'single' : 'triple';
    root.dataset.axis = mobile ? 'vertical' : 'horizontal';
    updateHud(controller.activeIndex, false);
    syncMotion(controller);
    if (window.location.pathname !== '/') created.pause();
  } catch {
    window.clearTimeout(bootTimer);
    root.classList.remove('is-loading');
    resetLoader();
  }
}

/* Pause the WebGL loop while a gallery page is being swapped in. */
document.addEventListener('astro:before-swap', (event) => {
  const to = (event as Event & { to?: URL }).to;
  if (!to || to.pathname === '/') return;
  controllers.forEach((controller) => leaveHome(controller));
});

/* Start the reverse collapse immediately after the DOM swap (before delayed
   page-load work) so the homecoming animation feels instant. */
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
