// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Classic style: Porcelain (light) and Graphite (dark). Same keys and formats as
// packages/design-tokens themes, applied over them by classic.css. Desktop only, so the
// mobile generators keep reading the Mexerica themes.
import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'

const avatars = (theme: Theme): Theme =>
  Object.fromEntries(Object.entries(theme).filter(([name]) => name.startsWith('avatar.')))

export const porcelain: Theme = {
  'surface.canvas': '#EFF2F6',
  'surface.panel': '#F7F9FB',
  'surface.sheet': '#FFFFFF',
  'surface.raised': '#FFFFFF',
  'surface.sunken': '#E9EDF2',
  'surface.muted': { color: '#1D2533', alpha: 0.06 },
  'surface.hover': '#E1E6ED',
  'state.hover': { color: '#1D2533', alpha: 0.04 },
  'state.selected': { color: '#76A1F9', alpha: 0.16 },
  'text.primary': '#1D2533',
  'text.secondary': '#506078',
  'text.tertiary': '#546378',
  'text.inverse': '#FFFFFF',
  'text.link': '#204C97',
  'line.control': '#D5DCE6',
  'line.focus': '#506078',
  'line.brand': '#204C97',
  'action.primary': '#204C97',
  'status.success': '#286448',
  'status.warning': '#7A4F00',
  'status.danger': '#A83245',
  'status.attention': '#274982',
  'diff.added': '#1F5AA6',
  'diff.removed': '#8A4B00',
  'data.1': '#315A9F',
  ...avatars(themes.light),
}

export const graphite: Theme = {
  'surface.canvas': '#141516',
  'surface.panel': '#26292B',
  'surface.sheet': '#202224',
  'surface.raised': '#2C2F32',
  'surface.sunken': '#323538',
  'surface.muted': { color: '#F0F1F2', alpha: 0.08 },
  'surface.hover': '#3A3E41',
  'state.hover': { color: '#F0F1F2', alpha: 0.05 },
  'state.selected': { color: '#36A777', alpha: 0.18 },
  'text.primary': '#F0F1F2',
  'text.secondary': '#B4BBC0',
  'text.tertiary': '#A3ABB0',
  'text.inverse': '#102D24',
  'text.link': '#ABD7C6',
  'line.control': '#3A4042',
  'line.focus': '#B4BBC0',
  'line.brand': '#ABD7C6',
  'action.primary': '#ABD7C6',
  'status.success': '#A8D5AE',
  'status.warning': '#E8C57A',
  'status.danger': '#FFA7AB',
  'status.attention': '#B6E8D4',
  'diff.added': '#8FBEFF',
  'diff.removed': '#F0B36A',
  'data.1': '#A5C5F4',
  ...avatars(themes.dark),
}
