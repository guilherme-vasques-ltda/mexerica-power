import { describe, expect, test } from 'bun:test'

import { withPlatformTools } from './platform/module'
import { delegationPluginTools, pluginTools } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'u',
  teamId: 't',
  sessionId: 's',
  turnKey: 'k',
  locale: 'en',
} as PreviewToolContext
const deps = { available: () => [] } as never
const resolve = (async () => ({
  botId: 'bot-1',
  sessionId: 's',
  teamId: 't',
  userId: 'u',
})) as never
const extra = {
  definitions: [{ name: 'mexerica_plugin_x' }],
  handlers: () => ({ mexerica_plugin_x: async () => ({ content: [] }) }),
} as never

describe('plugin tools composition', () => {
  test('with the flag off the list is exactly today’s and the platform is never asked', async () => {
    let asked = 0
    const platform = (async () => {
      asked++

      return extra
    }) as never
    const off = await withPlatformTools(
      ctx,
      () => delegationPluginTools(ctx, deps, resolve),
      resolve,
      { platform, enabled: () => false },
    )
    const base = await delegationPluginTools(ctx, deps, resolve)

    const real = await pluginTools(ctx, deps, resolve)

    expect(real.definitions).toEqual(base.definitions)
    expect(off.definitions).toEqual(base.definitions)
    expect(Object.keys(off.handlers(ctx))).toEqual(Object.keys(base.handlers(ctx)))
    expect(asked).toBe(0)
  })

  test('with the flag on the platform tools are added after the existing ones', async () => {
    const on = await withPlatformTools(
      ctx,
      () => delegationPluginTools(ctx, deps, resolve),
      resolve,
      {
        platform: (async () => extra) as never,
        enabled: () => true,
      },
    )

    expect(on.definitions).toEqual([{ name: 'mexerica_plugin_x' }])
    expect(Object.keys(on.handlers(ctx))).toEqual(['mexerica_plugin_x'])
  })

  test('a platform failure leaves the existing tools alone', async () => {
    const failing = (async () => {
      throw new Error('x')
    }) as never
    const on = await withPlatformTools(
      ctx,
      () => delegationPluginTools(ctx, deps, resolve),
      resolve,
      { platform: failing, enabled: () => true },
    )

    expect(on.definitions).toEqual((await delegationPluginTools(ctx, deps, resolve)).definitions)
  })
})
