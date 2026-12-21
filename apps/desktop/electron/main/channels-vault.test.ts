import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { VAULT_CONFIRM_DECLINED } from '../../src/mexerica/vault-confirm-contract.ts'

// The real Vault channels with the vault and the device stood in: fictional items, devices and
// values only (MEP-1568).
const calls: string[] = []
const device = {
  answer: 'yes' as 'yes' | 'no',
  generation: 0,
  account: { epoch: 1, userId: 'alice' },
  /** Runs while a write prepares its keys, before it would send. */
  duringPrep: null as null | (() => void),
}

type Ready = () => Promise<unknown>

/** The write path's shape: keys are prepared, then the final check, then the PUT. */
async function write(call: string, ready?: Ready) {
  device.duringPrep?.()
  await ready?.()
  calls.push(call)
}

mock.module('../vault/vault.ts', {
  namedExports: {
    checkName: (name: string) => name,
    getItem: async (name: string) => {
      calls.push(`get:${name}`)

      return 'fixture-value'
    },
    setItem: (name: string, _value: string, ids: string[], _seen: unknown, ready?: Ready) =>
      write(`set:${name}:${ids.join(',')}`, ready),
    shareItem: (name: string, ids: string[], _seen: unknown, ready?: Ready) =>
      write(`share:${name}:${ids.join(',')}`, ready),
    deleteItem: async (name: string) => {
      calls.push(`delete:${name}`)
    },
  },
})
mock.module('../mexerica/vault-approval.ts', {
  namedExports: {
    vaultApproval: () => ({
      approveDevice: async () => {},
      removeDevice: async (id: string) => {
        calls.push(`remove:${id}`)

        return { thisDevice: false }
      },
    }),
  },
})

const { vaultGate } = await import('../mexerica/vault-confirm.ts')
const asked: string[] = []

mock.module('../mexerica/vault-confirm-live.ts', {
  namedExports: {
    vaultConfirmGate: vaultGate({
      confirm: {
        require: async (_context, reason) => {
          asked.push(reason)
          if (device.answer === 'no') throw new Error(VAULT_CONFIRM_DECLINED)

          return { generation: device.generation, until: Infinity }
        },
        holds: (grant) => grant.generation === device.generation,
      },
      account: async () => device.account,
      items: async () => [
        { name: 'stripe', updatedAt: '2026-12-01T00:00:00Z', deviceIds: ['mac'] },
      ],
      own: async () => 'mac',
      words: { show: (name) => `show ${name}`, share: (name) => `share ${name}` },
    }),
  },
})

const { vaultChannels } = await import('./channels-vault.ts')
const EV = { sender: { id: 7 } }

function reset(answer: 'yes' | 'no') {
  device.duringPrep = null
  device.account = { epoch: 1, userId: 'alice' }
  calls.length = 0
  asked.length = 0
  device.answer = answer
}

test('vault:get hands the value over only after a yes', async () => {
  reset('yes')
  assert.equal(await vaultChannels['vault:get'](EV, 'stripe'), 'fixture-value')
  assert.deepEqual(asked, ['show stripe'])
  reset('no')
  await assert.rejects(vaultChannels['vault:get'](EV, 'stripe'), new RegExp(VAULT_CONFIRM_DECLINED))
  assert.deepEqual(calls, [])
})

test('vault:share and vault:set ask only to reach a new device; a no writes nothing', async () => {
  reset('no')
  await vaultChannels['vault:share'](EV, 'stripe', ['mac'], '2026-12-01T00:00:00Z')
  await vaultChannels['vault:share'](EV, 'stripe', [], '2026-12-01T00:00:00Z')
  await vaultChannels['vault:set'](EV, 'stripe', 'fixture-new', ['mac'], '2026-12-01T00:00:00Z')
  await vaultChannels['vault:set'](EV, 'github', 'fixture-new', ['mac'], null)
  assert.deepEqual(asked, [])
  assert.equal(calls.length, 4)
  calls.length = 0
  await assert.rejects(
    vaultChannels['vault:share'](EV, 'stripe', ['mac', 'studio'], '2026-12-01T00:00:00Z'),
    new RegExp(VAULT_CONFIRM_DECLINED),
  )
  await assert.rejects(
    vaultChannels['vault:set'](EV, 'github', 'fixture-new', ['mac', 'studio'], null),
    new RegExp(VAULT_CONFIRM_DECLINED),
  )
  assert.deepEqual(calls, [])
  assert.deepEqual(asked, ['share stripe', 'share github'])
})

test('deleting an item and removing a device never ask', async () => {
  reset('no')
  await vaultChannels['vault:delete'](EV, 'stripe')
  await vaultChannels['vault:removeDevice'](EV, 'studio')
  assert.deepEqual(asked, [])
  assert.deepEqual(calls, ['delete:stripe', 'remove:studio'])
})

test('a lock or another account while the keys are prepared stops the widening write', async () => {
  for (const invalidate of [
    () => device.generation++,
    () => {
      device.account = { epoch: device.account.epoch + 1, userId: 'bob' }
    },
  ]) {
    reset('yes')
    device.duringPrep = invalidate
    await assert.rejects(
      vaultChannels['vault:share'](EV, 'stripe', ['mac', 'studio'], '2026-12-01T00:00:00Z'),
      new RegExp(VAULT_CONFIRM_DECLINED),
    )
    device.duringPrep = invalidate
    await assert.rejects(
      vaultChannels['vault:set'](EV, 'github', 'fixture-new', ['mac', 'studio'], null),
      new RegExp(VAULT_CONFIRM_DECLINED),
    )
    assert.deepEqual(calls, [])
  }
  reset('yes')
  device.duringPrep = () => device.generation++
  await vaultChannels['vault:share'](EV, 'stripe', ['mac'], '2026-12-01T00:00:00Z')
  assert.deepEqual(calls, ['share:stripe:mac'])
})
