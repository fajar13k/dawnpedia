/**
 * Gallery page interactions (bound on first load and every ClientRouter swap):
 * - weighted smooth scroll (cover click, cue, colophon "Back to top")
 * - nav transparent → solid once the cover leaves the viewport
 * - scroll-reveal for frames/story/colophon blocks
 * - homepage return-gallery memory + prefetch, direct-visit fallback
 */
import { onPageLoad } from './lifecycle';
import { prefersReducedMotion } from './motion';
import { consumeFromHome, rememberReturnGallery } from './page-transition';

let pageAbort: AbortController | null = null;
const initialized = new WeakSet<Element>();

/* Runs on initial load and on every ClientRouter swap into a gallery page. */
const initGalleryPage = () => {
  const article = document.querySelector<HTMLElement>('[data-gallery]');
  if (!article || initialized.has(article)) return;
  initialized.add(article);

  pageAbort?.abort();
  const abort = new AbortController();
  pageAbort = abort;
  const { signal } = abort;

  const nav = document.querySelector<HTMLElement>('[data-gallery-nav]');
  const hero = document.querySelector<HTMLElement>('[data-gallery-hero]');
  const frames = document.querySelector<HTMLElement>('#frames');
  const cover = hero?.dataset.cover ?? '';
  const slug = article.dataset.gallerySlug ?? '';

  /* Arriving from the homepage zoom: the incoming document already carries
     `.from-home` from the router's before-swap hook (or the inline pre-paint
     script on a full reload); settle the cover in and clear the class later. */
  const arrivedFromHome = consumeFromHome();
  if (arrivedFromHome && !prefersReducedMotion()) {
    document.documentElement.classList.add('from-home');
    window.setTimeout(() => document.documentElement.classList.remove('from-home'), 1000);
  } else {
    document.documentElement.classList.remove('from-home');
  }

  /* ---- Weighted smooth scroll (more delay + weight than native smooth) ---- */
  let scrollRaf = 0;
  const cancelWeightedScroll = () => {
    if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
    scrollRaf = 0;
  };

  const easeInOutQuart = (t: number) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);

  const weightedScrollTo = (targetY: number) => {
    cancelWeightedScroll();
    const startY = window.scrollY;
    const distance = targetY - startY;
    if (Math.abs(distance) < 2) return;
    if (prefersReducedMotion()) {
      window.scrollTo({ top: targetY, behavior: 'instant' });
      return;
    }
    const delay = 150;
    const duration = Math.min(1750, Math.max(950, 720 + Math.abs(distance) * 0.45));
    let startTime: number | null = null;
    const step = (now: number) => {
      if (startTime === null) startTime = now + delay;
      if (now < startTime) {
        scrollRaf = window.requestAnimationFrame(step);
        return;
      }
      const t = Math.min(1, (now - startTime) / duration);
      window.scrollTo({ top: startY + distance * easeInOutQuart(t), behavior: 'instant' });
      if (t < 1) {
        scrollRaf = window.requestAnimationFrame(step);
      } else {
        scrollRaf = 0;
      }
    };
    scrollRaf = window.requestAnimationFrame(step);
  };

  const scrollTargetY = (el: HTMLElement) => {
    const margin = Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    return Math.max(0, el.getBoundingClientRect().top + window.scrollY - margin);
  };

  window.addEventListener('wheel', cancelWeightedScroll, { passive: true, signal });
  window.addEventListener('touchstart', cancelWeightedScroll, { passive: true, signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) {
        cancelWeightedScroll();
      }
    },
    { signal },
  );
  signal.addEventListener('abort', cancelWeightedScroll);

  /* The whole cover is the default interaction: click/tap it to continue to the frames. */
  if (hero && frames) {
    hero.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('a')) return;
        weightedScrollTo(scrollTargetY(frames));
      },
      { signal },
    );

    document.querySelectorAll<HTMLAnchorElement>('a[href="#frames"]').forEach((link) => {
      link.addEventListener(
        'click',
        (event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          weightedScrollTo(scrollTargetY(frames));
        },
        { signal },
      );
    });
  }

  document.querySelectorAll<HTMLAnchorElement>('a.end-link[href="#main-content"]').forEach((link) => {
    link.addEventListener(
      'click',
      (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        weightedScrollTo(0);
      },
      { signal },
    );
  });

  /* Over the cover the nav is transparent; once the cover leaves, it turns solid. */
  if (nav && hero && 'IntersectionObserver' in window) {
    const syncNav = (solid: boolean) => {
      nav.classList.toggle('is-solid', solid);
    };
    const navObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        syncNav(!entry.isIntersecting || entry.boundingClientRect.bottom <= 2);
      },
      { threshold: 0, rootMargin: '-2px 0px 0px 0px' },
    );
    navObserver.observe(hero);
    signal.addEventListener('abort', () => navObserver.disconnect());
  } else if (nav) {
    nav.classList.add('is-solid');
  }

  /* Reveal frames/story/colophon blocks as they scroll into view (once each). */
  const revealTargets = Array.from(article.querySelectorAll<HTMLElement>('[data-reveal]'));
  if (revealTargets.length) {
    if ('IntersectionObserver' in window && !prefersReducedMotion()) {
      const revealObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add('is-revealed');
            revealObserver.unobserve(entry.target);
          }
        },
        { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
      );
      revealTargets.forEach((target) => revealObserver.observe(target));
      signal.addEventListener('abort', () => revealObserver.disconnect());
    } else if (!prefersReducedMotion()) {
      revealTargets.forEach((target) => target.classList.add('is-revealed'));
    }
  }

  /* Remember this gallery for the homepage: the persisted live scene simply
     collapses back to its active card on return; a fresh homepage load uses
     the stored slug to reopen on the same gallery. */
  document.querySelectorAll<HTMLAnchorElement>('a[href="/"]').forEach((link) => {
    link.addEventListener(
      'click',
      (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        if (slug) rememberReturnGallery(slug);
        /* Direct gallery visit: the persisted homepage placeholder is empty,
           so do a real load instead of swapping the empty placeholder over
           the homepage content. */
        if (!document.querySelector('.reel')) {
          event.preventDefault();
          window.location.assign('/');
        }
        void cover;
      },
      { signal },
    );
  });

  /* Warm the homepage document so returning is instant. */
  const prefetchTimer = window.setTimeout(() => {
    if (document.querySelector('link[rel="prefetch"][href="/"]')) return;
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = '/';
    document.head.append(link);
  }, 700);
  signal.addEventListener('abort', () => window.clearTimeout(prefetchTimer));
};

onPageLoad(initGalleryPage);
document.addEventListener('astro:before-swap', (event) => {
  const to = (event as Event & { to?: URL }).to;
  if (!to || to.pathname === '/') {
    pageAbort?.abort();
    pageAbort = null;
  }
});
