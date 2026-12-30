/**
 * Run a page initializer on first load and again after every Astro
 * ClientRouter swap (astro:page-load fires on both), replacing the repeated
 * `init(); document.addEventListener('astro:page-load', init);` boilerplate.
 */
export function onPageLoad(init: () => void): void {
  init();
  document.addEventListener('astro:page-load', init);
}
