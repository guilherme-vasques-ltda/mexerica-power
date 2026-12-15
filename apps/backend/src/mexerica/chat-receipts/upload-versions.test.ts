import { expect, test } from 'bun:test'
import { Hono } from 'hono'

type Advert = { uploadResume?: unknown; conditionalWrite?: unknown; checksumReceipt?: unknown }

async function clientMode(advert: Advert, capable: boolean) {
  const { uploadCompatibility } = await import('./upload-contract')

  return uploadCompatibility(advert, capable)
}

const fixture = (advert: Advert) => {
  const app = new Hono()
  let resumed = 0
  let created = 0

  app.get('/capabilities', (c) => c.json(advert))
  app.post('/create', (c) => c.json({ group: String(++created) }, 201))
  if (advert.uploadResume === 1) app.post('/reconcile', (c) => c.json({ verified: ++resumed }))

  return { app, reads: () => ({ created, resumed }) }
}

test('legacy client keeps its existing create shape against a newer fixture server', async () => {
  const { app, reads } = fixture({ uploadResume: 1, conditionalWrite: true, checksumReceipt: true })
  const advert = (await (await app.request('/capabilities')).json()) as Advert

  expect(await clientMode(advert, false)).toBe('legacy')
  expect(await (await app.request('/create', { method: 'POST' })).json()).toEqual({ group: '1' })
  expect(reads()).toEqual({ created: 1, resumed: 0 })
})

test('new client against an old server never sends an uncertain attachment again', async () => {
  const { app, reads } = fixture({})
  const advert = (await (await app.request('/capabilities')).json()) as Advert

  expect(await clientMode(advert, true)).toBe('verify_only')
  expect((await app.request('/reconcile', { method: 'POST' })).status).toBe(404)
  expect(reads()).toEqual({ created: 0, resumed: 0 })
})

test('new clients require the exact version and both storage guarantees', async () => {
  expect(
    await clientMode({ uploadResume: 1, conditionalWrite: true, checksumReceipt: true }, true),
  ).toBe('resume')
  expect(
    await clientMode({ uploadResume: 2, conditionalWrite: true, checksumReceipt: true }, true),
  ).toBe('verify_only')
  expect(await clientMode({ uploadResume: 1, conditionalWrite: true }, true)).toBe('verify_only')
  expect(await clientMode({ uploadResume: 1, checksumReceipt: true }, true)).toBe('verify_only')
})
