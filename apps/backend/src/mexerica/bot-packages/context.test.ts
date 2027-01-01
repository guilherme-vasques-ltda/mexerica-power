import { beforeEach, describe, expect, test } from 'bun:test'

import { packageBlock, withPackageCommand } from './context'
import { installPackage } from './install'
import { fakePackageDeps, OWNER, packageArchive } from './test-support'
import { postedCommands } from './chat-commands'
import { botPackageToolModule } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const at = { sessionId: 'bot-a', teamId: 'team-a' }
const install = async (ready: string[] | null) => {
  const deps = fakePackageDeps(ready)

  await installPackage(OWNER, packageArchive(), deps)

  return deps
}
let deps = fakePackageDeps()

beforeEach(async () => {
  deps = await install([])
})

const call = async (args: object, using = deps, sessionId = 'bot-a') => {
  const ctx = { sessionId, teamId: 'team-a', userId: 'ana' } as PreviewToolContext
  const module = await botPackageToolModule(ctx, using)
  const result = await module.handlers(ctx).read_bot_package?.(args as Record<string, unknown>)

  return JSON.stringify(result ?? null)
}

describe('what the Bot is told', () => {
  test('its skills, commands and listed connections', async () => {
    const block = await packageBlock(at, deps)

    for (const text of [
      '- write-reply: Drafts a reply',
      '- /inbox: Sums up the inbox (needs gmail)',
      '- gmail (required)',
      '- notion (recommended)',
    ])
      expect(block).toContain(text)
  })

  test('a Bot with no package is told nothing', async () => {
    expect(await packageBlock({ ...at, sessionId: 'bot-b' }, deps)).toBe('')
    expect(await packageBlock({ ...at, teamId: 'team-b' }, deps)).toBe('')
  })
})

test('a package that cannot be read does not stop the turn', async () => {
  const broken = { ...deps, source: () => Promise.reject(new Error('down')) }

  expect(await packageBlock(at, broken)).toBe('')
})

describe('a command', () => {
  test('becomes its prompt before the agent sees it', async () => {
    expect(await withPackageCommand('/reply where is my cake?', at, deps)).toBe(
      'Use write-reply on the input.\n\nInput:\nwhere is my cake?',
    )
  })

  test('any other message is left as typed', async () => {
    for (const text of ['hello', '/compact', '/replying x', 'see /reply'])
      expect(await withPackageCommand(text, at, deps)).toBe(text)
    expect(await withPackageCommand('/reply x', { ...at, sessionId: 'bot-b' }, deps)).toBe(
      '/reply x',
    )
  })

  test('without its connection it says what to do instead; the others work', async () => {
    const blocked = await withPackageCommand('/inbox', at, deps)

    expect(blocked).not.toContain('Use read-inbox')
    expect(blocked).toContain('gmail')
    expect(await withPackageCommand('/inbox', at, await install(['GMAIL']))).toBe('Use read-inbox.')
    // The connections could not be read: nothing is held back on a guess.
    expect(await withPackageCommand('/inbox', at, await install(null))).toBe('Use read-inbox.')
  })
})

describe('read_bot_package', () => {
  test('gives the skill, its other files and the command, in a Task of the Bot too', async () => {
    expect(await call({ name: 'write-reply' })).toContain('Answer in two sentences.')
    expect(await call({ name: 'write-reply', file: 'tone.md' })).toContain('Warm and plain.')
    expect(await call({ name: '/reply' })).toContain('Use write-reply on the input.')
    expect(await call({ name: 'write-reply' }, deps, 'task-of-bot-a')).toContain('two sentences')
    expect(deps.reads()).toBe(0)
  })

  test('another Bot has no such tool', async () => {
    const module = await botPackageToolModule(
      { sessionId: 'bot-b', teamId: 'team-a', userId: 'ana' } as PreviewToolContext,
      deps,
    )

    expect(module.definitions).toEqual([])
  })

  test('only what needs the missing connection stops', async () => {
    expect(await call({ name: 'read-inbox' })).toContain('connection_missing')
    expect(await call({ name: 'read-inbox' }, await install(['gmail']))).toContain('Read the inbox')
    expect(await call({ name: 'write-reply', file: '../read-inbox/SKILL.md' })).toContain(
      'package_file_not_found',
    )
  })

  test('the starting notes are in nothing the Bot is given, in any chat', async () => {
    const ctx = { ...at, userId: 'ana' } as PreviewToolContext
    const { definitions } = await botPackageToolModule(ctx, deps)
    const given = [
      await packageBlock(at, deps),
      JSON.stringify(definitions),
      ...(await Promise.all(
        ['starting-notes', 'memories', 'write-reply', '/reply'].map((name) => call({ name })),
      )),
    ].join('\n')

    for (const { text } of (await deps.store.read(OWNER))!.memories)
      expect(given).not.toContain(text)
    expect(given).not.toMatch(/starting notes/iu)
  })
})

describe('a command posted in a chat', () => {
  const posts = [
    { index: 4, text: '/reply where is my cake?' },
    { index: 5, text: 'hello' },
    { index: 6, text: '/compact' },
    { index: 7, text: '/inbox' },
  ]

  test('goes with what it asks for, and nothing else does', async () => {
    const found = await postedCommands(OWNER, posts, deps.store)

    expect([...found.keys()]).toEqual([4, 7])
    expect(found.get(4)).toContain('Use write-reply on the input.')
    expect(found.get(4)).not.toContain('cake')
    expect(found.get(7)).toContain('read_bot_package')
    expect(found.get(7)).not.toContain('Use read-inbox.')
  })

  test('is nothing for another owner or on a failure', async () => {
    expect(await postedCommands({ ...OWNER, ownerId: 'bia' }, posts, deps.store)).toEqual(new Map())
    const broken = { read: () => Promise.reject(new Error('down')) }

    expect(await postedCommands(OWNER, posts, broken)).toEqual(new Map())
  })
})

describe('a required package method', () => {
  const target = { botId: 'bot-a', teamId: 'team-a', userId: 'ana' }
  const ref = { packageId: 'inbox-kit', skill: 'read-inbox' }

  test('pins the skill, checks exact accounts and distinguishes unknown connections from missing ones', async () => {
    const { checkRequiredMethod } = await import('./required-method')
    const installed = (await deps.store.read(OWNER))!
    const required = {
      ...ref,
      packageId: installed.packageId,
      accounts: [{ provider: 'gmail', account: 'Store' }],
    }
    const accounts = (id: string, label: string) =>
      Promise.resolve([{ provider: 'gmail', id, labels: [label] }])

    expect((await checkRequiredMethod(target, required, undefined, deps)).problem).toEqual({
      kind: 'unavailable',
    })
    const wrong = { ...deps, methodAccounts: () => accounts('other-account', 'Personal') }

    expect((await checkRequiredMethod(target, required, undefined, wrong)).problem).toEqual({
      kind: 'connection_missing',
      missing: ['gmail'],
    })
    const correct = { ...deps, methodAccounts: () => accounts('store-account', 'Store') }
    const first = await checkRequiredMethod(target, required, undefined, correct)

    expect(first.problem).toBeUndefined()
    expect(first.pin).toMatchObject({ revision: 1, accounts: ['store-account'] })
    const renamed = { ...deps, methodAccounts: () => accounts('old-store-account', 'Store') }

    expect((await checkRequiredMethod(target, required, first.pin, renamed)).problem).toEqual({
      kind: 'connection_missing',
      missing: ['gmail'],
    })
    expect(
      (await checkRequiredMethod({ ...target, userId: 'bia' }, required, first.pin, correct))
        .problem,
    ).toEqual({ kind: 'package_missing' })
  })

  test('rejects an updated revision, missing package and another Agent of the same owner', async () => {
    const { checkRequiredMethod } = await import('./required-method')
    const old = (await deps.store.read(OWNER))!
    const required = { ...ref, packageId: old.packageId }
    const available = {
      ...deps,
      methodAccounts: () => Promise.resolve([{ provider: 'gmail', id: 'mail', labels: [] }]),
    }
    const first = await checkRequiredMethod(target, required, undefined, available)

    await deps.store.replace(OWNER, { ...old, revision: 2, version: '2.0.0' }, new Date())
    expect(
      (await checkRequiredMethod(target, required, first.pin, available)).problem,
    ).toMatchObject({
      kind: 'method_changed',
      current: { revision: 2, packageVersion: '2.0.0' },
    })
    expect(
      (await checkRequiredMethod({ ...target, botId: 'bot-b' }, required, first.pin, available))
        .problem,
    ).toEqual({ kind: 'package_missing' })
    deps.rows.delete(OWNER.botId)
    expect((await checkRequiredMethod(target, required, first.pin, available)).problem).toEqual({
      kind: 'package_missing',
    })
  })
})
