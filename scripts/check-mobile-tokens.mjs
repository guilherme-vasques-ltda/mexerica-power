#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Verifies that Desktop, iOS, Android, and Extension color tokens stay aligned
// with `design/tokens.json` (generated from packages/design-tokens + lightPalette.ts).
//
// Usage:
//   node scripts/check-mobile-tokens.mjs          # prints drift report (exit 0)
//   node scripts/check-mobile-tokens.mjs --strict # exits 1 if any drift is found

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const strict = process.argv.includes('--strict')

const read = (rel) => readFileSync(resolve(root, rel), 'utf8')
const normHex = (v) => v.trim().toUpperCase()
const tokens = JSON.parse(read('design/tokens.json'))

const dark = tokens.cor.escuro
const light = tokens.cor.claro

function hexFromColorset(rel, appearance) {
  const data = JSON.parse(read(rel))
  const entry = data.colors.find((c) => {
    const isDark = (c.appearances ?? []).some(
      (a) => a.appearance === 'luminosity' && a.value === 'dark',
    )
    return appearance === 'dark' ? isDark : !isDark
  })
  if (!entry) return null
  const { red, green, blue } = entry.color.components
  const byte = (s) => s.replace(/^0x/i, '').padStart(2, '0').toUpperCase()
  return `#${byte(red)}${byte(green)}${byte(blue)}`
}

function matchSwiftAdaptive(src, name) {
  const re = new RegExp(
    `static\\s+let\\s+${name}\\s*=\\s*adaptive\\(light:\\s*0x([0-9A-Fa-f]{6}),\\s*dark:\\s*0x([0-9A-Fa-f]{6})\\)`,
  )
  const m = src.match(re)
  return m ? { light: `#${m[1].toUpperCase()}`, dark: `#${m[2].toUpperCase()}` } : null
}

function matchXmlColor(src, name) {
  const m = src.match(new RegExp(`<color\\s+name="${name}">\\s*(#[0-9A-Fa-f]{6})\\s*</color>`))
  return m ? normHex(m[1]) : null
}

function matchKotlinColor(src, name) {
  const m = src.match(new RegExp(`val\\s+${name}\\s*=\\s*Color\\(0xFF([0-9A-Fa-f]{6})\\)`))
  return m ? `#${m[1].toUpperCase()}` : null
}

function matchSchemeColor(src, scheme, field) {
  const block = src.match(new RegExp(`val\\s+${scheme}\\s*=\\s*\\w+ColorScheme\\(([\\s\\S]*?)\\n\\)`))
  if (!block) return null
  const m = block[1].match(new RegExp(`\\b${field}\\s*=\\s*Color\\(0xFF([0-9A-Fa-f]{6})\\)`))
  return m ? `#${m[1].toUpperCase()}` : null
}

const checks = []
const check = (surface, token, expected, actual) => {
  const exp = normHex(expected)
  const act = actual ? normHex(actual) : 'MISSING'
  checks.push({ surface, token, expected: exp, actual: act, ok: exp === act })
}

// iOS Theme.swift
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
  check('ios/Theme.swift (light)', tokenKey, light[tokenKey], found?.light)
  check('ios/Theme.swift (dark)', tokenKey, dark[tokenKey], found?.dark)
}

// iOS Assets.xcassets
check(
  'ios/LaunchBackground (light)',
  'surface.canvas',
  light['surface.canvas'],
  hexFromColorset('apps/ios/nuphos-ios/Assets.xcassets/LaunchBackground.colorset/Contents.json', 'light'),
)
check(
  'ios/LaunchBackground (dark)',
  'surface.canvas',
  dark['surface.canvas'],
  hexFromColorset('apps/ios/nuphos-ios/Assets.xcassets/LaunchBackground.colorset/Contents.json', 'dark'),
)
check(
  'ios/AccentColor (light)',
  'action.primary',
  light['action.primary'],
  hexFromColorset('apps/ios/nuphos-ios/Assets.xcassets/AccentColor.colorset/Contents.json', 'light'),
)
check(
  'ios/AccentColor (dark)',
  'action.primary',
  dark['action.primary'],
  hexFromColorset('apps/ios/nuphos-ios/Assets.xcassets/AccentColor.colorset/Contents.json', 'dark'),
)

// Android Color.kt & Theme.kt
const ktColor = read('apps/android/app/src/main/java/ai/nuphos/android/ui/theme/Color.kt')
const ktTheme = read('apps/android/app/src/main/java/ai/nuphos/android/ui/theme/Theme.kt')
check('android/Color.kt (light)', 'surface.canvas', light['surface.canvas'], matchKotlinColor(ktColor, 'CanvasLight'))
check('android/Color.kt (dark)', 'surface.canvas', dark['surface.canvas'], matchKotlinColor(ktColor, 'CanvasDark'))
check('android/Color.kt (light)', 'surface.sheet', light['surface.sheet'], matchKotlinColor(ktColor, 'SurfaceLight'))
check('android/Color.kt (dark)', 'surface.sheet', dark['surface.sheet'], matchKotlinColor(ktColor, 'SurfaceDark'))
check('android/Color.kt (light)', 'status.success', light['status.success'], matchKotlinColor(ktColor, 'SuccessLight'))
check('android/Color.kt (dark)', 'status.success', dark['status.success'], matchKotlinColor(ktColor, 'SuccessDark'))
check('android/Color.kt (light)', 'status.danger', light['status.danger'], matchKotlinColor(ktColor, 'DangerLight'))
check('android/Color.kt (dark)', 'status.danger', dark['status.danger'], matchKotlinColor(ktColor, 'DangerDark'))
check('android/Color.kt (light)', 'status.attention', light['status.attention'], matchKotlinColor(ktColor, 'AttentionLight'))
check('android/Color.kt (dark)', 'status.attention', dark['status.attention'], matchKotlinColor(ktColor, 'AttentionDark'))
check('android/Theme.kt (light)', 'action.primary', light['action.primary'], matchSchemeColor(ktTheme, 'LightScheme', 'primary'))
check('android/Theme.kt (dark)', 'action.primary', dark['action.primary'], matchSchemeColor(ktTheme, 'DarkScheme', 'primary'))

// Android night widget colors
const widgetNight = read('apps/android/app/src/main/res/values-night/colors_widget.xml')
check('android/colors_widget (dark)', 'surface.canvas', dark['surface.canvas'], matchXmlColor(widgetNight, 'widget_canvas'))
check('android/colors_widget (dark)', 'surface.sheet', dark['surface.sheet'], matchXmlColor(widgetNight, 'widget_surface'))
check('android/colors_widget (dark)', 'surface.raised', dark['surface.raised'], matchXmlColor(widgetNight, 'widget_card'))
check('android/colors_widget (dark)', 'surface.hover', dark['surface.hover'], matchXmlColor(widgetNight, 'widget_bubble'))
check('android/colors_widget (dark)', 'text.primary', dark['text.primary'], matchXmlColor(widgetNight, 'widget_heading'))
check('android/colors_widget (dark)', 'text.tertiary', dark['text.tertiary'], matchXmlColor(widgetNight, 'widget_muted'))

const failed = checks.filter((c) => !c.ok)
console.log(`Checked ${checks.length} cross-platform color tokens: ${checks.length - failed.length} matched, ${failed.length} drifted.`)
for (const c of failed) {
  console.log(`  DRIFT ${c.surface} :: ${c.token} expected ${c.expected}, got ${c.actual}`)
}
if (strict && failed.length > 0) process.exit(1)
