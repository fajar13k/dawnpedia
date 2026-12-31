/**
 * Error page copy — one source of truth for the dedicated 404/500 Astro status
 * pages and the prerendered status routes (`/400/`, `/403/`, …). `title` is the
 * formal HTTP status name (page <title> and <h1>); `message` is the playful
 * sentence beneath it and doubles as the meta description.
 */

export interface ErrorCopy {
  title: string;
  message: string;
}

export const ERROR_CODES = [
  400, 401, 403, 404, 405, 408, 410, 413, 414, 429, 500, 502, 503, 504,
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Codes that Astro treats as dedicated status pages (`404.html`, `500.html`). */
const SPECIAL_ERROR_CODES = new Set<ErrorCode>([404, 500]);

/** Codes without a dedicated Astro status page, prerendered by `[status].astro`. */
export const ROUTED_ERROR_CODES: readonly ErrorCode[] = ERROR_CODES.filter(
  (code) => !SPECIAL_ERROR_CODES.has(code),
);

export const ERROR_PAGES: Record<ErrorCode, ErrorCopy> = {
  400: {
    title: 'Bad Request',
    message:
      'Even the best photographers miss a frame now and then — this link arrived a little blurry. Check the address, or head back to the gallery for a fresh shot.',
  },
  401: {
    title: 'Unauthorized',
    message:
      "This page is behind a velvet rope, and your name isn't on today's list. The rest of the exhibition is open to everyone, though.",
  },
  403: {
    title: 'Forbidden',
    message:
      "This darkroom door is locked from the inside. Wander the public galleries instead — no key required.",
  },
  404: {
    title: 'Page Not Found',
    message:
      'Turns out this frame never made it out of the developer bath. It may have moved, changed its name, or wandered off — the full gallery is waiting back home.',
  },
  405: {
    title: 'Method Not Allowed',
    message:
      "You knocked with the wrong secret handshake. Try a plain visit from the gallery — the photographs don't ask for much.",
  },
  408: {
    title: 'Request Timeout',
    message:
      "Your request took so long the light changed twice while we waited. Give your connection a nudge — the golden hour isn't going anywhere.",
  },
  410: {
    title: 'Gone',
    message:
      'This print has been retired from the archive — gone for good. Plenty of other frames are still hanging on the wall, though.',
  },
  413: {
    title: 'Payload Too Large',
    message:
      "That's a lot of camera bag for such a small door. Lighten the load — or just mosey back to the gallery.",
  },
  414: {
    title: 'URI Too Long',
    message:
      'That address goes on longer than a sunset time-lapse. Shorten it and start again from the gallery.',
  },
  429: {
    title: 'Too Many Requests',
    message:
      "Whoa there, trigger finger! You've fired off more requests than the site can develop at once. Give the fixer a moment, then come on back.",
  },
  500: {
    title: 'Internal Server Error',
    message:
      "Something in the darkroom sprang a leak and this page never made it out of the developer bath. It's our fault, not yours — try again in a moment.",
  },
  502: {
    title: 'Bad Gateway',
    message:
      'Our courier came back with a soggy envelope. Give it a moment and reload, or amble back to the gallery.',
  },
  503: {
    title: 'Service Unavailable',
    message:
      'The gallery is briefly closed for a quick dusting. Try again shortly — the doors will be open again before you know it.',
  },
  504: {
    title: 'Gateway Timeout',
    message:
      "We sent for the answer and it's still out chasing the horizon. Reload in a moment, or take the scenic route to the gallery.",
  },
};
