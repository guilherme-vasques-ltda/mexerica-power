import { expect, test } from 'bun:test'

import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import { externalMcpAvailable, externalMcpOfficial } from './mexerica-external-mcp'

test('other apps connect only on the official server, and only when switched on', () => {
  const at = (publicUrl: string | undefined, enabled = true) => ({ publicUrl, enabled })

  expect(externalMcpAvailable(at(OFFICIAL_API_URL))).toBe(true)
  expect(externalMcpAvailable(at(OFFICIAL_API_URL, false))).toBe(false)
  expect(externalMcpOfficial(at(OFFICIAL_API_URL, false))).toBe(true)
  for (const other of [undefined, '', 'https://team.example', `${OFFICIAL_API_URL}.example`])
    expect(externalMcpOfficial(at(other))).toBe(false)
})
