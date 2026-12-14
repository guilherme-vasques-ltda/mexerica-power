import assert from 'node:assert/strict'
import fs from 'node:fs'
import { mock, test } from 'node:test'

import { buildAtlasError } from '../atlas/error.ts'

// Fictional people, keys and answers (MEP-539).
mock.module('../atlas/client.ts', { namedExports: { call: async () => null } })
mock.module('../main/open-external.ts', { namedExports: { openExternal: async () => {} } })
mock.module('../vault/vault.ts', {
  namedExports: {
    fail: (message: string) => buildAtlasError(message, 'vault_desktop'),
    forgetDevice: async () => {},
    saveDevice: async () => {},
  },
})

const { vaultRestart } = await import('./vault-restart.ts')

const contract = JSON.parse(
  fs.readFileSync(
    new URL('../../../backend/src/mexerica/vault-restart/client-contract.json', import.meta.url),
    'utf8',
  ),
) as { capability: object; examples: Record<string, Record<string, unknown>>; errors: string[] }
const ex = contract.examples

type Call = [string, string, unknown?]

/** A server that answers each route with the contract's example, in order, and records the calls. */
function server(routes: Record<string, unknown[]>, capabilities: object = contract.capability) {
  const calls: Call[] = []
  const log: string[] = []

  return {
    calls,
    log,
    deps: {
      call: (async (method: string, path: string, body?: unknown) => {
        calls.push([method, path, body])
        if (path === '/mexerica-vault/capabilities') return capabilities
        const next = routes[`${method} ${path}`]?.shift()

        if (next instanceof Error) throw next
        if (next === undefined) throw new Error(`unexpected ${method} ${path}`)

        return next
      }) as never,
      open: (url: string) => log.push(`open ${url}`),
      name: () => 'Mac (Desktop)',
      newKey: () => ({ privateKey: Buffer.alloc(32, 7), publicKey: Buffer.alloc(32, 9) }),
      forget: async () => {
        log.push('forget')
      },
      save: async (device: { deviceId: string; privateKey: string }) => {
        log.push(`save ${device.deviceId}`)
      },
    },
  }
}

test('a server that does not announce it is offered nothing', async () => {
  for (const capabilities of [{}, { vaultApproval: 2 }, { vaultRestart: 2 }]) {
    const s = server({}, capabilities)
    const restart = vaultRestart(s.deps)

    assert.equal(await restart.available(), false)
    assert.equal(await restart.notice(), null)
  }
  assert.equal(await vaultRestart(server({}).deps).available(), true)
})

test('a password: the steps, the receipt kept here, then the key replaced once the server took it', async () => {
  const s = server({
    'POST /vault/restart/challenge': [ex.challengePassword],
    'POST /vault/restart/challenge/answer': [ex.answerPending, ex.answerDone],
    'POST /vault/restart': [ex.restart],
  })
  const restart = vaultRestart(s.deps)

  assert.deepEqual(await restart.start('password'), { steps: ['password'], done: false })
  assert.deepEqual(await restart.answer({ password: 'fictional' }), { steps: ['mfa'], done: false })
  assert.deepEqual(await restart.answer({ mfaCode: '123456' }), { steps: [], done: true })
  assert.deepEqual(s.log, [])
  assert.deepEqual(await restart.finish(true), { generation: 1, sessionsEnded: 2 })
  assert.deepEqual(s.log, ['forget', `save ${(ex.restart.device as { id: string }).id}`])
  const [, , body] = s.calls.find(([, path]) => path === '/vault/restart')!

  assert.deepEqual(body, {
    receipt: ex.answerDone.receipt,
    device: { name: 'Mac (Desktop)', publicKey: Buffer.alloc(32, 9).toString('base64') },
    endOtherSessions: true,
  })
  for (const [, path, sent] of s.calls.filter(([, p]) => p.includes('/answer')))
    assert.equal(
      (sent as { challengeId: string }).challengeId,
      ex.challengePassword.challengeId,
      path,
    )
})

test('a social sign-in opens the system browser, then asks what is left', async () => {
  const s = server({
    'POST /vault/restart/challenge': [ex.challengeSocial],
    'POST /vault/restart/challenge/answer': [{ steps: ['email_code'] }, ex.answerDone],
    'POST /vault/restart/challenge/email-code': [{}],
  })
  const restart = vaultRestart(s.deps)

  assert.deepEqual(await restart.start('google'), { steps: ['social'], done: false, browser: true })
  assert.deepEqual(s.log, [`open ${ex.challengeSocial.browserUrl}`])
  assert.deepEqual(await restart.answer({}), { steps: ['email_code'], done: false })
  await restart.emailCode()
  assert.deepEqual(await restart.answer({ emailCode: '000000' }), { steps: [], done: true })
})

test('a refusal keeps the old key, and nothing finishes without a receipt', async () => {
  const refused = buildAtlasError(
    'Start confirming who you are again',
    'vault_restart_challenge_invalid',
  )
  const s = server({
    'POST /vault/restart/challenge': [ex.challengePassword],
    'POST /vault/restart/challenge/answer': [ex.answerDone],
    'POST /vault/restart': [refused],
  })
  const restart = vaultRestart(s.deps)

  await assert.rejects(restart.answer({ password: 'x' }))
  await restart.start('password')
  await assert.rejects(restart.finish(true))
  await restart.answer({ password: 'fictional' })
  await assert.rejects(restart.finish(false), refused)
  assert.deepEqual(s.log, [])
  await assert.rejects(restart.finish(false))
  assert.ok(contract.errors.includes('vault_restart_challenge_invalid'))
})

test('a method the account does not have is the server’s own error', async () => {
  const method = buildAtlasError('This account does not sign in this way', 'vault_restart_method')
  const restart = vaultRestart(server({ 'POST /vault/restart/challenge': [method] }).deps)

  await assert.rejects(restart.start('apple'), method)
})

test('the notice reads as the contract has it, a retired device included', async () => {
  for (const notice of [ex.notice, ex.noticeRetired, ex.noticeNever]) {
    const restart = vaultRestart(server({ 'GET /vault/restart/notice': [notice] }).deps)

    assert.deepEqual(await restart.notice(), notice)
  }
})

test('a Box that alone opens an item refuses the restart up front: nothing starts, no key changes', async () => {
  const refusal = ex.refusedBoxReader as { error: { code: string; message: string } }
  const refused = buildAtlasError(refusal.error.message, refusal.error.code)
  const s = server({ 'POST /vault/restart/challenge': [refused] })
  const restart = vaultRestart(s.deps)

  await assert.rejects(restart.start('password'), refused)
  await assert.rejects(restart.answer({ password: 'x' }))
  await assert.rejects(restart.finish(true))
  assert.deepEqual(s.log, [])
  assert.ok(contract.errors.includes('vault_restart_box_reader'))
})

test('refused again at the end, the old key stays and the receipt is kept for no other use', async () => {
  const refusal = ex.refusedBoxReader as { error: { code: string; message: string } }
  const refused = buildAtlasError(refusal.error.message, refusal.error.code)
  const s = server({
    'POST /vault/restart/challenge': [ex.challengePassword],
    'POST /vault/restart/challenge/answer': [ex.answerDone],
    'POST /vault/restart': [refused],
  })
  const restart = vaultRestart(s.deps)

  await restart.start('password')
  await restart.answer({ password: 'fictional' })
  await assert.rejects(restart.finish(true), refused)
  assert.deepEqual(s.log, [])
})
