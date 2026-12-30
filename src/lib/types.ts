/** Gallery summary passed from the homepage to the reel components. */
export interface ReelGallery {
  id: string;
  title: string;
  /** Full HUD meta line: location · date · N frames. */
  tag: string;
  /** Location only — shown on the homepage cover card. */
  location?: string;
  coverImage: string;
}
