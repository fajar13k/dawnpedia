import { refreshSkeleton, clearSkeleton } from './skeleton';

export interface LightboxPhoto {
  url: string;
  alt?: string;
  caption?: string;
  /** Optional project URL — when present the lightbox shows an "Open project" link. */
  href?: string;
}

export interface LightboxController {
  /** Open the dialog showing `photos[index]`; focus returns to `trigger` on close. */
  open(index: number, trigger?: HTMLElement | null): void;
  close(): void;
  /** Swap the photo list (e.g. when reusing the dialog for another set of photos). */
  setPhotos(next: LightboxPhoto[]): void;
}

/**
 * Wires a native <dialog data-lightbox> rendered by PhotoLightbox.astro:
 * image + caption + counter, prev/next buttons, ←/→ cycling, Escape/backdrop close,
 * an optional "Open project →" link, Tab focus wrap and focus restoration.
 */
export function createLightbox(dialog: HTMLDialogElement, initialPhotos: LightboxPhoto[] = []): LightboxController | null {
  let photos = initialPhotos;

  const imgEl = dialog.querySelector<HTMLImageElement>('[data-lightbox-img]');
  const captionEl = dialog.querySelector<HTMLElement>('[data-lightbox-caption]');
  const counterEl = dialog.querySelector<HTMLElement>('[data-lightbox-counter]');
  const prevBtn = dialog.querySelector<HTMLButtonElement>('[data-lightbox-prev]');
  const nextBtn = dialog.querySelector<HTMLButtonElement>('[data-lightbox-next]');
  const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-lightbox-close]');
  const linkEl = dialog.querySelector<HTMLAnchorElement>('[data-lightbox-link]');
  if (!imgEl || !captionEl || !counterEl || !prevBtn || !nextBtn || !closeBtn) return null;

  let current = 0;
  let trigger: HTMLElement | null = null;

  const show = (index: number) => {
    current = ((index % photos.length) + photos.length) % photos.length;
    const photo = photos[current]!;
    imgEl.src = photo.url;
    imgEl.alt = photo.alt ?? photo.caption ?? `Photo ${current + 1}`;
    refreshSkeleton(imgEl);

    /* Same name as under the carousel slide: caption, else alt, else counter only. */
    const caption = (photo.caption ?? '').trim() || (photo.alt ?? '').trim();
    captionEl.textContent = caption;
    captionEl.hidden = caption.length === 0;
    counterEl.textContent = `${current + 1} / ${photos.length}`;

    if (linkEl) {
      if (photo.href) {
        linkEl.href = photo.href;
        linkEl.hidden = false;
      } else {
        linkEl.removeAttribute('href');
        linkEl.hidden = true;
      }
    }
  };

  const step = (delta: number) => show(current + delta);

  const open = (index: number, source: HTMLElement | null = null) => {
    if (photos.length === 0) return;
    trigger = source;
    show(index);
    if (!dialog.open) dialog.showModal();
  };

  let lastNavClick = 0;
  const stepFromButton = (delta: number) => {
    const now = performance.now();
    if (now - lastNavClick < 120) return;
    lastNavClick = now;
    step(delta);
  };
  prevBtn.addEventListener('click', () => stepFromButton(-1));
  nextBtn.addEventListener('click', () => stepFromButton(1));
  closeBtn.addEventListener('click', () => dialog.close());

  /* Clicks on the controls, photo or caption live inside .lightbox-inner and
     never close the viewer (even if a hover-scaled arrow spills past the
     dialog box). Only the backdrop — target === dialog, or anything outside
     the inner content — closes it. */
  dialog.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('.lightbox-inner')) return;
    dialog.close();
  });

  /* Escape is handled natively by <dialog>; arrows cycle photos.
     Tab wraps explicitly so focus always cycles through the controls
     instead of stepping out to the browser chrome after the last one. */
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'Tab') {
      const active = document.activeElement;
      if (event.shiftKey && (active === closeBtn || active === dialog)) {
        event.preventDefault();
        nextBtn.focus();
      } else if (!event.shiftKey && active === nextBtn) {
        event.preventDefault();
        closeBtn.focus();
      }
    }
  });

  dialog.addEventListener('close', () => {
    clearSkeleton(imgEl);
    imgEl.removeAttribute('src');
    imgEl.alt = '';
    trigger?.focus({ preventScroll: true });
    trigger = null;
  });

  return {
    open,
    close: () => {
      if (dialog.open) dialog.close();
    },
    setPhotos: (next: LightboxPhoto[]) => {
      photos = next;
    },
  };
}
