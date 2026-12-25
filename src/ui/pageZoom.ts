/**
 * Menus and windows can be pinch-zoomed, while the game normally keeps every touch. Reports when
 * the page is zoomed, so the game can give pinches back and the player can always zoom out again.
 */
export function followPageZoom(apply: (zoomed: boolean) => void): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const update = (): void => apply(viewport.scale > 1.01);
  viewport.addEventListener('resize', update);
  return () => viewport.removeEventListener('resize', update);
}
