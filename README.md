# Dawnpedia

A photography portfolio built with **Astro 7**, designed as a **photo-only site — no header, no navigation, no hero, no footer**, with a **light & dark theme toggle**. The homepage is an **infinite curved 3-row marquee**: 27 galleries split into 9 cards per row on desktop (three curved rows of 16:9 covers that bend away from the viewer in Three.js), with rows 1 and 3 drifting left → right and the middle row drifting right → left. Auto motion pauses when you hover a cover, focus anything inside the reel, or press the HUD **Pause** button, and starts paused under reduced motion. On phones it switches to one **vertical** auto-moving column for room (cards drift upward, same shadows/edge fade, pause/focus controls). Selecting a cover **zooms it to fullscreen then goes straight to that gallery's page** — no preview overlay in between. The gallery page opens on the full-screen cover with the gallery info softly vignetted at the bottom-left and a "Scroll ↓" cue, with the navigation already available (transparent over the cover, turning solid on scroll); clicking the cover or scrolling continues to **the frames** showcase first, then **the story**, then a colophon.

All three.js/GSAP code loads only on the homepage, and only when WebGL is available and reduced motion isn't requested — otherwise a server-rendered static reel of real links takes over.

No high-resolution images live in this repository — photo URLs point at external object storage (Cloudflare R2 custom domain, or anything else reachable over HTTPS). The 27 placeholder galleries currently use `picsum.photos` seeds so the site previews richly out of the box; replace them with your own shoots whenever you're ready.

## Quick start

Requires **Node 22.23.4+** (Astro 7's minimum).

```bash
npm install
npm run dev       # http://localhost:4321
npm run check     # astro check (TypeScript + templates)
npm run check:spacing # guard: spacing/type must use rem --space-*/--text-* tokens (4px grid)
npm run build     # static production build to ./dist
npm run preview   # serve the production build locally
```

Dependencies: `astro`, `three` + `@types/three` (homepage 3D curved marquee), `gsap` (tweens for hover / expand / collapse), `@astrojs/check` + `typescript` (dev).

## Project structure

```text
scripts/
└── generate-frontmatter.mjs      # CLI: folder of images + R2 base URL → YAML `photos:` block
src/
├── components/
│   ├── InfiniteReel.astro        # Homepage: canvas stage, loader skeleton, brand mark, hint, HUD,
│   │                             #   static fallback reel
│   ├── PhotoShowcase.astro       # Gallery page: horizontal scroll-snap photo carousel + lightbox
│   └── PhotoLightbox.astro       # Shared native <dialog> lightbox (markup + styles)
├── scripts/
│   ├── reel.ts                   # Homepage controller: boot/modes, HUD/keyboard, direct navigation
│   ├── reel-scene.ts             # Three.js curved 3-row marquee (1 row on phones) + GSAP tweens
│   ├── snap-carousel.ts          # Shared scroll-snap carousel controller (buttons/counter/progress/keys)
│   ├── skeleton.ts               # Image skeleton/shimmer helper for loading media
│   ├── page-transition.ts        # Cover zoom homepage ⇄ gallery transitions + return-card memory
│   └── lightbox.ts               # Shared lightbox controller (open/close/arrows/focus/setPhotos)
├── content.config.ts             # `galleries` collection schema (glob loader + Zod 4)
├── content/
│   └── galleries/
│       └── *.md                  # 27 seed galleries — replace or delete freely
├── layouts/
│   └── BaseLayout.astro          # Minimal shell: skip link + <main> only, metadata, global styles
├── pages/
│   ├── index.astro               # Visually-hidden h1 + JSON payload + <InfiniteReel>
│   └── gallery/
│       └── [slug].astro          # Cover hero (info bottom-left + cue) → The frames → The story → colophon
└── styles/
    └── global.css                # Design tokens, reset, shared helpers
```

## Adding a gallery

1. Create `src/content/galleries/<slug>.md`. The filename becomes the URL: `/gallery/<slug>/`.
2. Add frontmatter matching the schema in `src/content.config.ts`:

   ```yaml
   ---
   title: First Light on the Harbor
   date: 2026-11-08
   location: "Kochi, Kerala"          # optional
   coverImage: "https://media.example.com/galleries/kochi/cover.jpg"
   photos:
     - url: "https://media.example.com/galleries/kochi/IMG_0421.jpg"
       alt: "Fishing boats resting on still water before sunrise"
       caption: "05:42 — the jetty is still asleep."   # optional
       width: 1280                      # optional intrinsic size — reserves the photo's
       height: 720                      # exact aspect ratio reserved in the showcase (no layout shift)
   ---
   ```

   - **Cover = 16:9.** The cover appears on the homepage reel card, opens the gallery page as a full-bleed edge-to-edge image (`object-fit: cover`, no blurred backdrop or background margins, with a minimal vignette and the gallery info bottom-left), and is the first slide of "The frames" showcase/lightbox (shown whole there). Make it 16:9 (e.g. 1600×900); any other ratio still works (centre-cropped in the 16:9 reel card and cover hero, shown whole in the showcase).
   - **Photos keep their own shape.** The showcase carousel shows photos at their natural aspect ratio — 16:9 seed photos are 1280×720, but portrait, square or panorama uploads render as-is, never cropped. Supplying matching `width`/`height` just lets the slide/box reserve that ratio before the image loads; never put wrong dimensions (omit instead and the media sizes itself on load).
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
- Starter `alt` text is derived from the filename — edit it to be descriptive.
- Pass `--captions` to also emit an empty `caption: ""` line per photo. (`width`/`height` are optional — add them if you want the ratio reserved before load.)

Also available as `npm run generate:frontmatter -- <image-dir> <r2-base-url>`.

## Notes on Astro 7 specifics

- Content collections are configured in `src/content.config.ts` with the `glob` loader (`src/content/config.ts` is the removed legacy location).
- Diary bodies are rendered with `render(entry)` from `astro:content` (`entry.render()` no longer exists).
- The schema imports `z` from `astro/zod` (Zod 4); `z.url()` replaces the deprecated `z.string().url()`.

## How the homepage reel behaves

- **Live mode:** boots only when WebGL exists and `prefers-reduced-motion` is not `reduce`. A paper loader with a percentage bar tracks cover-texture preloading (each cover has a 7 s timeout, then falls back to branded gradient artwork with the gallery title). Then the Three.js scene fades in over a **neo-Swiss gradient backdrop** (diagonal split + warm washes, token-driven for light and dark; the WebGL canvas is transparent so the photos themselves stay unfiltered).
- **Cards & rows:** 27 galleries; desktop renders **3 auto-moving curved rows** of 9 cards sized for ~4–5 cards across (`cardW ≈ min(27% of visible width, vertically capped so 3 rows fit between chrome and HUD)`, 16:9), each card bent in depth by the Three.js vertex shader (`world.z += world.x² · uCurve`) with a **soft rounded-SDF shadow plane** underneath and a smooth **edge fade** near the row/viewport edges (cards + shadow dissolve and re-enter from the opposite side at alpha 0 — no hard pop). Rows 0 and 2 drift **left → right**, row 1 drifts **right → left**, wrapping forever; speed is brisk (~92 px/s desktop, converted to slots/sec). **Phones (≤720px)** render a **single vertical column** of all 27 larger cards, drifting upward (~78 px/s, curved along y) for room. **Portrait tablets (iPad mini/Air/Pro and similar)** keep the 3 horizontal rows but use bigger cards (42% of visible width) with a compact row spacing (row centres 1.5× card height, ~half a card height between rows) centred between the brand stack and the HUD, so tall iPad viewports have neither huge top/bottom voids nor overly wide gaps between rows. A single decorative **sun seal + Dawnpedia + photo diaries** mark sits fixed top-centre, with "Select a cover — open its diary" directly **below** it; soft paper fades behind the top stack and bottom HUD keep them readable over any photo. A 44px **light/dark theme toggle** sits in the homepage's bottom HUD next to the right arrow while live (matching HUD buttons; fits down to 320px), and is fixed top-right on gallery pages and static/reduced-motion fallback, aligned to the content container's right edge and vertically centred with the gallery nav row.
- **Motion pause (WCAG 2.2.2):** the marquee pauses while hovering a cover (`onHover` hit test), while keyboard focus is anywhere inside the reel (`focusin`/`focusout`), and via the 44px **Pause/Play** HUD button (`aria-pressed`, dynamic label). Reduced motion never boots the WebGL scene and shows the static fallback. Returning from a gallery resumes motion.
- **Infinite + controls:**
  - Hovering a cover lifts/scales it and shows a pointer cursor; clicks select it, taps work on touch; no drag/wheel scrolling or heavy spring — the rows drift themselves.
  - HUD bottom bar (true `1fr auto 1fr` grid so the info block sits at exact viewport centre): left Pause/Play + Prev, centred active gallery title + `NN / 27 · location · date · frames` in a **fixed-width info block** (`clamp(17rem, 34vw, 30rem)`; on phones `auto minmax(0, 1fr) auto` fills the fixed space between equal button groups), right Next + the theme toggle. Long titles/locations truncate with ellipsis instead of resizing the centre column, so the HUD never shifts as projects change. **No Open gallery button on the homepage** — clicking a cover, `Enter`, or Prev/Next + Enter opens the gallery. Prev/Next (or arrow keys) select a project and `ensureVisible()` centres it in its row while motion is paused; hover silently updates the HUD title. A polite live region announces keyboard/HUD selections (not auto drift or hover).
  - Keyboard on the focused stage (focus pauses motion): `←/↑` previous, `→/↓` next, `Home`/`End` first/last, `Enter` opens the active gallery page with the shader zoom.
- **Seamless ClientRouter flow + persisted reel (no loading):** Astro's `<ClientRouter />` swaps homepage and gallery pages without a full reload. The live `.reel` host (`transition:persist="home-reel"`) stays mounted (hidden + paused) behind the gallery and is moved straight back on return — covers/textures/WebGL context are never re-created and **no loader appears**.
  - **Forward:** click / Enter / Open gallery plays the **reference shader morph** on the live WebGL reel — the selected card's four corners pull to the viewport corners with a 0.05s stagger over 0.8s while curvature flattens and siblings fade — then navigates **straight to `/gallery/<slug>/`** (prefetched HTML) where the cover settles in with the info/cue rising. No preview overlay exists.
  - **Reverse:** back links let ClientRouter return to the homepage while the scene is still expanded, then `scene.collapse()` plays the **real reference reverse morph** on that persisted scene — corners tween back, curvature returns, sibling cards fade in — instantly, with the same gallery still active. Browser back/forward behaves identically via population state. Direct gallery visits fall back to a normal load that re-centres the reel via the stored return slug.
- **Static / fallback mode** (no JS, reduced motion, no WebGL, boot failure, or WebGL context loss): a server-rendered snap reel of all 27 real cards (16:9 covers, title + tag, `01`…`27` badge) linking to each gallery page — horizontal on desktop/landscape, a vertical full-width stack on portrait phones. Never auto-moves. With JS active the same cover-zoom transition plays; reduced motion navigates instantly. Nothing loads from Three.js/GSAP in this mode.
- **Loader:** only shown while the scene boots; boot has a 15 s timeout and failure leaves the static reel in place.

## Why horizontal (and what stays vertical)

For a full-page gallery like the reference, **horizontal is the right outer axis**:

- A row of cards is a film reel — cards wrap left↔right naturally forever; an infinite *vertical* loop reads like a broken social feed with no sense of progress.
- A 16:9 screen shows 3 cards at once instead of 1–2, and the x² depth curve is natural horizontally (cards recede left/right).
- A normal vertical mouse wheel still drives it (Observer maps `deltaY` → horizontal scroll), touch swipe matches the OS gallery gesture, and `overscroll-behavior-x: contain` + drag thresholds keep browser back-swipe/scroll from fighting it.
- The model flows naturally: **curved multi-row cover marquee → full-screen cover with the gallery info and scroll cue → horizontal frame showcase → vertical diary story → colophon** on `/gallery/<slug>/`. Vertical is reserved for reading.

## How the detail page behaves

- **Cover first, with gallery info bottom-left:** the first screen is the full-bleed, edge-to-edge cover photograph (`object-fit: cover`, unfiltered) filling `100dvh` with no backdrop copy or background-colour margins. A **minimal vignette** darkens just the bottom-left corner so the gallery info — small uppercase `date · location · N frames` meta in peach above the serif `<h1>` title in warm white — stays readable over any photograph. While the cover loads, the full-screen stage shimmers as a skeleton. A 44px **"Scroll ↓"** pill sits bottom-centre (bobbing gently; still under reduced motion). **The whole cover is clickable** — tapping/clicking anywhere on it (or the cue) scrolls smoothly straight to the diary; the diary itself follows immediately.
- **Navigation is always there:** a comfortable-padded (~75px) fixed nav (← All galleries + compact gallery title) is **immediately usable over the cover**, transparent with light text; once the cover has been scrolled away it transitions to the solid blurred-paper bar with ink text. There is no separate header block — the info lives on the cover. Scrolling back to the top turns it transparent again. Reduced motion switches instantly; without JS it is a plain static top bar.
- **Entering animation:** with JS and motion allowed, the cover settles in and the info/cue rise on load; scrolling down reveals each block once as it enters the viewport — showcase head → photo track → controls → progress bar (staggered fade + 32px rise), then the story column, then the colophon content. Reduced motion (or no JS) shows everything immediately.
- Order: cover hero (info + vignette + scroll cue) → **The frames** showcase first (small heading + `Swipe or use ← →` hint + cover-first horizontal carousel) → **The story** diary column below a top rule → **colophon** (sun seal, "Dawnpedia · photo diaries", title/location/date/frames meta, a short note, 44px "All galleries" + "Back to top" pills, generous bottom padding) so the page closes gently instead of stopping abruptly. In-page jumps (cover click, cue, "Back to top") use a **weighted scroll** — a short held beat (~150ms) then a long ease-in-out (950ms–1.75s depending on distance) with real weight; cancelled by wheel/touch/keys. Reduced motion jumps instantly.
- Photo carousel: **slide 01 is the cover**, followed by every gallery photo at its natural ratio (`min(86vw, 66vh×w/h)` boxes; seed 1280×720 → 1173×660 at 1440×1000; 335×189 on a 390px phone; gallery with 12 photos → `01 / 13`). No caption paragraphs under photos — just a dark `01` index pill on the image; captions live in the lightbox. Hover lift/zoom; 44px Prev/Next arrows, live counter and thin progress bar; swipe or `←/→/Home/End`; long jumps instant; clicking a photo opens the shared lightbox (no project link), starting with the cover.
- Story: `65ch` column below a top rule — `<h2>The story</h2>`, Markdown diary with drop cap.
- Lightbox fixes: clicking the outer edge of a hover-scaled Prev/Next arrow no longer closes the viewer (only clicks outside the lightbox content do), and nav taps are debounced so one touch tap advances exactly one photo.

## Loading skeletons

Images that are still downloading never leave empty gaps: the homepage loader shows three shimmering skeleton cards while cover textures load; the cover hero, fallback covers, showcase photos, and the shared lightbox image (light shimmer on paper, dark shimmer on dark surfaces) show skeleton placeholders until each photo arrives, then fade the image in. Failed images fall back to a flat tone. Skeletons are visual only, keep the image's `alt` in the accessibility tree, and stop animating under `prefers-reduced-motion: reduce` (static tone instead).

## Accessibility notes (WCAG 2.2 AA baseline)

The full policy lives in [`AGENTS.md`](./AGENTS.md#accessibility--wcag-compliance-wcag-22-aa). Highlights:

- **No auto-moving content anywhere** — the reel and carousels only move on user input, so WCAG 2.2.2 Pause/Stop/Hide is not triggered; there is no pause button.
- **Light & dark mode:** default follows the system `prefers-color-scheme` (or a saved `localStorage` choice), with a 44px theme toggle (in the live homepage HUD; fixed top-right on gallery pages and fallbacks) and palette tokens for warm dark paper; no flash on load, the WebGL reel background follows the theme live, and toggling flips all colours atomically (transitions are suppressed for the flip so nav/text/background never show halfway colours). Text/token contrast stays WCAG AA in both themes (cover hero/lightbox remain intentionally dark).
- **Reduced motion:** `prefers-reduced-motion: reduce` skips Three.js/GSAP entirely — static snap reel of 27 real links, no auto-motion; ClientRouter still swaps pages client-side but cover shader/entrance animations, weighted scroll and cue bob are skipped (instant, no `from-home` class); skeleton shimmer, lightbox and carousel animations are off.
- **No WebGL / context loss:** same static reel with links that navigate straight to `/gallery/<slug>/`. **No JS:** server-rendered links navigate straight to `/gallery/<slug>/`.
- **Keyboard:** skip link first; live reel exposes a focusable carousel region (`←/→/Home/End/Enter`) plus 44px Pause/Prev/Next and the HUD theme toggle; gallery pages then reach the top-right theme toggle, nav back link, cover cue, showcase Prev/Next arrows, showcase photo buttons (with `←/→/Home/End`), colophon links and shared lightbox; the gallery nav back link is available immediately (never inert), as are the cover cue, showcase Prev/Next arrows, showcase photo buttons (with `←/→/Home/End`), colophon links and shared lightbox; the lightbox wraps Tab (Close → Prev → link → Next → Close) and restores focus. On portrait phones the reel responds to up/down swipes (and the HUD buttons/keys still work).
- **Contrast:** paper ink 15.3:1 / muted ≥ 5.3:1; cover info sits on a bottom-left ink vignette (≥ 8:1 title, ≥ 5:1 peach meta over a worst-case white cover); showcase index badges ≥ 5:1; lightbox controls/caption 8:1+; controls/focus rings ≥ 3:1.
- **Targets:** every control (HUD buttons, Open gallery, cover scroll cue, back link, lightbox controls, carousel buttons, colophon pills) is ≥ 44×44 CSS px; canvas uses `touch-action: none`; falls back to `touch-action: manipulation` on controls.
- **Semantics:** `<h1>` per page (visually hidden on the homepage; visible on the cover hero for gallery pages), gallery page heading order `h1 → h2 The frames → h2 The story`, labelled carousel region, live status for active project (`Project N of 27: title. tag`) and counters, decorative canvas `aria-hidden`, brand mark a labelled `role="img"` with no controls, labelled "Open photo: …" showcase buttons.

## Replacing the seed galleries

All twenty-seven Markdown files in `src/content/galleries/` are placeholder seed content (27 = 3 rows × 9 on desktop) — delete them and add your own (the marquee distributes however many galleries exist across 3 rows / 1 phone row). Setting `site` in `astro.config.mjs` to your real domain is recommended before deploying so canonical/OG metadata is correct.
