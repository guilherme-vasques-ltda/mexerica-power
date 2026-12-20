// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/**
 * Semantic design tokens: named for what they do, never for how they look.
 *
 * This file is the single source for every platform. Desktop reads it through
 * `./tailwind.mjs`; web and mobile generators can read the same object later.
 *
 * Opaque colors are hex. A translucent state is `{ color, alpha }`: it tints
 * whatever surface it sits on, so one hover works on canvas, sheet and raised.
 */

/** @typedef {string | { color: string, alpha: number }} TokenValue */
/** @typedef {Record<string, TokenValue>} Theme */

/** @type {{ light: Theme, dark: Theme }} */
export const themes = {
  light: {
    // Surfaces, from the desk up, in the brand's Cream (Creme).
    'surface.canvas': '#F3E9DA',
    // The box that holds a list beside the canvas.
    'surface.panel': '#FBF2E4',
    'surface.sheet': '#FFF8EE',
    'surface.raised': '#FFFDF9',
    'surface.sunken': '#F0E6D6',
    // Neutral subtle fill for skeletons, inline code, and non-selected chips.
    'surface.muted': { color: '#2A1C14', alpha: 0.06 },
    // Opaque neutral hover fill for controls sitting on opaque surfaces.
    'surface.hover': '#E6DAC6',

    'state.hover': { color: '#2A1C14', alpha: 0.04 },
    // Selection is a wash of the brand's Orange (Laranja).
    'state.selected': { color: '#F58A1F', alpha: 0.16 },

    'text.primary': '#2A1C14',
    'text.secondary': '#5E4E42',
    'text.tertiary': '#6B5A4D',
    'text.inverse': '#FFF8EE',
    // A link in running text: a burnt orange dark enough to read on Cream.
    'text.link': '#9A4805',

    // Lines belong to controls only; areas are separated by surfaces, not dividers.
    'line.control': '#EADFCF',
    'line.focus': '#6B5A4D',
    // The brand's Orange (Laranja) under the top bar, the same in both themes.
    'line.brand': '#F58A1F',

    // The primary action is a burnt orange rather than the brand's Orange: `text.inverse`
    // is also the text on `status.danger` and `status.attention`, so it stays light here,
    // and Cream on the brand's Orange would not reach 4.5:1.
    'action.primary': '#B4530A',

    // The brand's Leaf (Folha), darkened so it reads as text on the light surfaces.
    'status.success': '#3A7023',
    'status.warning': '#A04606',
    'status.danger': '#B91C1C',
    // Something needs the person's attention: unread counts, waiting questions.
    'status.attention': '#B83A0A',

    // Diff marks for color-blind mode: blue for added lines, orange for removed lines.
    'diff.added': '#155C9E',
    'diff.removed': '#9A4A00',

    // Data series and heatmaps: one muted blue, intensity by opacity.
    'data.1': '#2F4F7F',

    // A Bot's character sits on one of these: light tints behind colourful art, white by default.
    'avatar.white': '#FFFFFF',
    'avatar.sand': '#F2E7D3',
    'avatar.peach': '#F8DCCB',
    'avatar.rose': '#F6D5DE',
    'avatar.lilac': '#E5DCF5',
    'avatar.sky': '#D6E6F7',
    'avatar.mint': '#D3EEDF',
    'avatar.sage': '#E1E9D1',
    'avatar.slate': '#E1E4EA',
  },
  dark: {
    // Surfaces, from the desk up, in a slightly cool slate gray (Ardósia), so the brand's
    // Orange is the only warm colour on screen.
    'surface.canvas': '#0F1113',
    'surface.panel': '#1D2024',
    'surface.sheet': '#171A1D',
    'surface.raised': '#23272B',
    'surface.sunken': '#282C31',
    'surface.muted': { color: '#F3F4F6', alpha: 0.08 },
    'surface.hover': '#30353B',

    'state.hover': { color: '#F3F4F6', alpha: 0.05 },
    'state.selected': { color: '#F58A1F', alpha: 0.18 },

    'text.primary': '#F3F4F6',
    'text.secondary': '#AEB4BC',
    'text.tertiary': '#9AA1AA',
    'text.inverse': '#171A1D',
    'text.link': '#F58A1F',

    'line.control': '#32373D',
    'line.focus': '#9AA1AA',
    'line.brand': '#F58A1F',

    // The primary action is the brand's Orange, labelled in the sheet's slate.
    'action.primary': '#F58A1F',

    'status.success': '#7DBB5B',
    'status.warning': '#F5A623',
    // Lifted a shade (was #EF6252) so it keeps 4.5:1 on the slate sunken surface.
    'status.danger': '#F06757',
    'status.attention': '#F47A3F',

    // Diff marks for color-blind mode: blue for added lines, orange for removed lines.
    'diff.added': '#7DB7F2',
    'diff.removed': '#F2A65A',

    'data.1': '#7C9CCB',

    // The characters are drawn for light discs, so the tints stay light in the dark.
    'avatar.white': '#FFFFFF',
    'avatar.sand': '#F2E7D3',
    'avatar.peach': '#F8DCCB',
    'avatar.rose': '#F6D5DE',
    'avatar.lilac': '#E5DCF5',
    'avatar.sky': '#D6E6F7',
    'avatar.mint': '#D3EEDF',
    'avatar.sage': '#E1E9D1',
    'avatar.slate': '#E1E4EA',
  },
}

/** `surface.canvas` → `--color-surface-canvas`. */
export function cssVariable(name) {
  return `--color-${name.replaceAll('.', '-')}`
}

/** `#F5F4F2` → `245, 244, 242`, the channel form Tailwind's opacity modifier needs. */
export function hexToChannels(hex) {
  const value = Number.parseInt(hex.slice(1), 16)

  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].join(', ')
}

/** Whether a token carries its own alpha, so opacity modifiers don't apply to it. */
export function isTranslucent(value) {
  return typeof value === 'object'
}

/** The CSS value a token's variable holds. */
export function cssValue(value) {
  return isTranslucent(value)
    ? `rgba(${hexToChannels(value.color)}, ${value.alpha})`
    : hexToChannels(value)
}
