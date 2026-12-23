#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Verifies iOS and Android color tokens match design/tokens.json (--strict exits 1 on drift).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const strict = process.argv.includes('--strict')

const read = (rel) => readFileSync(resolve(root, rel), 'utf8')
const normHex = (value) => value.trim().toUpperCase()
const hexByte = (value) => value.replace(/^0x/i, '').padStart(2, '0').toUpperCase()
const tokens = JSON.parse(read('design/tokens.json'))

const dark = tokens.cor.escuro
const iosDark = tokens.cor.escuroIos
const light = tokens.cor.claro

const IOS_THEME_LIGHT = 'ios/Theme.swift (light)'
const IOS_THEME_DARK = 'ios/Theme.swift (dark)'
const ANDROID_COLOR_LIGHT = 'android/Color.kt (light)'
const ANDROID_COLOR_DARK = 'android/Color.kt (dark)'
const ANDROID_WIDGET_DARK = 'android/colors_widget (dark)'

function hexFromColorset(rel, appearance) {
  const data = JSON.parse(read(rel))
  const entry = data.colors.find((color) => {
    const isDark = (color.appearances ?? []).some(
      (item) => item.appearance === 'luminosity' && item.value === 'dark',
    )

    return appearance === 'dark' ? isDark : !isDark
  })

  if (!entry) return null

  const { red, green, blue } = entry.color.components

  return `#${hexByte(red)}${hexByte(green)}${hexByte(blue)}`
}

function matchSwiftAdaptive(src, name) {
  const re = new RegExp(
    `static\\s+let\\s+${name}\\s*=\\s*adaptive\\(light:\\s*0x([0-9A-Fa-f]{6}),\\s*dark:\\s*0x([0-9A-Fa-f]{6})\\)`,
  )
  const match = src.match(re)

  return match ? { light: `#${match[1].toUpperCase()}`, dark: `#${match[2].toUpperCase()}` } : null
}

function matchXmlColor(src, name) {
  const match = src.match(new RegExp(`<color\\s+name="${name}">\\s*(#[0-9A-Fa-f]{6})\\s*</color>`))

  return match ? normHex(match[1]) : null
}

function matchKotlinColor(src, name) {
  const match = src.match(new RegExp(`val\\s+${name}\\s*=\\s*Color\\(0xFF([0-9A-Fa-f]{6})\\)`))

  return match ? `#${match[1].toUpperCase()}` : null
}

function matchSchemeColor(src, scheme, field) {
  const block = src.match(
    new RegExp(`val\\s+${scheme}\\s*=\\s*\\w+ColorScheme\\(([\\s\\S]*?)\\n\\)`),
  )

  if (!block) return null

  const match = block[1].match(new RegExp(`\\b${field}\\s*=\\s*Color\\(0xFF([0-9A-Fa-f]{6})\\)`))

  return match ? `#${match[1].toUpperCase()}` : null
}

const checks = []

const check = (surface, token, expected, actual) => {
  const exp = normHex(expected)
  const act = actual ? normHex(actual) : 'MISSING'

  checks.push({ surface, token, expected: exp, actual: act, ok: exp === act })
}

const swiftTheme = read('apps/ios/Shared/Theme.swift')

for (const [swiftName, tokenKey] of [
  ['canvas', 'surface.canvas'],
  ['surface', 'surface.sheet'],
  ['sunken', 'surface.sunken'],
  ['raised', 'surface.raised'],
  ['heading', 'text.primary'],
  ['body', 'text.secondary'],
  ['muted', 'text.tertiary'],
  ['link', 'text.link'],
  ['actionPrimary', 'action.primary'],
  ['textInverse', 'text.inverse'],
  ['success', 'status.success'],
  ['warning', 'status.warning'],
  ['danger', 'status.danger'],
  ['attention', 'status.attention'],
]) {
  const found = matchSwiftAdaptive(swiftTheme, swiftName)

  check(IOS_THEME_LIGHT, tokenKey, light[tokenKey], found?.light)
  check(IOS_THEME_DARK, tokenKey, iosDark[tokenKey], found?.dark)
}

const launchBg = 'apps/ios/nuphos-ios/Assets.xcassets/LaunchBackground.colorset/Contents.json'
const accentColor = 'apps/ios/nuphos-ios/Assets.xcassets/AccentColor.colorset/Contents.json'

check(
  'ios/LaunchBackground (light)',
  'surface.canvas',
  light['surface.canvas'],
  hexFromColorset(launchBg, 'light'),
)
check(
  'ios/LaunchBackground (dark)',
  'surface.canvas',
  iosDark['surface.canvas'],
  hexFromColorset(launchBg, 'dark'),
)
check(
  'ios/AccentColor (light)',
  'action.primary',
  light['action.primary'],
  hexFromColorset(accentColor, 'light'),
)
check(
  'ios/AccentColor (dark)',
  'action.primary',
  iosDark['action.primary'],
  hexFromColorset(accentColor, 'dark'),
)

const ktColor = read('apps/android/app/src/main/java/ai/nuphos/android/ui/theme/Color.kt')
const ktTheme = read('apps/android/app/src/main/java/ai/nuphos/android/ui/theme/Theme.kt')

for (const [tokenKey, lightName, darkName] of [
  ['surface.canvas', 'CanvasLight', 'CanvasDark'],
  ['surface.sheet', 'SurfaceLight', 'SurfaceDark'],
  ['status.success', 'SuccessLight', 'SuccessDark'],
  ['status.danger', 'DangerLight', 'DangerDark'],
  ['status.attention', 'AttentionLight', 'AttentionDark'],
]) {
  check(ANDROID_COLOR_LIGHT, tokenKey, light[tokenKey], matchKotlinColor(ktColor, lightName))
  check(ANDROID_COLOR_DARK, tokenKey, dark[tokenKey], matchKotlinColor(ktColor, darkName))
}

check(
  'android/Theme.kt (light)',
  'action.primary',
  light['action.primary'],
  matchSchemeColor(ktTheme, 'LightScheme', 'primary'),
)
check(
  'android/Theme.kt (dark)',
  'action.primary',
  dark['action.primary'],
  matchSchemeColor(ktTheme, 'DarkScheme', 'primary'),
)

const widgetNight = read('apps/android/app/src/main/res/values-night/colors_widget.xml')

for (const [xmlName, tokenKey] of [
  ['widget_canvas', 'surface.canvas'],
  ['widget_surface', 'surface.sheet'],
  ['widget_card', 'surface.raised'],
  ['widget_bubble', 'surface.hover'],
  ['widget_heading', 'text.primary'],
  ['widget_muted', 'text.tertiary'],
]) {
  check(ANDROID_WIDGET_DARK, tokenKey, dark[tokenKey], matchXmlColor(widgetNight, xmlName))
}

const failed = checks.filter((item) => !item.ok)

console.log(
  `Checked ${checks.length} cross-platform color tokens: ${checks.length - failed.length} matched, ${failed.length} drifted.`,
)

for (const item of failed) {
  console.log(
    `  DRIFT ${item.surface} :: ${item.token} expected ${item.expected}, got ${item.actual}`,
  )
}

if (strict && failed.length > 0) process.exit(1)
