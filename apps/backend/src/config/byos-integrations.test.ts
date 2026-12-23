import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { chatConnectAvailable } from '@/mexerica/chat-connect'

import { byosIntegrationsConfig } from './byos-integrations'

const saved = process.env.MEXERICA_CHAT_CONNECT
const publicUrl = config.agent.publicBackendUrl

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_CHAT_CONNECT
  else process.env.MEXERICA_CHAT_CONNECT = saved
  config.agent.publicBackendUrl = publicUrl
})

const plugins = { mexericaComposioCatalog: true, composio: { apiKey: 'k' } }

test('connecting from the chat is on wherever Mexerica Plugins work, unless the flag turns it off', () => {
  config.agent.publicBackendUrl = 'https://api.example.test'
  delete process.env.MEXERICA_CHAT_CONNECT
  const { mexericaChatConnect } = byosIntegrationsConfig()

  expect(mexericaChatConnect).toBe(true)
  expect(chatConnectAvailable({ ...plugins, mexericaChatConnect })).toBe(true)
  expect(
    chatConnectAvailable({ ...plugins, mexericaChatConnect, mexericaComposioCatalog: false }),
  ).toBe(false)
  expect(chatConnectAvailable({ ...plugins, mexericaChatConnect, composio: {} })).toBe(false)

  process.env.MEXERICA_CHAT_CONNECT = ''
  expect(byosIntegrationsConfig().mexericaChatConnect).toBe(true)
  process.env.MEXERICA_CHAT_CONNECT = 'false'
  expect(byosIntegrationsConfig().mexericaChatConnect).toBe(false)
})
