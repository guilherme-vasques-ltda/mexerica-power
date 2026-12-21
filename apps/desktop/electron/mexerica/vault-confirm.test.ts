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

test('sharing widens access only when a device is added or the item is unknown or changed', () => {
  const seen = '2026-12-01T00:00:00Z'

  assert.equal(widensAccess(listed, 'stripe', ['mac'], seen), false)
  assert.equal(widensAccess(listed, 'stripe', ['mac', 'studio'], seen), false)
  assert.equal(widensAccess(listed, 'stripe', ['mac', 'laptop'], seen), true)
  assert.equal(widensAccess(listed, 'github', ['mac'], seen), true)
  assert.equal(widensAccess(listed, 'stripe', ['mac'], '2026-11-30T00:00:00Z'), true)
})

function gate(answer: 'yes' | 'no' | 'noCheck') {
  const asked: { context: string; reason: string }[] = []
  const g = vaultGate({
    confirm: {
      require: async (context, reason) => {
        asked.push({ context, reason })
        if (answer === 'no') throw new Error(VAULT_CONFIRM_DECLINED)
      },
    },
    account: async () => '3:alice',
    items: async () => listed,
    words: {
      show: (name) => `show the value of ${name}`,
      share: (name) => `let more devices use ${name}`,
    },
  })

  return { g, asked }
}

/** What a channel does: the gate first, then the read, as channels-vault.ts wires it. */
async function show(g: ReturnType<typeof gate>['g'], read: () => string) {
  await g.beforeShow(7, 'stripe')

  return read()
}

test('showing a value asks in the window and account context, naming the item', async () => {
  const { g, asked } = gate('yes')

  assert.equal(await show(g, () => 'fixture-value'), 'fixture-value')
  assert.deepEqual(asked, [{ context: '7:3:alice', reason: 'show the value of stripe' }])
})

test('a refused confirmation never reads the value', async () => {
  const { g } = gate('no')
  let read = 0

  await assert.rejects(
    show(g, () => {
      read++

      return 'fixture-value'
    }),
    (err) => isVaultConfirmDeclined(err),
  )
  assert.equal(read, 0)
})

test('sharing with a new device asks; keeping or removing devices does not', async () => {
  const seen = '2026-12-01T00:00:00Z'
  const { g, asked } = gate('yes')

  await g.beforeShare(7, 'stripe', ['mac'], seen)
  await g.beforeShare(7, 'stripe', [], seen)
  assert.equal(asked.length, 0)
  await g.beforeShare(7, 'stripe', ['mac', 'laptop'], seen)
  assert.deepEqual(asked, [{ context: '7:3:alice', reason: 'let more devices use stripe' }])
})

test('a refused share stops before anything is saved', async () => {
  const { g } = gate('no')

  await assert.rejects(
    g.beforeShare(7, 'stripe', ['mac', 'laptop'], '2026-12-01T00:00:00Z'),
    (err) => isVaultConfirmDeclined(err),
  )
})
