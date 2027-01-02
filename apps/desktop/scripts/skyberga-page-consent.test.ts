import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pageConsent } from '../chrome-extension/mexerica/page-consent.ts'

const origin = 'https://example.test'
const chosen = { enabled: true, scope: 'selected', sites: [origin] } as const
const request = { mode: 'act', source: 'panel', origin } as const

test('page consent needs both sides and remains limited to a human request in Act', async () => {
  let allowed = true
  const consent = pageConsent(
    {
      write: async () => {},
      removeAccess: async () => {},
    },
    async () => allowed,
    () => {},
  )

  await consent.changeLocal(chosen)
  assert.equal(await consent.checked(request), null)
  consent.syncDesktop(chosen)
  assert.equal(await consent.checked({ ...request, source: 'saved' }), null)
  assert.equal(await consent.checked({ ...request, source: 'watch' }), null)
  assert.equal(await consent.checked({ ...request, source: 'agent' }), null)
  assert.equal(await consent.checked({ ...request, mode: 'show' }), null)
  assert.equal(await consent.checked({ ...request, mode: 'background' }), null)
  assert.equal(await consent.checked({ ...request, origin: 'https://example.org' }), null)

  const still = await consent.checked(request)

  assert.equal(await still?.(), true)
  allowed = false
  assert.equal(await still?.(), false)
  allowed = true
  assert.equal(await still?.(), false)
  consent.syncDesktop(null)
  assert.equal(await still?.(), false)
})

test('a failed storage write never preserves live page access', async () => {
  let fail = false
  let removed = 0
  const consent = pageConsent(
    {
      write: async () => {
        if (fail) throw new Error('Storage unavailable')
      },
      removeAccess: async () => {
        removed++
      },
    },
    async () => true,
    () => {},
  )

  consent.syncDesktop(chosen)
  assert.equal(await consent.changeLocal(chosen), true)
  const still = await consent.checked(request)

  assert.ok(still)
  fail = true
  const saved = consent.changeLocal({ ...chosen, enabled: false })

  assert.equal(await still(), false)
  assert.equal(await saved, false)
  assert.equal(removed, 1)
  assert.equal(await consent.checked(request), null)
})
