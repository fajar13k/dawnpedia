/**
 * Image skeleton helper.
 *
 * Any element marked `data-skeleton-media` (add `data-skeleton-dark` on dark
 * surfaces) gets a shimmering placeholder and hides its direct `<img>` until
 * the image has loaded. Call `refreshSkeleton(img)` after changing an img's
 * `src` (e.g. the lightbox) and `initSkeletonImages()` once for static markup.
 */

const LOADING = 'is-loading';
const LOADED = 'is-loaded';
const ERROR = 'is-error';

export function refreshSkeleton(img: HTMLImageElement): void {
  const host = img.closest<HTMLElement>('[data-skeleton-media]');
  if (!host) return;

  const showLoading = () => {
    host.classList.remove(LOADED, ERROR);
    host.classList.add(LOADING);
  };
  const showLoaded = () => {
    host.classList.remove(LOADING, ERROR);
    host.classList.add(LOADED);
  };
  const showError = () => {
    host.classList.remove(LOADING, LOADED);
    host.classList.add(ERROR);
  };

  img.onload = showLoaded;
  img.onerror = showError;

  if (img.complete && img.naturalWidth > 0) {
    showLoaded();
    return;
  }
  if (img.complete && img.naturalWidth === 0 && img.currentSrc) {
    showError();
    return;
  }
  if (!img.getAttribute('src')) {
    host.classList.remove(LOADING, LOADED, ERROR);
    return;
  }
  showLoading();
}

/** Clear skeleton state (e.g. when the lightbox closes and its src is removed). */
export function clearSkeleton(img: HTMLImageElement): void {
  const host = img.closest<HTMLElement>('[data-skeleton-media]');
  img.onload = null;
  img.onerror = null;
  host?.classList.remove(LOADING, LOADED, ERROR);
}

export function initSkeletonImages(root: ParentNode = document): void {
  root.querySelectorAll<HTMLImageElement>('[data-skeleton-media] img').forEach((img) => refreshSkeleton(img));
}
