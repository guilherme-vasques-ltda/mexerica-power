/**
 * How the rail's filled icons are toned. Each icon is painted in `currentColor`;
 * its lighter parts are the same colour at these opacities, so they follow the
 * tab's inactive, hover and active colour without a colour of their own.
 *
 * `railIconContrast.test.ts` measures them against the rail in both themes:
 * inactive in the dark theme every part reaches 4.5:1 and the solid parts 7:1,
 * in the light theme the lighter parts 3:1 and the solid parts 4.5:1.
 */
export const RAIL_ICON_TONE = {
  /** Stats' middle bar. */
  mid: 0.82,
  /** Stats' first bar, Tasks' second pill and what lands in the Inbox. */
  soft: 0.68,
} as const

/** The token an inactive rail icon is drawn in, in both themes (was `text.tertiary`). */
export const RAIL_ICON_INACTIVE_TOKEN = 'text.secondary'
