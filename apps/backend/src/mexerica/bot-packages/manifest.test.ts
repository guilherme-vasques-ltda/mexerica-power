import { describe, expect, test } from 'bun:test'

import { botBundleSchema } from '@/lib/agent/bot-import/manifest'

import { packageManifest } from './test-support'

const accepts = (value: unknown) => botBundleSchema.safeParse(value).success
const bot = packageManifest().bots[0]!

describe('the complete package in the import format', () => {
  test('every element is accepted together', () => {
    expect(accepts(packageManifest())).toBe(true)
  })

  test('no field can carry a connection, an account or a permission', () => {
    const value = packageManifest()

    for (const extra of [
      { requirements: [{ ...value.requirements[0], connectionId: 'abc' }] },
      { connections: [{ provider: 'gmail' }] },
      { source: { ...value.source, ownerId: 'ana' } },
      { bots: [{ ...bot, credentialAccess: { gmailAccountIds: ['1'] } }] },
      { bots: [{ ...bot, permissions: ['full'] }] },
      { bots: [{ ...bot, files: [{ path: 'a.txt', destination: 'a.txt' }] }] },
      { bots: [bot, { ...bot, key: 'other' }] },
    ])
      expect(accepts({ ...value, ...extra })).toBe(false)
  })

  test('what an item needs has to be in the list the person sees', () => {
    const commands = [{ key: 'x', description: 'X', prompt: 'X', needs: ['slack'] }]

    expect(accepts(packageManifest({ bot: { commands } }))).toBe(false)
  })

  test('routine scopes are only provider names already declared on the package', () => {
    const schedule = bot.schedules[0]!
    const withConnections = (connections: string[]) =>
      packageManifest({ bot: { schedules: [{ ...schedule, connections }] } })

    expect(accepts(withConnections([]))).toBe(true)
    expect(accepts(withConnections(['gmail']))).toBe(true)
    expect(accepts(withConnections(['gmail', 'gmail']))).toBe(false)
    expect(accepts(withConnections(['unknown']))).toBe(false)
  })

  test('the older formats keep their rules', () => {
    const template = {
      ...packageManifest({ bot: { memories: [], commands: undefined, skills: [] } }),
      source: { application: 'nuphos-template', templateId: 'desk', version: '1.0.0' },
    }

    expect(accepts(template)).toBe(true)
    expect(accepts({ ...template, bots: [{ ...template.bots[0], memories: ['x'] }] })).toBe(false)
    expect(accepts({ ...template, bots: [{ ...template.bots[0], commands: bot.commands }] })).toBe(
      false,
    )
  })
})
