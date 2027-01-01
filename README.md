# Dawnpedia

A photography portfolio built with **Astro 7**, designed as a **photo-only site — no header, no navigation, no hero, no footer** — in a single **dark ink theme**. The homepage is a **user-driven infinite 2D grid**: all 27 gallery covers sit on a full-viewport draggable plane of rounded **16:9 cards** (cover photo + title + tag overlay, demo-grid style). Nothing auto-moves — you explore by dragging, scrolling/trackpad, swiping, arrow keys or the HUD Prev/Next, and the plane wraps forever in every direction. Selecting a cover **zooms it to fullscreen then goes straight to that gallery's page** — no preview overlay in between. The gallery page opens on the full-screen cover with the gallery info softly vignetted at the bottom-left and a "Scroll ↓" cue, with the navigation already available (transparent over the cover, turning solid on scroll); clicking the cover or scrolling continues to **the frames** showcase first, then **the story**, then a colophon.

It's built entirely with DOM/CSS transforms — no WebGL, no Three.js, no GSAP. On phones the grid uses smaller 16:9 cards and the same 2D panning. On an uncached first visit a preload bar (with skeleton cards and `%`) tracks the 27 covers; if they're already cached the grid appears without it. With JS disabled or `prefers-reduced-motion: reduce`, the same 27 covers render as a plain responsive grid of real links that navigates natively.

No high-resolution images live in this repository — photo URLs point at external object storage (Cloudflare R2 custom domain / r2.dev / any HTTPS host). The 27 placeholder galleries currently use `picsum.photos` seeds so the site previews richly out of the box; replace them with your own shoots whenever you're ready.

## Quick start

Requires **Node 22.23.4+** (Astro 7's minimum).

```bash
npm install
npm run dev       # http://localhost:4321
npm run check     # astro check (TypeScript + templates)
npm run check:spacing # guard: spacing/type must use rem --space-*/--text-* tokens (4px grid)
npm run sync:dimensions # read real photo dimensions from URLs and fix width/height in every gallery
npm run check:dimensions # verify width/height against the live images without writing
npm run build     # static production build to ./dist
npm run preview   # serve the production build locally
```

Dependencies: `astro` only (plus `@astrojs/check`, `typescript` and `image-size` for dev). The 2D grid, preload bar and transitions are hand-written DOM/CSS/TypeScript.

## Project structure

```text
scripts/
├── generate-frontmatter.mjs      # CLI: folder of images + R2 base URL → YAML `photos:` block (with real width/height)
├── sync-dimensions.mjs           # Reads remote photos[].url dimensions and writes width/height back into gallery frontmatter
└── check-spacing.mjs             # Guard: all CSS spacing/type must use --space-*/--text-* rem tokens
src/
├── components/
│   ├── Button.astro              # Design-system control (variants, shapes, lift, <a>/<button>)
│   ├── Icon.astro                # Shared icon set (arrows, close)
│   ├── SunSeal.astro             # Sun seal mark (gradient brand / flat colophon)
│   ├── MetaLine.astro            # "date · location · N frames" line with <time> support
│   ├── InfiniteReel.astro        # Homepage orchestrator + global .reel-* styles (grid, cards, HUD pill, loader, glow)
│   ├── ReelGrid.astro            # All 27 covers as real <a> cards (SSR static grid → upgraded to the 2D plane)
│   ├── ReelBrand.astro           # Centred decorative brand + hint
│   ├── ReelHud.astro             # Bottom HUD pill (Prev | info | Next)
│   ├── ReelLoader.astro          # First-load preload bar: skeleton cards + cover progress meter
│   ├── PhotoShowcase.astro       # Gallery page: horizontal scroll-snap photo carousel + lightbox
│   ├── PhotoLightbox.astro       # Shared native <dialog> lightbox (markup + styles)
│   ├── GalleryNav.astro          # Transparent-over-cover → solid gallery nav
│   ├── CoverHero.astro           # Full-bleed cover + info + scroll cue
│   ├── DiaryStory.astro          # "The story" section + Markdown body styles
│   ├── GalleryColophon.astro     # Credits, meta and All galleries / Back to top links
│   └── ErrorState.astro          # Standalone error page body shared by 404 / 500 / status routes
├── lib/
│   ├── format.ts                 # pad2, formatGalleryDate, frameCount, galleryTag
│   ├── types.ts                  # Shared ReelGallery type
│   └── errors.ts                 # Error copy + status code lists
├── scripts/
│   ├── reel.ts                   # Homepage controller: preload bar, static→plane upgrade, HUD, zoom → navigate, SPA lifecycle
│   ├── grid-scene.ts             # 2D torus plane: tile layout/wrap, drag+inertia, wheel, keyboard lattice, active cover, resize
│   ├── gallery-page.ts           # Gallery behaviour: weighted scroll, nav, reveal, return memory
│   ├── snap-carousel.ts          # Shared scroll-snap carousel controller (buttons/counter/progress/keys)
│   ├── skeleton.ts               # Image skeleton/shimmer helper for loading media
│   ├── page-transition.ts        # Cover zoom + return-card memory
│   ├── motion.ts                 # prefersReducedMotion() helper
│   ├── lifecycle.ts              # onPageLoad(init) for ClientRouter swaps
│   └── lightbox.ts               # Shared lightbox controller (open/close/arrows/focus/setPhotos)
├── content.config.ts             # `galleries` collection schema (glob loader + Zod 4)
├── content/
│   └── galleries/
│       └── *.md                  # 27 seed galleries — replace or delete freely
├── layouts/
│   └── BaseLayout.astro          # Minimal shell: skip link + <main>, metadata, first-load glow, global styles
├── pages/
│   ├── index.astro               # Visually-hidden h1 + JSON payload + <InfiniteReel>
│   ├── 404.astro                 # Status page → dist/404.html
│   ├── 500.astro                 # Status page → dist/500.html
│   ├── [status].astro            # Prerendered status routes: /400/, /403/, …
│   └── gallery/
│       └── [slug].astro          # Composition: GalleryNav → CoverHero → PhotoShowcase → DiaryStory → GalleryColophon
└── styles/
    └── global.css                # Design tokens (dark-only), reset, design-system primitives, glow, reduced-motion baseline
```

## Design system

Everything repeated lives once — see [`AGENTS.md` §7](./AGENTS.md#7-design-system--tokens-primitives--shared-components) for the full inventory.

- **Tokens (`src/styles/global.css`):** the dark ink palette (`--paper`, `--paper-raised`, `--ink*`, `--muted`, `--line`, `--accent*`), fixed on-media colours (`--on-photo*`, `--peach`, `--ember`, `--glass-*`, `--viewer-surface`, `--badge-*`), elevation (`--shadow-card`, `--shadow-float`, `--shadow-seal`, `--shadow-nav`, …), focus (`--focus-ring`, `--focus-ring-offset`), controls (`--control-size: 44px`, `--transition-control`, `--transition-lift`), radii (`--radius-pill`, `--radius-card`, `--radius-photo`, `--radius-tile`), layout (`--scroll-offset`, `--measure-prose`, `--measure-narrow`, `--reveal-step`), the first-load glow palette (`--page-glow-*`) and a `--z-*` layering scale.
- **Primitives:** `.btn` (variants `--paper`, `--dark`, `--viewer`, `--ink`, `--ghost`; shapes `--round`; `--lift` hover scale) covers every button/action link; `.eyebrow`, `.meta` / `.meta--sm`, `.section-title` cover repeated type; `.media-badge` the index-pill primitive; `.skeleton` the bare shimmer block. One global `:focus-visible` rule draws every focus ring from `--focus-ring`.
- **Components:** `Button.astro` (forwards `data-*`/`aria-*`/legacy classes), `Icon.astro`, `SunSeal.astro`, `MetaLine.astro`, plus small feature components for the homepage grid (`ReelGrid`, `ReelBrand`, `ReelHud`, `ReelLoader`), gallery (`GalleryNav`, `CoverHero`, `DiaryStory`, `GalleryCredits`, `GalleryColophon`) and viewer (`PhotoLightbox`, `PhotoShowcase`).
- **Helpers:** `lib/format.ts` (`pad2`, `formatGalleryDate`, `frameCount`, `galleryTag`), `scripts/lifecycle.ts` (`onPageLoad`) and `scripts/motion.ts` (`prefersReducedMotion`).

## Adding a gallery

1. Create `src/content/galleries/<slug>.md`. The filename becomes the URL: `/gallery/<slug>/`.
2. Add frontmatter matching the schema in `src/content.config.ts`:

   ```yaml
   ---
   title: First Light on the Harbor
   date: 2026-11-08
   location: "Kochi, Kerala"          # optional
   photographer: "fajar13k"           # required — shown in Credits
   assistants:                       # optional; [] for solo shoots — plain names or linked people
     - name: "Wira"
       url: "https://www.instagram.com/songfulseal34"
   talents: []                        # optional; cosplayers/models shown in the frames (same linked shape)
   venue: "Fort Kochi Jetty"          # optional — omit to keep the venue private
   category: "Passion"                # required — Private | Event | Passion
   coverImage: "https://media.example.com/galleries/kochi/cover.webp"
   photos:
     - url: "https://media.example.com/galleries/kochi/frame-01.webp"
       alt: "Fishing boats resting on still water before sunrise"
       caption: "05:42 — the jetty is still asleep."   # optional
       width: 2400                      # optional intrinsic size — reserves the photo's
       height: 1350                     # exact aspect ratio in the showcase (no layout shift)
   ---
   ```

   - **Cover = 16:9.** The cover is the homepage grid card (16:9, centre-cropped, title + tag overlay), opens the gallery page as a full-bleed edge-to-edge hero (`object-fit: cover`, minimal vignette + info bottom-left), and is the first slide of "The frames" showcase/lightbox (shown whole there). Export it 16:9 (e.g. 2400×1350 WebP).
   - **Credits.** `photographer` and `category` are required (`category` must be `Private`, `Event` or `Passion`); `assistants` and `talents` are lists that may be empty (each renders only when non-empty, with every person on its own full-width line). `venue` is optional — leave it out and the Venue row does not render. A "Credits" block appears after the story, before the colophon.
   - **Linking credits:** each person can be a plain name (`"Wira"`) or an object `{ name, url }` whose `url` is an `http(s)` link (opens in a new tab with a screen-reader hint) or a site path such as `/gallery/...`. The same shape works for `photographer`, `assistants`, and `talents`, e.g.:
     ```yaml
     photographer:
       name: "fajar13k"
       url: "https://www.instagram.com/…"
     ```
   - **Photos keep their own shape.** The showcase carousel shows photos at their natural aspect ratio — the 16:9 seed photos are 1280×720, but portrait, square or panorama uploads render as-is, never cropped. Supplying matching `width`/`height` lets the slide reserve that ratio before the image loads; never put wrong dimensions (omit instead and the media sizes itself on load — and if a declared ratio ever disagrees with the loaded image, `PhotoShowcase` corrects the slide box at runtime). Run `npm run sync:dimensions` to fill or fix every gallery's `width`/`height` from the actual image files.
3. Write the diary story as ordinary Markdown below the frontmatter. It opens immediately after the cover on `/gallery/<slug>/`.
4. Upload the exported images to your R2 bucket under a matching prefix and reference their public URLs.

### Generating the `photos:` block

```bash
node scripts/generate-frontmatter.mjs ~/Exports/kochi-harbor \
  https://media.example.com/galleries/kochi-harbor
```

- Scans the folder (non-recursive) for `.jpg .jpeg .png .webp .avif .tif .tiff`, natural-sorted.
- URI-encodes filenames and joins them onto the base URL.
- Prints a ready-to-paste YAML `photos:` array to stdout (messages to stderr, so `... > photos.yml` works too).
- Reads each local file's real pixel dimensions and emits `width` / `height` automatically (never a guessed 16:9).
- Starter `alt` text is derived from the filename — edit it to be descriptive.
- Pass `--captions` to also emit an empty `caption: ""` line per photo.

Also available as `npm run generate:frontmatter -- <image-dir> <r2-base-url>`.

If you paste photo URLs into a gallery by hand, or replace images on R2 after upload, sync the dimensions against the live files:

```bash
npm run sync:dimensions            # rewrites width/height in every src/content/galleries/*.md
npm run check:dimensions           # verify only (exit 1 on mismatch/failure)
node scripts/sync-dimensions.mjs src/content/galleries/sumeru-project.md   # one file
```

- Fetches only the first bytes of each image URL, reads its intrinsic size, and writes `width` + `height` into the matching photo entry (inserting them if missing).
- Handles any aspect ratio — landscape, portrait, square, panorama.
- `--check` reports missing, mismatched or unreachable images without modifying files, so it can run in CI before deploy.

## Notes on Astro 7 specifics

- Content collections are configured in `src/content.config.ts` with the `glob` loader (`src/content/config.ts` is the removed legacy location).
- Diary bodies are rendered with `render(entry)` from `astro:content` (`entry.render()` no longer exists).
- The schema imports `z` from `astro/zod` (Zod 4); `z.url()` replaces the deprecated `z.string().url()`.

## How the homepage grid behaves

- **Static baseline (SSR):** `ReelGrid.astro` renders the 27 covers as real `<a class="reel-card" href="/gallery/<slug>/">` cards inside a normal responsive CSS grid (16:9, title + tag over a bottom ink gradient), in reading order. Without JS, or with `prefers-reduced-motion: reduce`, this is all that runs: no loader, no HUD, no plane, normal page scrolling, native links (ClientRouter still swaps gallery pages client-side, without any grid motion).
- **Preload bar:** with JS and motion allowed, `reel.ts` hides the static grid (`.is-booting`) and preloads the 27 cover images. The preload bar (three skeleton cards + progress bar + `%`) only appears if loading is still pending after **120ms**, so cached visits go straight to the grid with no flash. Progress is settled/total; a 12s safety timeout reveals the grid even if a cover stalls. On completion `.reel.is-live` is set.
- **The plane (`grid-scene.ts`):** tiles are desktop **500 × 281.25** (16:9, gap 80) or narrow (≤768px) **260 × 146.25** (gap 24). A torus of `cols × rows` slots is sized from the viewport (e.g. 6×5 = 30 slots at 1440×1000, 4×7 = 28 at 390×844); slot `i` shows gallery `i % 27` and any extra slots are `aria-hidden` clones so all 27 covers exist on the plane. Each tile's `translate3d` is `mod(col·stepX + offsetX + tileW, planeW) − tileW` (same for y), so the plane wraps seamlessly in both axes and always covers the viewport (to within the gaps). `--tile-w`/`--tile-h` are set on `.reel`; the stage is `position: fixed; inset: 0; touch-action: none` and body scroll locks while live.
- **Explore by hand:** drag with mouse/touch/pen (capture starts only after 6px, so a click still targets its card) with soft inertia on release; scroll/trackpad pans both axes 1:1 (ctrl+wheel is left to browser zoom); the motion eases toward its target at 16% per frame in a rAF loop that only runs while needed. Drags beyond 6px never activate a card.
- **Cards:** 16:9, radius `clamp(20px, 2.6vw, 40px)`, soft shadow, bottom ink gradient for the serif title (24px desktop live / 16px narrow) and `.meta` tag line showing the **location only** (the HUD carries the full `NN / 27 · location · date · frames` line). Hover adds a hairline inset outline and a deeper shadow (no per-card image lift). The active cover gets a 2px accent inset ring. Tiles fade in with an 18ms stagger. No auto-motion anywhere.
- **Collection parallax (like the reference):** the effect is on the whole collection, not the hovered card — every cover image sits at 1.18× scale in a box oversized 20px per side and is shifted toward the viewport centre in proportion to its tile's distance from it (up to 60px horizontally / 44px vertically, same 120px full-span ratio as the demo, clamped at the edges so no card edge is ever exposed). As you drag or scroll, each tile's shift updates every frame and the photos glide together as one layer. Static/reduced-motion grids stay centred.
- **Active cover + HUD:** the active tile (keyboard, Prev/Next, click, or the tile nearest the viewport centre once a pan settles) drives the HUD: a floating dark glass pill at the bottom centre — Prev (44px) | fixed-width info (`title` + `NN / 27 · tag`) | Next (44px) — with a polite live region announcing `Project N of 27: <title>. <tag>` on user changes. Hovering a tile silently updates the HUD title. No Pause button (nothing auto-moves) and no theme toggle (dark-only); the brand stack + hint ("Drag to explore — open a cover's diary") sit fixed top-centre over a top ink fade.
- **Open a cover:** click/tap a card (or Enter/Space on the focused stage) → `playExpandTransition` zooms a clone of the cover from the card's rect (with its corner radius) to fullscreen over 560ms → `navigate('/gallery/<slug>/')`. A small pill of the brand/HUD fades out during the transition. Modifier-clicks keep native new-tab behaviour.
- **Keyboard:** the live stage is the single tab stop (`role="region"`, `aria-roledescription="gallery grid"`, `aria-label="Dawnpedia gallery grid"`, described by the hint); card links are `tabindex="-1"` while live. `←/→/↑/↓` move the active tile one lattice step (wrapping cols/rows) and glide it to centre; `Home`/`End` jump to cover 01/27; `Enter`/`Space` opens it. Tab order: skip link → grid stage → Prev → Next.
- **Seamless ClientRouter flow + persisted grid:** Astro's `<ClientRouter />` swaps homepage and gallery pages without a full reload. The live `.reel` host (`transition:persist="home-reel"`) stays mounted (hidden + loop paused) behind the gallery and moves straight back on return — offsets, active cover and loaded images are never re-created and **no loader or glow appears**. **Return zoom (gallery → home):** clicking the nav back link, colophon "All galleries" or browser Back plays the reverse of the opening zoom — a fullscreen clone of the cover shrinks into its active grid tile (same 560ms ease, ending at the tile's corner radius) while the brand/HUD stay hidden and fade in once it lands; the grid accepts pointer input again when it settles. If the returned tile is off-screen it falls back to a soft grid fade, and reduced motion returns instantly. A fresh homepage load after a direct gallery visit re-centres on that gallery via the stored return slug; gallery HTML is prefetched after 900ms. Direct gallery visits have an empty placeholder and their back links do a full `location.assign('/')`.
- **Sizes:** the grid is dark-only (no light palette, no toggle). Tile geometry is computed in JS from the viewport; everything visual uses the design-system tokens.

## How the detail page behaves

- **Cover first, with gallery info bottom-left:** the first screen is the full-bleed, edge-to-edge cover photograph (`object-fit: cover`, unfiltered) filling `100dvh` with no backdrop copy or background-colour margins. A **minimal vignette** darkens just the bottom-left corner so the gallery info — small uppercase `date · location · N frames` meta in peach above the serif `<h1>` title in warm white — stays readable over any photograph. While the cover loads, the full-screen stage shimmers as a dark skeleton. A 44px **"Scroll ↓"** pill sits bottom-centre (bobbing gently; still under reduced motion). **The whole cover is clickable** — tapping/clicking anywhere on it (or the cue) scrolls smoothly straight to The frames; the story follows the frames.
- **Navigation is always there:** a comfortable-padded (~75px) fixed nav (← All galleries + compact gallery title) is **immediately usable over the cover**, transparent with light text; once the cover has been scrolled away it transitions to the solid blurred-paper bar with ink text. There is no separate header block — the info lives on the cover. Scrolling back to the top turns it transparent again. Reduced motion switches instantly; without JS it is a plain static top bar.
- **Entering animation:** with JS and motion allowed, the cover settles in and the info/cue rise on load; scrolling down reveals each block once as it enters the viewport — showcase head → photo track → controls → progress bar (staggered fade + 32px rise), then the story column, then the colophon content. Reduced motion (or no JS) shows everything immediately.
- Order: cover hero (info + vignette + scroll cue) → **The frames** showcase first (small heading + `Swipe or use ← →` hint + cover-first horizontal carousel) → **The story** diary column below a top rule → **colophon** (sun seal, "Dawnpedia · photo diaries", title/location/date/frames meta, a short note, 44px "All galleries" + "Back to top" pills, generous bottom padding) so the page closes gently instead of stopping abruptly. In-page jumps (cover click, cue, "Back to top") use a **weighted scroll** — a short held beat (~150ms) then a long ease-in-out (950ms–1.75s depending on distance) with real weight; cancelled by wheel/touch/keys. Reduced motion jumps instantly.
- Photo carousel: **slide 01 is the cover**, followed by every gallery photo at its natural ratio (`min(86vw, 66vh×w/h)` boxes; seed 1280×720 → 1173×660 at 1440×1000; 335×189 on a 390px phone; gallery with 12 photos → `01 / 13`). Every photo shows a **visible serif caption directly under the frame**, prefixed by position — **`Cover - <gallery title>`** on slide 01, then **`Frame 01 - <caption>`**, `Frame 02 - …` (numbered over the gallery's own frames; `caption` falls back to `alt`, and a missing caption shows just the prefix). There is no index badge overlay on the photos — the caption prefix and the `NN / 13` counter carry the position. The **snapped slide's caption is emphasised** (`--ink-soft`) while the other (peeking) captions sit in a subtler `--muted`; both pass AA, and the emphasis follows buttons, arrow keys, swipes and resize via the carousel's `onChange`. All seed galleries carry descriptive captions; a source caption that still starts with `Frame NN — …` (or `Cover - …`) has that leading prefix stripped before the slide's own prefix is added, so labels never double up. The shared lightbox shows the same prefixed caption. Hover lift/zoom; 44px Prev/Next arrows, live counter and thin progress bar; swipe or `←/→/Home/End`; long jumps instant; clicking a photo opens the shared lightbox (no project link), starting with the cover.
- Story: `65ch` column below a top rule — `<h2>The story</h2>`, Markdown diary with drop cap.
- Lightbox: native `<dialog>`, dark backdrop with blur, close/prev/next 44px buttons, caption + counter, `←/→`/Escape, focus wrap + restore; only clicks outside `.lightbox-inner` close it.
- The whole detail page uses the dark palette (no toggle).

## Loading skeletons

While a document is on its first load, an ember halo glows around the viewport edges (`html.page-loading`, set before first paint): on the homepage it stays up while the preload bar is working; on gallery pages it disappears once the page's images have loaded. It fades out on completion, never appears on client-side navigations, is static under reduced motion, and is absent with JS disabled.

Images that are still downloading never leave empty gaps: the homepage preload bar shows three shimmering skeleton cards (`%` meter) while uncached covers load; the cover hero, homepage grid/static cards, showcase photos, and the shared lightbox image show dark skeleton placeholders until each photo arrives, then fade the image in. Skeletons are visual only, keep the image's `alt` in the accessibility tree, and stop animating under `prefers-reduced-motion: reduce` (static tone instead).

## Accessibility notes (WCAG 2.2 AA baseline)

The full policy lives in [`AGENTS.md`](./AGENTS.md#accessibility--wcag-compliance-wcag-22-aa). Highlights:

- **Nothing auto-moves** — the homepage grid only moves on drag / wheel / touch / keyboard / HUD, and gallery carousels only move on user input, so WCAG 2.2.2 is satisfied without a Pause control.
- **Dark-only:** a single dark ink palette (no theme toggle, no `prefers-color-scheme` branch); tokens keep text at AA contrast (body ink 15.3:1, muted ≥ 5.3:1, card tags ≥ 5:1 over the bottom ink gradient even on a white photo).
- **Reduced motion:** `prefers-reduced-motion: reduce` skips the 2D plane entirely — static responsive grid of 27 real links, no loader/HUD, normal page scroll; gallery cover settle/rise, scroll reveals, weighted scroll, cue bob, shimmer and carousel smooth-scroll are all off.
- **No JS:** the same static grid of 27 real links navigates straight to `/gallery/<slug>/`.
- **Keyboard:** skip link first; live homepage = focusable grid region (`←/→/↑/↓` move the active tile, `Home`/`End`, `Enter`/`Space` opens) → 44px Prev → 44px Next; static/reduced grid = 27 ordinary tab stops. Gallery pages: back link (available immediately, nav never inert), cover cue, showcase photo buttons (with `←/→/Home/End`), Prev/Next arrows, colophon links, and the lightbox (Tab wraps Close → Prev → link → Next → Close, focus restored on close).
- **Pointer/touch:** drag pans with mouse, touch or pen (6px threshold so taps never get swallowed), wheel/trackpad pans both axes, taps open covers; canvas-free DOM cards remain real links for assistive tech.
- **Contrast:** grid card text over the bottom ink gradient, HUD pill over any tile, cover info over the bottom-left vignette; showcase captions 8.4:1 active / ≥ 5.3:1 inactive; controls/focus rings ≥ 3:1.
- **Targets:** every control (HUD Prev/Next, cover scroll cue, nav back link, lightbox controls, carousel buttons, colophon pills, skip link) is ≥ 44×44 CSS px; the live grid stage uses `touch-action: none`, controls use `touch-action: manipulation`.
- **Semantics:** `<h1>` per page (visually hidden on the homepage; visible on the cover hero for gallery pages), gallery page heading order `h1 → h2 The frames → h2 The story`, labelled grid/carousel regions, live status for the active project (`Project N of 27: title. tag`) and counters, brand mark a labelled `role="img"` with no controls, labelled "Open photo: …" showcase buttons, `<figure>/<figcaption>` on showcase slides.

## Error pages

Every status page shares one dark-only layout (`src/components/ErrorState.astro`) and one copy map (`src/lib/errors.ts`): 400, 401, 403, 404, 405, 408, 410, 413, 414, 429, 500, 502, 503, 504. `404.astro` and `500.astro` build to `404.html` and `500.html`; the rest are prerendered at `/400/`, `/403/`, … by `[status].astro`. Each page is standalone (no ClientRouter, no persisted reel placeholder, `noindex`) with a single 44px "All galleries" button back to `/`.

`wrangler.jsonc` sets `assets.not_found_handling: "404-page"` so Cloudflare Workers Static Assets serves `404.html` with an HTTP 404 for unknown URLs. On a static host, the other status routes are for completeness/edge mapping and return 200 when opened directly; a Worker or SSR runtime can serve `500.html` (or any status page) with its real status code. In `astro dev`, unknown URLs render `404.astro` with HTTP 404.

## Replacing the seed galleries

All twenty-seven Markdown files in `src/content/galleries/` are placeholder seed content (27 covers fill the 2D grid nicely; the lattice works with any count, repeating covers when there are fewer than the slots). Delete them and add your own. Setting `site` in `astro.config.mjs` to your real domain is recommended before deploying so canonical/OG metadata is correct.
