import { afterEach, expect, test } from 'bun:test'

import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import {
  externalMcpAvailable,
  externalMcpOfficial,
  mexericaExternalMcpConfig,
} from './mexerica-external-mcp'

const KEY = 'MEXERICA_EXTERNAL_MCP'
const original = process.env[KEY]

afterEach(() => {
  if (original === undefined) delete process.env[KEY]
  else process.env[KEY] = original
})

test('connected apps are on by default, and false is the emergency switch', () => {
  delete process.env[KEY]
  expect(mexericaExternalMcpConfig().enabled).toBe(true)

  process.env[KEY] = 'false'
  expect(mexericaExternalMcpConfig().enabled).toBe(false)
})

test('other apps connect only on the official server, and only when switched on', () => {
  const at = (publicUrl: string | undefined, enabled = true) => ({ publicUrl, enabled })

  expect(externalMcpAvailable(at(OFFICIAL_API_URL))).toBe(true)
  expect(externalMcpAvailable(at(OFFICIAL_API_URL, false))).toBe(false)
  expect(externalMcpOfficial(at(OFFICIAL_API_URL, false))).toBe(true)
  for (const other of [undefined, '', 'https://team.example', `${OFFICIAL_API_URL}.example`])
    expect(externalMcpOfficial(at(other))).toBe(false)
})
