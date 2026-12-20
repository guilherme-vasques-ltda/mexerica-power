import { describe, expect, test } from 'bun:test'

import { brandText } from './brand'

describe('brandText (server error/notice text)', () => {
  test('shows the brand where the upstream product word stands alone', () => {
    expect(brandText('Nuphos cannot assume this role.')).toBe('Mexerica cannot assume this role.')
    expect(brandText('Channel administration is enforced by Nuphos.')).toBe(
      'Channel administration is enforced by Mexerica.',
    )
  })

  test('leaves identifiers merely containing the word untouched', () => {
    const technical =
      'nuphos-tools NUPHOS_API_URL https://api.nuphos.ai/teams/t1 nuphos:team:x NuphosDashboard'

    expect(brandText(technical)).toBe(technical)
  })

  test('a word a translation hyphenates to it shows the brand too', () => {
    expect(brandText('Dein Nuphos-Plan')).toBe('Dein Mexerica-Plan')
    expect(brandText('Nuphos-এ ফিরে যান')).toBe('Mexerica-এ ফিরে যান')
    expect(brandText('Nuphos-Setup.exe X-Nuphos-Device-Id')).toBe(
      'Nuphos-Setup.exe X-Nuphos-Device-Id',
    )
  })
})
