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

/**
 * The page shown, in the dark theme (Ardósia): its rail icon in the brand's Orange on a
 * tile of the same Orange, drawn by `mexerica/shell/ardosia.css`. The light theme keeps
 * `text.primary` on the shared state tints: its Orange (`action.primary`) does not reach
 * 4.5:1 on Cream as an icon.
 */
export const RAIL_ICON_ACTIVE_DARK = {
  /** The icon's colour. */
  icon: 'action.primary',
  /** The tile behind it: this colour at `tileAlpha` over the rail. */
  tile: 'action.primary',
  tileAlpha: 0.2,
} as const
