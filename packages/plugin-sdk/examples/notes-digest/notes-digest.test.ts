import { PluginDenied } from '@mexerica/plugin-sdk'
import { createTestContext } from '@mexerica/plugin-sdk/testing'
import { describe, expect, test } from 'bun:test'

import { ADD_TOOL, DIGEST_TOOL, createHandlers, manifest } from './index'

import { isReadOnlyTool, toolNeedsApproval, validateManifest } from '@mexerica/plugin-sdk'

const setup = (settings = {}) => {
  const test_ = createTestContext(manifest, { settings })

  return { ...test_, handlers: createHandlers(test_.ctx) }
}

describe('manifest', () => {
  test('is valid v1 and survives a JSON round trip', () => {
    expect(validateManifest(JSON.parse(JSON.stringify(manifest)))).toEqual({ ok: true, manifest })
  })

  test('the read tool needs no approval and the write tool does', () => {
    const [read, write] = manifest.tools

    expect(isReadOnlyTool(read!)).toBe(true)
    expect(toolNeedsApproval(read!)).toBe(false)
    expect(toolNeedsApproval(write!)).toBe(true)
  })

  test('declares no network, secret or route', () => {
    expect(manifest.http.hosts).toEqual([])
    expect(manifest.secrets).toEqual([])
    expect(manifest.routes).toEqual([])
  })
})

describe('handlers', () => {
  test('add stores a note and the digest reads it back', async () => {
    const { handlers, stored, logs } = setup()

    await handlers[ADD_TOOL]!({ title: 'Plan the offsite', tag: 'team' })
    await handlers[ADD_TOOL]!({ title: 'Buy coffee' })

    expect(await handlers[DIGEST_TOOL]!({})).toEqual({
      count: 2,
      notes: [
        { title: 'Plan the offsite', tag: 'team' },
        { title: 'Buy coffee', tag: null },
      ],
    })
    expect(await handlers[DIGEST_TOOL]!({ tag: 'team' })).toMatchObject({ count: 1 })
    expect(Object.keys(stored().notes!)).toHaveLength(2)
    expect(logs.map((l) => l.event)).toContain('note.added')
  })

  test('the digest size comes from settings', async () => {
    const { handlers } = setup({ 'digest-size': 1 })

    await handlers[ADD_TOOL]!({ title: 'a' })
    await handlers[ADD_TOOL]!({ title: 'b' })
    expect(await handlers[DIGEST_TOOL]!({})).toMatchObject({ count: 1 })
  })

  test('bad input is refused with a closed reason', async () => {
    const { handlers } = setup()

    for (const input of [{}, { title: '' }, { title: 'x'.repeat(500) }, { title: 'a', tag: 3 }])
      await expect(handlers[ADD_TOOL]!(input as never)).rejects.toMatchObject({
        reason: 'invalid_input',
      })
    await expect(handlers[DIGEST_TOOL]!({ tag: '' })).rejects.toBeInstanceOf(PluginDenied)
  })

  test('a cancelled instance does nothing', async () => {
    const { handlers, cancel } = setup()

    cancel()
    await expect(handlers[ADD_TOOL]!({ title: 'late' })).rejects.toMatchObject({
      reason: 'cancelled',
    })
  })
})
