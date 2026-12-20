import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createSetups, SETUP_PAGE_PREFIX } from './setup.ts'
import { createTotpStore } from './store.ts'

import type { TotpResult, TotpTarget } from './store.ts'

const URI = 'otpauth://totp/Example:ana?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const FORM = { totpUri: URI, allowedDomains: ['https://login.example.com'] }
/** A session nobody signs out of. */
const STAYS = new AbortController().signal
const TARGET: TotpTarget = {
  signal: STAYS,
  userId: 'u1',
  api: 'https://api.example',
  deviceId: 'd1',
  id: 'e1',
  revision: 3,
}
const denied = { ok: false, code: 'denied' }
const tick = () => new Promise((resolve) => setTimeout(resolve, 1))

type Save = (
  target: TotpTarget,
  uri: string,
  domains: unknown,
  open: () => boolean,
) => Promise<TotpResult>

function setup(save?: Save) {
  const saved: unknown[][] = []
  const finished: string[] = []
  const setups = createSetups({
    store: {
      save:
        save ??
        (async (...args) => {
          saved.push(args.slice(0, 3))
          await tick()

          return args[1] === URI ? { ok: true } : { ok: false, code: 'invalid_uri' }
        }),
    },
  })
  const mainFrame = { url: `${SETUP_PAGE_PREFIX}%3Chtml%3E` }
  const event = { sender: { id: 41, mainFrame }, senderFrame: mainFrame }
  const nonce = setups.begin(41, TARGET, (how) => finished.push(how))

  return { setups, saved, finished, event, nonce }
}

test('saves from the setup window it opened, once, for the target main fixed', async () => {
  const { setups, saved, finished, event, nonce } = setup()

  assert.equal(Buffer.from(nonce, 'base64url').length, 16)
  assert.deepEqual(await setups.save(event, nonce, FORM), { ok: true })
  assert.deepEqual(saved, [[TARGET, URI, FORM.allowedDomains]])
  assert.deepEqual(finished, ['saved'])
  // Spent: a second save from the same window is refused.
  assert.deepEqual(await setups.save(event, nonce, FORM), denied)
  assert.equal(saved.length, 1)
})

test('the same nonce sent many times at once saves once', async () => {
  const { setups, saved, event, nonce } = setup()
  const answers = await Promise.all([1, 2, 3, 4].map(() => setups.save(event, nonce, FORM)))

  assert.deepEqual(answers, [{ ok: true }, denied, denied, denied])
  assert.equal(saved.length, 1)
})

test('a refused attempt spends its nonce and hands the window the next one', async () => {
  const { setups, saved, finished, event, nonce } = setup()
  const refused = await setups.save(event, nonce, { ...FORM, totpUri: 'nope' })

  assert.equal(refused.ok, false)
  assert.equal('code' in refused && refused.code, 'invalid_uri')
  const next = 'nonce' in refused ? refused.nonce : ''

  assert.notEqual(next, nonce)
  assert.equal(Buffer.from(next, 'base64url').length, 16)
  assert.deepEqual(finished, [])
  assert.deepEqual(await setups.save(event, nonce, FORM), denied)
  assert.deepEqual(await setups.save(event, next, FORM), { ok: true })
  assert.equal(saved.length, 2)
})

test('refuses any other sender, frame, page or nonce', async () => {
  const { setups, saved, event, nonce } = setup()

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
  assert.equal(saved.length, 0)
  // None of those spent the window's nonce.
  assert.deepEqual(await setups.save(event, nonce, FORM), { ok: true })
})

test('refuses a form with anything beyond the link and the sites', async () => {
  const { setups, saved, event, nonce } = setup()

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
    assert.deepEqual(
      await setups.save(event, nonce, form),
      denied,
      JSON.stringify(form)?.slice(0, 40),
    )
  assert.equal(saved.length, 0)
})

test('a failure inside the store answers a fixed code only', async () => {
  const { setups, event, nonce } = setup(async () => {
    throw new Error(`boom ${URI}`)
  })
  const answer = await setups.save(event, nonce, FORM)

  assert.deepEqual(Object.keys(answer).sort(), ['code', 'nonce', 'ok'])
  assert.equal('code' in answer && answer.code, 'unavailable')
})

test('cancel and close end the setup; nothing saves after', async () => {
  const { setups, finished, event, nonce, saved } = setup()

  assert.equal(setups.cancel({ ...event, sender: { ...event.sender, id: 2 } }, nonce), false)
  assert.equal(setups.cancel(event, 'guess'), false)
  assert.equal(setups.cancel(event, nonce), true)
  assert.deepEqual(finished, ['cancelled'])
  assert.deepEqual(await setups.save(event, nonce, FORM), denied)
  setups.end(41)
  assert.deepEqual(finished, ['cancelled'])
  assert.equal(saved.length, 0)
})

// With the real store: the window closing, or another account signing in, while the save waits.
function realStore() {
  const items = new Map<string, string>()
  const who = { userId: 'u1', api: 'https://api.example', deviceId: 'd1' }
  const store = createTotpStore({
    secure: () => true,
    keychain: {
      get: async (name) => {
        await tick()

        return items.get(name) ?? null
      },
      set: async (name, value) => {
        await tick()
        items.set(name, value)
      },
      delete: async (name) => {
        await tick()
        items.delete(name)
      },
    },
    who: async () => ({ ...who, signal: STAYS }),
    login: async () => {
      await tick()

      return { revision: 3, type: 'login' }
    },
    listIds: async () => ['e1'],
  })

  return { store, items, who }
}

test('closing the window while its save is checked writes nothing', async () => {
  const { store, items } = realStore()
  const { setups, event, nonce, finished } = setup((...args) => store.save(...args))
  const saving = setups.save(event, nonce, FORM)

  await tick()
  setups.end(41)
  assert.deepEqual(await saving, denied)
  assert.deepEqual(finished, ['cancelled'])
  assert.deepEqual(
    [...items.keys()].filter((name) => !name.endsWith('#index')),
    [],
  )
})

test('another account signing in while the save is checked ends the setup, writing nothing', async () => {
  const { store, items, who } = realStore()
  const { setups, event, nonce, finished } = setup((...args) => store.save(...args))
  const saving = setups.save(event, nonce, FORM)

  await tick()
  Object.assign(who, { userId: 'u2', deviceId: 'd2' })
  assert.deepEqual(await saving, denied)
  assert.deepEqual(finished, ['cancelled'])
  assert.deepEqual(
    [...items.keys()].filter((name) => !name.endsWith('#index')),
    [],
  )
  assert.ok(![...items.keys()].some((name) => name.startsWith('u2@')))
})

test('the same nonce many times at once, with the real store, writes one code', async () => {
  const { store, items } = realStore()
  let writes = 0
  const { setups, event, nonce } = setup(async (...args) => {
    const answer = await store.save(...args)

    if (answer.ok) writes += 1

    return answer
  })
  const answers = await Promise.all([1, 2, 3, 4].map(() => setups.save(event, nonce, FORM)))

  assert.equal(answers.filter((answer) => answer.ok).length, 1)
  assert.equal(writes, 1)
  assert.equal([...items.keys()].filter((name) => !name.endsWith('#index')).length, 1)
})

// With the real store and a session that signs out: the window outcome is always the truth.
function realSession() {
  const items = new Map<string, string>()
  const who = { userId: 'u1', api: 'https://api.example', deviceId: 'd1' }
  const session = { controller: new AbortController() }
  /** Runs once, inside the write of the index that commits the save. */
  const during: { commit?: () => void } = {}
  let indexWrites = 0
  const store = createTotpStore({
    secure: () => true,
    keychain: {
      get: async (name) => {
        await tick()

        return items.get(name) ?? null
      },
      set: async (name, value) => {
        if (name.endsWith('#index') && ++indexWrites === 2) during.commit?.()
        await tick()
        items.set(name, value)
      },
      delete: async (name) => {
        await tick()
        items.delete(name)
      },
    },
    who: async () => ({ ...who, signal: session.controller.signal }),
    login: async () => {
      await tick()

      return { revision: 3, type: 'login' }
    },
    listIds: async () => ['e1'],
  })
  const signIn = (to: Partial<typeof who> = {}) => {
    session.controller.abort()
    session.controller = new AbortController()
    Object.assign(who, to)
  }
  const target = () => ({ ...who, signal: session.controller.signal, id: 'e1', revision: 3 })

  return { store, items, who, signIn, target, during }
}

test('closed with another account signing in during the commit, the window says saved, as it is', async () => {
  const { store, items, signIn, target, during, who } = realSession()
  const finished: string[] = []
  const setups = createSetups({ store })
  const frame = { url: `${SETUP_PAGE_PREFIX}x` }
  const event = { sender: { id: 5, mainFrame: frame }, senderFrame: frame }
  const nonce = setups.begin(5, target(), (how) => finished.push(how))

  during.commit = () => {
    setups.end(5)
    signIn({ userId: 'u2', deviceId: 'd2' })
  }
  const answer = await setups.save(event, nonce, FORM)

  signIn({ userId: 'u1', deviceId: 'd1' })
  assert.equal(who.userId, 'u1')
  const state = await store.state('e1')

  // Never "cancelled" while the code is kept: either both say saved, or neither does.
  assert.equal(state.state, 'configured')
  assert.deepEqual(answer, { ok: true })
  assert.deepEqual(finished, ['saved'])
  assert.ok(![...items.keys()].some((name) => name.startsWith('u2@')))
})

test('a sign-out ends the setup at once, even when the same account signs in again', async () => {
  const { store, items, signIn, target } = realSession()
  const finished: string[] = []
  const setups = createSetups({ store })
  const frame = { url: `${SETUP_PAGE_PREFIX}x` }
  const event = { sender: { id: 6, mainFrame: frame }, senderFrame: frame }
  const nonce = setups.begin(6, target(), (how) => finished.push(how))
  const saving = setups.save(event, nonce, FORM)

  await tick()
  signIn()
  assert.deepEqual(await saving, denied)
  assert.deepEqual(finished, ['cancelled'])
  assert.deepEqual(
    [...items.keys()].filter((name) => !name.endsWith('#index')),
    [],
  )
  // An idle window closes on the sign-out too.
  const idle: string[] = []

  setups.begin(7, target(), (how) => idle.push(how))
  signIn()
  assert.deepEqual(idle, ['cancelled'])
})
