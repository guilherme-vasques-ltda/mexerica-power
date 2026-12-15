import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createSetups, SETUP_PAGE_PREFIX } from './setup.ts'

const URI = 'otpauth://totp/Example:ana?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const FORM = { totpUri: URI, allowedDomains: ['https://login.example.com'] }

function setup() {
  const saved: unknown[][] = []
  const finished: string[] = []
  let account: string | null = 'u1'
  const setups = createSetups({
    store: {
      save: async (...args) => {
        saved.push(args)

        return args[2] === URI ? { ok: true } : { ok: false, code: 'invalid_uri' }
      },
    },
    account: async () => account,
  })
  const mainFrame = { url: `${SETUP_PAGE_PREFIX}%3Chtml%3E` }
  const sender = { id: 41, mainFrame }
  const event = { sender, senderFrame: mainFrame }
  const nonce = setups.begin(41, { id: 'e1', revision: 3, userId: 'u1' }, (how) =>
    finished.push(how),
  )

  return {
    setups,
    saved,
    finished,
    event,
    nonce,
    switchAccount: (to: string | null) => {
      account = to
    },
  }
}

test('saves from the setup window it opened, once, with id and revision from main', async () => {
  const { setups, saved, finished, event, nonce } = setup()

  assert.equal(Buffer.from(nonce, 'base64url').length, 16)
  assert.deepEqual(await setups.save(event, nonce, FORM), { ok: true })
  assert.deepEqual(saved, [['e1', 3, URI, FORM.allowedDomains]])
  assert.deepEqual(finished, ['saved'])
  // Spent: a second save from the same window is refused.
  assert.deepEqual(await setups.save(event, nonce, FORM), { ok: false, code: 'denied' })
  assert.equal(saved.length, 1)
})

test('a refused link can be corrected in the same window', async () => {
  const { setups, saved, finished, event, nonce } = setup()

  assert.deepEqual(await setups.save(event, nonce, { ...FORM, totpUri: 'nope' }), {
    ok: false,
    code: 'invalid_uri',
  })
  assert.deepEqual(finished, [])
  assert.deepEqual(await setups.save(event, nonce, FORM), { ok: true })
  assert.equal(saved.length, 2)
})

test('refuses any other sender, frame, page, nonce or account', async () => {
  const { setups, saved, event, nonce, switchAccount } = setup()
  const denied = { ok: false, code: 'denied' }

  // The app window, or any other WebContents, calling the channel directly.
  assert.deepEqual(
    await setups.save({ ...event, sender: { ...event.sender, id: 1 } }, nonce, FORM),
    denied,
  )
  // A subframe of the setup window.
  assert.deepEqual(
    await setups.save({ ...event, senderFrame: { url: event.senderFrame.url } }, nonce, FORM),
    denied,
  )
  assert.deepEqual(await setups.save({ ...event, senderFrame: null }, nonce, FORM), denied)
  // The window navigated somewhere else.
  const elsewhere = { url: 'https://evil.example/' }

  assert.deepEqual(
    await setups.save(
      { sender: { id: 41, mainFrame: elsewhere }, senderFrame: elsewhere },
      nonce,
      FORM,
    ),
    denied,
  )
  assert.deepEqual(await setups.save(event, 'guess', FORM), denied)
  switchAccount('u2')
  assert.deepEqual(await setups.save(event, nonce, FORM), denied)
  switchAccount(null)
  assert.deepEqual(await setups.save(event, nonce, FORM), denied)
  assert.equal(saved.length, 0)
})

test('refuses a form with anything beyond the link and the sites', async () => {
  const { setups, saved, event, nonce } = setup()
  const bad = { ok: false, code: 'denied' }

  for (const form of [
    null,
    'x',
    { ...FORM, id: 'e2' },
    { ...FORM, revision: 9 },
    { ...FORM, totpSecret: 'x' },
    { totpUri: URI },
    { ...FORM, totpUri: 42 },
    { ...FORM, totpUri: 'x'.repeat(8193) },
  ])
    assert.deepEqual(await setups.save(event, nonce, form), bad, JSON.stringify(form)?.slice(0, 40))
  assert.equal(saved.length, 0)
})

test('a failure inside the store answers a fixed code only', async () => {
  const setups = createSetups({
    store: {
      save: async () => {
        throw new Error(`boom ${URI}`)
      },
    },
    account: async () => 'u1',
  })
  const frame = { url: `${SETUP_PAGE_PREFIX}x` }
  const nonce = setups.begin(7, { id: 'e1', revision: 1, userId: 'u1' }, () => {})
  const result = await setups.save(
    { sender: { id: 7, mainFrame: frame }, senderFrame: frame },
    nonce,
    FORM,
  )

  assert.deepEqual(result, { ok: false, code: 'unavailable' })
})

test('cancel and close end the setup; nothing saves after', async () => {
  const { setups, finished, event, nonce, saved } = setup()

  assert.equal(setups.cancel({ ...event, sender: { ...event.sender, id: 2 } }, nonce), false)
  assert.equal(setups.cancel(event, nonce), true)
  assert.deepEqual(finished, ['cancelled'])
  assert.deepEqual(await setups.save(event, nonce, FORM), { ok: false, code: 'denied' })
  setups.end(41)
  assert.deepEqual(finished, ['cancelled'])
  assert.equal(saved.length, 0)
})
