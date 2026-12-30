/**
 * Shared gallery presentation helpers: one source of truth for two-digit
 * counters, date labels and the "location · date · N frames" meta wording
 * used on the homepage, HUD, cover hero and colophon.
 */

const dateFormatter = new Intl.DateTimeFormat('en', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/** Zero-padded two-digit index ("01", "27"). */
export const pad2 = (value: number): string => String(value).padStart(2, '0');

export interface GalleryDate {
  /** Human label, e.g. "March 4, 2026". */
  label: string;
  /** ISO day for `<time datetime>`, e.g. "2026-03-04". */
  iso: string;
}

export function formatGalleryDate(date: Date): GalleryDate {
  return { label: dateFormatter.format(date), iso: date.toISOString().slice(0, 10) };
}

/** "1 frame" / "12 frames". */
export const frameCount = (count: number): string => `${count} frame${count === 1 ? '' : 's'}`;

/** Join non-empty meta parts with the house separator. */
export const galleryTag = (parts: Array<string | false | null | undefined>): string =>
  parts.filter(Boolean).join(' · ');
