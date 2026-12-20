import { describe, expect, test } from 'bun:test'

import { chatVisualsGuide } from './visuals-guide'

import type { ChatPreviewSettings, ChatPreviewSettingsStore } from './previews-settings'

const store = (settings: Partial<ChatPreviewSettings> | Error): ChatPreviewSettingsStore => ({
  read: () =>
    settings instanceof Error
      ? Promise.reject(settings)
      : Promise.resolve({ linkPreviews: true, maps: true, visuals: true, ...settings }),
  save: () => Promise.resolve(),
})

describe('chatVisualsGuide', () => {
  test('a Bot with a working folder is told when and how to show a visual', async () => {
    const guide = await chatVisualsGuide('t1', store({}))

    expect(guide).toStartWith('# Visuals in your answers')
    for (const part of [
      'before-and-after',
      '```mermaid',
      'headless browser',
      'only when your own model generates images',
      '`assets/`',
      '![what it shows](assets/name.png)',
      'fictional data',
    ])
      expect(guide).toContain(part)
  })

  test('the team switch turns it off, and so does a store that cannot answer', async () => {
    expect(await chatVisualsGuide('t1', store({ visuals: false }))).toBeNull()
    expect(await chatVisualsGuide('t1', store(new Error('down')))).toBeNull()
    expect(await chatVisualsGuide(undefined, store({}))).toBeNull()
  })

  test('the guide names no internal piece the person must not see', async () => {
    const guide = (await chatVisualsGuide('t1', store({}))) ?? ''

    expect(guide).not.toMatch(/mcp__|Composio|Mexerica Engine|_reply-images/u)
  })
})
