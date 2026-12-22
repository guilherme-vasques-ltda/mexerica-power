import { describe, expect, test } from 'bun:test'

import { createTestContext, validManifest } from './testing'

const manifest = validManifest({
  settings: [{ key: 'limit', type: 'number', label: 'Limit', default: 5 }],
})

describe('createTestContext', () => {
  test('storage is plain equality and copies what it keeps', async () => {
    const { ctx, stored } = createTestContext(manifest)
    const notes = ctx.storage.collection('notes')
    const value = { tag: 'a' }

    await notes.put('n1', value)
    value.tag = 'changed'
    expect(await notes.get('n1')).toEqual({ tag: 'a' })
    expect(await notes.find({ tag: 'b' })).toEqual([])
    expect(stored()).toEqual({ notes: { n1: { tag: 'a' } } })
    await notes.delete('n1')
    expect(await notes.get('n1')).toBeUndefined()
  })

  test('settings start from the declared defaults', async () => {
    const { ctx } = createTestContext(manifest, { settings: { extra: true } })

    expect(await ctx.settings.get()).toEqual({ limit: 5, extra: true })
    await ctx.settings.update({ limit: 9 })
    expect((await ctx.settings.get()).limit).toBe(9)
  })

  test('network, secrets and the rest are refused like the host refuses them', async () => {
    const { ctx } = createTestContext(manifest)

    await expect(ctx.http.fetch({ url: 'https://api.example.com' })).rejects.toMatchObject({
      reason: 'network_unavailable',
    })
    expect(await ctx.secrets.has('NOTES_TOKEN')).toBe(false)
    expect(() => ctx.jobs.schedule({ id: 'a', everySeconds: 60 })).toThrow('not_available')
  })

  test('grants answer only for what the test lists, and cancel stops storage', async () => {
    const { ctx, cancel, logs } = createTestContext(manifest, { grants: ['read:notes'] })

    expect(await ctx.grants.check('read', 'notes')).toBe(true)
    expect(await ctx.grants.check('send', 'notes')).toBe(false)
    ctx.logger.warn('seen', { n: 1 })
    expect(logs).toEqual([{ level: 'warn', event: 'seen', fields: { n: 1 } }])
    cancel()
    await expect(ctx.storage.collection('a').get('x')).rejects.toMatchObject({
      reason: 'cancelled',
    })
  })
})
