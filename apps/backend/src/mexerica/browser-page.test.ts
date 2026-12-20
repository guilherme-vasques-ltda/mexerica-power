import { describe, expect, test } from 'bun:test'

import { BROWSER_PAGE_STYLE, browserPage } from './browser-page'

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((value) => {
    const s = value / 255

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })

  return (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722
}

function contrastRatio(first: string, second: string): number {
  const l1 = luminance(first)
  const l2 = luminance(second)

  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function parseRootVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {}
  const start = block.indexOf(':root{')

  if (start === -1) return vars
  const from = start + ':root{'.length
  const body = block.slice(from, block.indexOf('}', from))

  for (const decl of body.split(';')) {
    const colon = decl.indexOf(':')

    if (colon === -1) continue
    const name = decl.slice(0, colon).trim()
    const value = decl.slice(colon + 1).trim()

    if (name.startsWith('--') && /^#[0-9a-fA-F]{6}$/.test(value)) {
      vars[name.slice(2)] = value
    }
  }

  return vars
}

describe('browserPage theme and contrast', () => {
  test('light and dark text colors meet WCAG AA 4.5:1 contrast', () => {
    const [lightBlock = '', darkBlock = ''] = BROWSER_PAGE_STYLE.split(
      '@media (prefers-color-scheme:dark)',
    )
    const light = parseRootVars(lightBlock)
    const dark = parseRootVars(darkBlock)

    expect(light.card).toBeDefined()
    expect(light.ink).toBeDefined()
    expect(light.muted).toBeDefined()
    expect(dark.card).toBeDefined()
    expect(dark.ink).toBeDefined()
    expect(dark.muted).toBeDefined()

    expect(contrastRatio(light.ink!, light.card!)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(light.muted!, light.card!)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(dark.ink!, dark.card!)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(dark.muted!, dark.card!)).toBeGreaterThanOrEqual(4.5)
  })

  test('uses design-scale 20px card radius and keeps pages free of external URLs', () => {
    const html = browserPage({
      lang: 'pt-BR',
      title: 'Confirmar acesso',
      heading: 'Confirmar acesso',
      body: '<p>Código validado.</p>',
    })

    expect(BROWSER_PAGE_STYLE).toContain('border-radius:20px')
    expect(html).not.toMatch(/https?:\/\//i)
  })

  test('emits dir="rtl" for RTL languages such as Urdu', () => {
    const rtl = browserPage({
      lang: 'ur',
      title: 'شناخت کی تصدیق',
      heading: 'شناخت کی تصدیق',
      body: '<p>ایپ پر واپس جائیں۔</p>',
    })
    const rtlRegional = browserPage({
      lang: 'ur-PK',
      title: 'شناخت کی تصدیق',
      body: '<p>ایپ پر واپس جائیں۔</p>',
    })
    const ltr = browserPage({
      lang: 'pt-PT',
      title: 'Identidade confirmada',
      body: '<p>Volta à app.</p>',
    })

    expect(rtl).toContain('<html lang="ur" dir="rtl">')
    expect(rtlRegional).toContain('<html lang="ur-PK" dir="rtl">')
    expect(ltr).toContain('<html lang="pt-PT">')
    expect(ltr).not.toContain('dir="rtl"')
  })
})
