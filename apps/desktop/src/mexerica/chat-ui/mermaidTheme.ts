import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import { graphite, porcelain } from '../theme/classicPalettes.ts'
import { mexericaLight } from '../theme/lightPalette.ts'
import { STYLE_ATTRIBUTE } from '../theme/style.ts'

import { SELF_CONTAINED_CONFIG } from './selfContainedDiagrams.ts'

import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'
import type { AppStyle } from '../theme/style.ts'
import type { MermaidOptions } from 'streamdown'

export type MermaidConfig = NonNullable<MermaidOptions['config']>

export type ThemeMode = 'light' | 'dark'
export type MermaidThemeKey = `${AppStyle}:${ThemeMode}`

const APP_FONT_FAMILY =
  "'Nunito Variable', -apple-system, BlinkMacSystemFont, 'Inter', system-ui, sans-serif"

function opaqueColor(theme: Theme, key: string): string {
  if (!Object.prototype.hasOwnProperty.call(theme, key)) {
    throw new Error(`Missing design token for Mermaid theme: ${key}`)
  }
  const value = theme[key]

  return typeof value === 'string' ? value : value.color
}

function paletteFor(mode: ThemeMode, style: AppStyle): Theme {
  if (style === 'classic') return mode === 'light' ? porcelain : graphite

  return mode === 'light' ? mexericaLight : themes.dark
}

/** Builds Mermaid themeVariables from the active Mexerica/Classic light/dark palette. */
export function buildMermaidThemeVariables(
  mode: ThemeMode,
  style: AppStyle = 'mexerica',
): Record<string, string | boolean> {
  const palette = paletteFor(mode, style)
  const bg = opaqueColor(palette, 'surface.sheet')
  const surfaceRaised = opaqueColor(palette, 'surface.raised')
  const surfacePanel = opaqueColor(palette, 'surface.panel')
  const surfaceSunken = opaqueColor(palette, 'surface.sunken')
  const surfaceCanvas = opaqueColor(palette, 'surface.canvas')
  const textPrimary = opaqueColor(palette, 'text.primary')
  const textSecondary = opaqueColor(palette, 'text.secondary')
  const textTertiary = opaqueColor(palette, 'text.tertiary')
  const textInverse = opaqueColor(palette, 'text.inverse')
  const lineControl = opaqueColor(palette, 'line.control')
  const actionPrimary = opaqueColor(palette, 'action.primary')
  const statusSuccess = opaqueColor(palette, 'status.success')
  const statusWarning = opaqueColor(palette, 'status.warning')
  const statusDanger = opaqueColor(palette, 'status.danger')
  const statusAttention = opaqueColor(palette, 'status.attention')
  const dataPrimary = opaqueColor(palette, 'data.1')

  return {
    darkMode: mode === 'dark',
    fontFamily: APP_FONT_FAMILY,
    background: bg,
    mainBkg: surfaceRaised,
    primaryColor: surfaceSunken,
    primaryTextColor: textPrimary,
    primaryBorderColor: actionPrimary,
    secondaryColor: surfacePanel,
    secondaryTextColor: textPrimary,
    secondaryBorderColor: lineControl,
    tertiaryColor: surfaceCanvas,
    tertiaryTextColor: textSecondary,
    tertiaryBorderColor: lineControl,
    lineColor: textTertiary,
    textColor: textPrimary,
    nodeBorder: actionPrimary,
    clusterBkg: surfacePanel,
    clusterBorder: lineControl,
    defaultLinkColor: textTertiary,
    edgeLabelBackground: bg,
    titleColor: textPrimary,
    // Sequence diagrams
    actorBkg: surfaceRaised,
    actorBorder: actionPrimary,
    actorTextColor: textPrimary,
    actorLineColor: lineControl,
    signalColor: textSecondary,
    signalTextColor: textPrimary,
    labelBoxBkgColor: surfaceSunken,
    labelBoxBorderColor: lineControl,
    labelTextColor: textPrimary,
    loopTextColor: textSecondary,
    noteBkgColor: surfaceSunken,
    noteBorderColor: statusWarning,
    noteTextColor: textPrimary,
    activationBkgColor: surfaceSunken,
    activationBorderColor: actionPrimary,
    // Gantt charts
    gridColor: lineControl,
    sectionBkgColor: surfacePanel,
    altSectionBkgColor: surfaceSunken,
    sectionBkgColor2: surfacePanel,
    taskBkgColor: actionPrimary,
    taskBorderColor: actionPrimary,
    taskTextColor: textInverse,
    taskTextOutsideColor: textPrimary,
    taskTextDarkColor: textPrimary,
    taskTextLightColor: textInverse,
    activeTaskBkgColor: dataPrimary,
    activeTaskBorderColor: dataPrimary,
    doneTaskBkgColor: statusSuccess,
    doneTaskBorderColor: statusSuccess,
    critBkgColor: statusDanger,
    critBorderColor: statusDanger,
    todayLineColor: statusAttention,
  }
}

/** Builds a strict Mermaid configuration matching the active theme and app font. */
export function buildMermaidConfig(mode: ThemeMode, style: AppStyle = 'mexerica'): MermaidConfig {
  return {
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    suppressErrorRendering: true,
    ...SELF_CONTAINED_CONFIG,
    fontFamily: APP_FONT_FAMILY,
    themeVariables: buildMermaidThemeVariables(mode, style),
  }
}

/** Reads the active light/dark mode and app style from the root HTML element. */
export function readDocumentThemeKey(
  root: Element | undefined = typeof document === 'undefined'
    ? undefined
    : document.documentElement,
): MermaidThemeKey {
  if (!root) return 'mexerica:dark'
  const mode: ThemeMode = root.classList.contains('light') ? 'light' : 'dark'
  const style: AppStyle = root.getAttribute(STYLE_ATTRIBUTE) === 'classic' ? 'classic' : 'mexerica'

  return `${style}:${mode}`
}

export function parseThemeKey(key: MermaidThemeKey): { style: AppStyle; mode: ThemeMode } {
  const [style, mode] = key.split(':') as [AppStyle, ThemeMode]

  return { style, mode }
}
