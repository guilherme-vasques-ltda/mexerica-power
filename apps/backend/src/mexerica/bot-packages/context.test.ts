import { beforeEach, describe, expect, test } from 'bun:test'

import { packageBlock, withPackageCommand } from './context'
import { installPackage } from './install'
import { fakePackageDeps, OWNER, packageArchive } from './test-support'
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
  test('its skills, commands, listed connections and notes', async () => {
    const block = await packageBlock({ ...at, guest: false }, deps)

    for (const text of [
      '- write-reply: Drafts a reply',
      '- /inbox: Sums up the inbox (needs gmail)',
      '- gmail (required)',
      '- notion (recommended)',
      '- Keep replies short.',
    ])
      expect(block).toContain(text)
  })

  test('a guest’s turn has no notes, and a Bot with no package nothing at all', async () => {
    expect(await packageBlock({ ...at, guest: true }, deps)).not.toContain('Keep replies short.')
    expect(await packageBlock({ ...at, sessionId: 'bot-b', guest: false }, deps)).toBe('')
    expect(await packageBlock({ ...at, teamId: 'team-b', guest: false }, deps)).toBe('')
  })
})

test('a package that cannot be read does not stop the turn', async () => {
  const broken = { ...deps, source: () => Promise.reject(new Error('down')) }

  expect(await packageBlock({ ...at, guest: false }, broken)).toBe('')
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
})
