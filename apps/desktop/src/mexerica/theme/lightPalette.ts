// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'

export const lightOverrides = {
  'surface.canvas': '#F4F5F6',
  'surface.panel': '#F9FAFB',
  'surface.sheet': '#FFFFFF',
  'surface.raised': '#FFFFFF',
  'surface.sunken': '#EEEFF1',
  'surface.hover': '#E9EBED',
  'surface.muted': { color: '#242424', alpha: 0.06 },
  'state.hover': { color: '#242424', alpha: 0.04 },
  'state.selected': { color: '#F47A3F', alpha: 0.14 },
  'text.primary': '#242424',
  'text.secondary': '#494B4E',
  'text.tertiary': '#5E6064',
  'line.control': '#DCDDE0',
  'line.focus': themes.light['action.primary'],
} satisfies Theme

export const mexericaLight: Theme = { ...themes.light, ...lightOverrides }
