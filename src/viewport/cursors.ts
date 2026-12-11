// Custom cursors (white with a dark outline so they show on any background).
const svg = (body: string, hx: number, hy: number, fallback: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32' fill='none' stroke-linecap='round' stroke-linejoin='round'>` +
      `<g stroke='#111' stroke-width='5'>${body}</g><g stroke='#fff' stroke-width='2.2'>${body}</g></svg>`,
  )}") ${hx} ${hy}, ${fallback}`;

export const CURSORS = {
  /** Shown while the middle button rotates the view. */
  rotate: svg(
    "<path d='M24.5 12A9.5 9.5 0 1 0 25 19'/><path d='M25 6v6.5h-6.5'/>",
    16,
    16,
    "move",
  ),
  /** Next click places a sketch on a plane or face. */
  placeSketch: svg(
    "<path d='M3 3v9M3 3h9'/><path d='M12 24l7 4 11-6-7-4z'/><path d='M20 8l4 4-7 7h-4v-4z'/>",
    3,
    3,
    "crosshair",
  ),
  crosshair: svg("<path d='M16 4v9M16 19v9M4 16h9M19 16h9'/>", 16, 16, "crosshair"),
};
