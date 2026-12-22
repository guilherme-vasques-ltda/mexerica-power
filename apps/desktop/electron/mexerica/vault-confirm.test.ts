import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  VAULT_CONFIRM_DECLINED,
  isVaultConfirmDeclined,
} from '../../src/mexerica/vault-confirm-contract.ts'

import { APPROVAL_MS, deviceConfirm, vaultGate, widensAccess } from './vault-confirm.ts'

// Fictional items and devices only; the device's answer and the clock are stand-ins (MEP-1568).
type Answer = 'yes' | 'no' | 'throw'

function device(answers: Answer[] = [], opts: { can?: () => boolean } = {}) {
  let clock = 1_000
  const asked: string[] = []
  let lock = () => {}
  const confirm = deviceConfirm({
    canAsk: opts.can ?? (() => true),
    ask: async (reason) => {
      asked.push(reason)
      const answer = answers.shift() ?? 'no'

      if (answer === 'throw') throw new Error('Could not authenticate with Touch ID')
      if (answer === 'no') throw new Error('Canceled')
    },
    now: () => clock,
    onLock: (forget) => {
      lock = forget
    },
  })

  return {
    confirm,
    asked,
    tick: (ms: number) => {
      clock += ms
    },
    lock: () => lock(),
  }
}

test('one yes covers later calls in the same context for five minutes, then it asks again', async () => {
  const d = device(['yes', 'yes'])

  assert.equal(await d.confirm.check('w1:a', 'show the value of stripe'), 'yes')
  d.tick(APPROVAL_MS - 1)
  assert.equal(await d.confirm.check('w1:a', 'show the value of github'), 'yes')
  assert.equal(d.asked.length, 1)
  d.tick(1)
  assert.equal(await d.confirm.check('w1:a', 'show the value of stripe'), 'yes')
  assert.equal(d.asked.length, 2)
})

test('a yes does not carry over to another window or another account', async () => {
  const d = device(['yes', 'no', 'no'])

  await d.confirm.check('w1:1:alice', 'x')
  assert.equal(await d.confirm.check('w2:1:alice', 'x'), 'no')
  assert.equal(await d.confirm.check('w1:2:bob', 'x'), 'no')
  assert.equal(d.asked.length, 3)
})

test('locking the screen, sleeping or quitting forgets every yes', async () => {
  const d = device(['yes', 'no'])

  await d.confirm.check('w1:a', 'x')
  d.lock()
  assert.equal(await d.confirm.check('w1:a', 'x'), 'no')
})

test('a yes that lands after the screen locked does not count', async () => {
  let release = () => {}
  let lock = () => {}
  const confirm = deviceConfirm({
    canAsk: () => true,
    ask: () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
    now: () => 0,
    onLock: (forget) => {
      lock = forget
    },
  })
  const answer = confirm.check('w1:a', 'x')

  await Promise.resolve()
  lock()
  release()
  assert.equal(await answer, 'no')
})

test('cancel, refusal and failure are all a no, and require rejects with the marker', async () => {
  const d = device(['no', 'throw'])

  await assert.rejects(d.confirm.require('w1:a', 'x'), (err) => isVaultConfirmDeclined(err))
  await assert.rejects(d.confirm.require('w1:a', 'x'), new RegExp(VAULT_CONFIRM_DECLINED))
})

test('a device with no way to ask goes on as before', async () => {
  const d = device([], { can: () => false })

  assert.equal(await d.confirm.check('w1:a', 'x'), 'noCheck')
  await d.confirm.require('w1:a', 'x')
  assert.equal(d.asked.length, 0)
})

test('once it could ask, "cannot ask" later is a no, never a pass', async () => {
  let can = true
  const d = device(['yes'], { can: () => can })

  await d.confirm.check('w1:a', 'x')
  d.lock()
  can = false
  assert.equal(await d.confirm.check('w1:a', 'x'), 'cantAsk')
  await assert.rejects(d.confirm.require('w1:a', 'x'), (err) => isVaultConfirmDeclined(err))
})

test('an error while checking whether it can ask is a no', async () => {
  const d = device([], {
    can: () => {
      throw new Error('LocalAuthentication unavailable')
    },
  })

  assert.equal(await d.confirm.check('w1:a', 'x'), 'cantAsk')
})

test('calls that arrive together share one prompt', async () => {
  const d = device(['yes'])
  const answers = await Promise.all([d.confirm.check('w1:a', 'x'), d.confirm.check('w1:a', 'x')])

  assert.deepEqual(answers, ['yes', 'yes'])
  assert.equal(d.asked.length, 1)
})

const listed = [{ name: 'stripe', updatedAt: '2026-12-01T00:00:00Z', deviceIds: ['mac', 'studio'] }]

test('saving widens access only when a device gets an item it does not reach now', () => {
  assert.equal(widensAccess(listed, 'stripe', ['mac'], 'mac'), false)
  assert.equal(widensAccess(listed, 'stripe', ['mac', 'studio'], 'mac'), false)
  assert.equal(widensAccess(listed, 'stripe', [], 'mac'), false)
  assert.equal(widensAccess(listed, 'stripe', ['mac', 'laptop'], 'mac'), true)
  assert.equal(widensAccess(listed, 'github', ['mac'], 'mac'), false)
  assert.equal(widensAccess(listed, 'github', ['mac', 'studio'], 'mac'), true)
  assert.equal(widensAccess(listed, 'github', ['mac'], null), true)
})

function gate(answer: 'yes' | 'no' | 'noCheck') {
  const asked: { context: string; reason: string }[] = []
  const state = { generation: 0, account: { epoch: 3, userId: 'alice' } }
  const g = vaultGate({
    confirm: {
      require: async (context, reason) => {
        asked.push({ context, reason })
        if (answer === 'no') throw new Error(VAULT_CONFIRM_DECLINED)

        return { generation: state.generation, until: Infinity }
      },
      holds: (grant) => grant.generation === state.generation,
    },
    account: async () => state.account,
    items: async () => listed,
    own: async () => 'mac',
    words: {
      show: (name) => `show the value of ${name}`,
      share: (name) => `let more devices use ${name}`,
    },
  })

  return { g, asked, state }
}

test('showing a value asks in the window and account context, naming the item', async () => {
  const { g, asked } = gate('yes')
  const still = await g.beforeShow(7, 'stripe')

  await still()
  assert.deepEqual(asked, [{ context: '7:3:alice', reason: 'show the value of stripe' }])
})

test('a yes no longer holds once the screen locked or the account changed before handing over', async () => {
  const locked = gate('yes')
  const before = await locked.g.beforeShow(7, 'stripe')

  locked.state.generation++
  await assert.rejects(before(), (err) => isVaultConfirmDeclined(err))
  const switched = gate('yes')
  const still = await switched.g.beforeShow(7, 'stripe')

  switched.state.account = { epoch: 4, userId: 'bob' }
  await assert.rejects(still(), (err) => isVaultConfirmDeclined(err))
})

test('sharing with a new device asks; keeping or removing devices does not', async () => {
  const { g, asked } = gate('yes')

  await (
    await g.beforeShare(7, 'stripe', ['mac'])
  )()
  await (
    await g.beforeShare(7, 'stripe', [])
  )()
  await (
    await g.beforeShare(7, 'github', ['mac'])
  )()
  assert.equal(asked.length, 0)
  await g.beforeShare(7, 'stripe', ['mac', 'laptop'])
  await g.beforeShare(7, 'github', ['mac', 'studio'])
  assert.deepEqual(asked, [
    { context: '7:3:alice', reason: 'let more devices use stripe' },
    { context: '7:3:alice', reason: 'let more devices use github' },
  ])
})

test('a refused share stops before anything is saved', async () => {
  const { g } = gate('no')

  await assert.rejects(g.beforeShare(7, 'stripe', ['mac', 'laptop']), (err) =>
    isVaultConfirmDeclined(err),
  )
})

test('one system prompt at a time, even for different windows', async () => {
  let open = 0
  let most = 0
  const confirm = deviceConfirm({
    canAsk: () => true,
    ask: async () => {
      open++
      most = Math.max(most, open)
      await new Promise((resolve) => setImmediate(resolve))
      open--
    },
    now: () => 0,
    onLock: () => {},
  })

  await Promise.all([confirm.check('w1:a', 'x'), confirm.check('w2:a', 'x')])
  assert.equal(most, 1)
})

test('a lock while a prompt is open: that prompt is a no, and the next call asks anew', async () => {
  const releases: (() => void)[] = []
  let lock = () => {}
  const confirm = deviceConfirm({
    canAsk: () => true,
    ask: () =>
      new Promise<void>((resolve) => {
        releases.push(resolve)
      }),
    now: () => 0,
    onLock: (forget) => {
      lock = forget
    },
  })
  const first = confirm.require('w1:a', 'x')

  await new Promise((resolve) => setImmediate(resolve))
  lock()
  const second = confirm.require('w1:a', 'x')

  releases.shift()!()
  await assert.rejects(first, (err) => isVaultConfirmDeclined(err))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(releases.length, 1)
  releases.shift()!()
  const grant = await second

  assert.equal(confirm.holds(grant), true)
  lock()
  assert.equal(confirm.holds(grant), false)
})

test('a grant ends five minutes after the yes, even inside one long operation', async () => {
  const d = device(['yes'])
  const grant = await d.confirm.require('w1:a', 'x')

  d.tick(APPROVAL_MS - 1)
  assert.equal(d.confirm.holds(grant), true)
  d.tick(1)
  assert.equal(d.confirm.holds(grant), false)
})

test('a yes asked after another account read the entry never hands it over', async () => {
  const { g, asked, state } = gate('yes')
  const since = { epoch: 2, userId: 'old' }
  const still = await g.require(7, 'show the value of stripe', since)

  assert.deepEqual(asked, [{ context: '7:2:old', reason: 'show the value of stripe' }])
  await assert.rejects(still(), (err) => isVaultConfirmDeclined(err))
  assert.deepEqual(await (await g.require(7, 'x', state.account))(), state.account)
})

test('a reused yes keeps its own end: an operation started on it stops five minutes after the yes', async () => {
  const d = device(['yes'])
  const first = await d.confirm.require('w1:a', 'show the value of stripe')

  d.tick(4 * 60_000)
  const reused = await d.confirm.require('w1:a', 'copy the value of stripe')

  assert.deepEqual(d.asked, ['show the value of stripe'])
  assert.equal(reused.until, first.until)
  d.tick(60_000 - 1)
  assert.equal(d.confirm.holds(reused), true)
  d.tick(1)
  assert.equal(d.confirm.holds(reused), false)
  // A cancelled ask after that is a quiet no, and nothing reused stands in for it.
  d.confirm.forget()
  await assert.rejects(d.confirm.require('w1:a', 'x'), (err) => isVaultConfirmDeclined(err))
})
