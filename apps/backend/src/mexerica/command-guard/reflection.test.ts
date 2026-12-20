import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import Redis from 'ioredis'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import { decideReflection, isSubstantiveJustification } from './reflection'
import { reflectionPrompt } from './reflection-copy'

const reason = 'Remove only the fixture outputs so the project tests can begin again.'

test.each([
  undefined,
  '',
  'ok',
  'sim',
  'confirmado',
  'proceed',
  'yes',
  'ok! yes. pode ir? yes; confirmado',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
])('a short, generic or repeated answer %j is not a reason', (value) =>
  expect(isSubstantiveJustification(value)).toBe(false),
)

test('accepts a clear reason and ships a separate prompt for every supported language', () => {
  expect(isSubstantiveJustification(reason)).toBe(true)
  expect(
    isSubstantiveJustification('Limpar somente os resultados dos testes para começar de novo.'),
  ).toBe(true)
  expect(new Set(SUPPORTED_LANGUAGES.map(reflectionPrompt)).size).toBe(21)
})

test.skipIf(!process.env.TEST_REDIS_SOCKET)(
  'at most one concurrent retry across replicas, with no transfer across turns, devices or intents',
  async () => {
    const clients = [
      new Redis({ path: process.env.TEST_REDIS_SOCKET! }),
      new Redis({ path: process.env.TEST_REDIS_SOCKET! }),
    ] as const
    const request = {
      scope: {
        teamId: 'fixture-team',
        userId: 'fixture-actor',
        sessionId: 'fixture-chat',
        turnKey: randomUUID(),
      },
      deviceId: 'fixture-device',
      command: 'rm ./fixtures/*.tmp',
      justification: reason,
    }
    const take = (input: typeof request & { receipt?: string } = request) =>
      decideReflection(clients[0], input)
    const prompt = async (input: typeof request = request) => {
      const result = await take(input)

      if (result.outcome !== 'prompt') throw new Error(`Expected a prompt, got ${result.outcome}`)

      return result.receipt
    }

    try {
      await Promise.all(clients.map((client) => client.ping()))
      const receipt = await prompt()
      const otherTurn = { ...request, scope: { ...request.scope, turnKey: randomUUID() } }

      expect(await take({ ...otherTurn, receipt })).toEqual({ outcome: 'ask' })
      const otherReceipt = await prompt(otherTurn)

      expect(
        await take({ ...otherTurn, deviceId: 'other-fixture', receipt: otherReceipt }),
      ).toEqual({ outcome: 'ask' })
      const results = await Promise.all(
        clients.map((client) => decideReflection(client, { ...request, receipt })),
      )

      expect(results.filter(({ outcome }) => outcome === 'allow')).toHaveLength(1)
      expect(results.filter(({ outcome }) => outcome === 'ask')).toHaveLength(1)
      expect(await take()).toEqual({ outcome: 'ask' })
      const otherIntent = { ...otherTurn, scope: { ...otherTurn.scope, turnKey: randomUUID() } }
      const intentReceipt = await prompt(otherIntent)

      expect(
        await take({ ...otherIntent, command: 'rm ./fixtures/*.bak', receipt: intentReceipt }),
      ).toEqual({ outcome: 'ask' })
      const noReceipt = { ...otherTurn, scope: { ...otherTurn.scope, turnKey: randomUUID() } }

      await prompt(noReceipt)
      expect(await take(noReceipt)).toEqual({ outcome: 'ask' })
      const generic = { ...otherTurn, scope: { ...otherTurn.scope, turnKey: randomUUID() } }
      const genericReceipt = await prompt(generic)

      expect(await take({ ...generic, justification: 'ok', receipt: genericReceipt })).toEqual({
        outcome: 'generic',
      })
      expect(await take(generic)).toEqual({ outcome: 'ask' })
      const expiry = { ...otherTurn, scope: { ...otherTurn.scope, turnKey: randomUUID() } }
      const expiryReceipt = await prompt(expiry)

      await Bun.sleep(5)
      expect(await decideReflection(clients[1], { ...expiry, receipt: expiryReceipt }, 1)).toEqual({
        outcome: 'ask',
      })
    } finally {
      for (const client of clients) client.disconnect()
    }
  },
)
