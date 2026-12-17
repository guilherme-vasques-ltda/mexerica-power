import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useSkillStoreMetadata } from '@/lib/test/doubles/skill-store-metadata'
import { useSkillStoreService } from '@/lib/test/doubles/skill-store-service'
import { useSkillStoreSync } from '@/lib/test/doubles/skill-store-sync'

const userId = 'a'.repeat(24)
const teamId = 'b'.repeat(24)
const other = 'c'.repeat(24)
const ctx = {
  teamId,
  userId,
  sessionId: 'chat',
  locale: 'pt',
  conversationOwnerUserId: userId,
  turnOrigin: 'user',
} as const
const team = `teams/${teamId}`
const personal = `${team}/users/${userId}`
let root: string
let member = true
let revision = 1
let script = 'print(1)'
const scopes: string[] = []
const files = (scope: string): Record<string, string> =>
  scope === personal
    ? { 'skills/mine/SKILL.md': 'personal' }
    : {
        'skills/mine/SKILL.md': 'shadowed',
        'skills/demo/SKILL.md': 'Authored guidance',
        'skills/demo/scripts/run.py': script,
        'skills/demo/scripts/.env': 'not a script',
        'skills/demo/scripts/config.json': '{}',
        'skills/demo/scripts/config.js': 'module.exports = {}',
        'skills/demo/scripts/link.sh': 'personal',
        'skills/demo/scripts/../bad.sh': 'bad',
        'skills/demo/scripts/raw.js': '\0',
        'skills/demo/scripts/unsafe.sh': `password=${'Zx4!'.repeat(8)}`,
        'skills/robot/SKILL.md': 'agent',
        'skills/teable/SKILL.md': 'withheld',
        'skills/github/SKILL.md': 'reserved',
        'skills/deleted/SKILL.md': 'deleted',
      }

useIdentity({ getTeamMembership: async () => (member ? { role: 'EDITOR' } : null) })
useAgentDb({ getConversationBySessionId: async () => ctx })
useSkillStoreService({
  isSkillsStoreConfigured: () => true,
  listBuiltinSkillNames: async () => ['github'],
})
useSkillStoreMetadata({
  listSkillRecords: async (scope, names) =>
    names.map((name) => ({
      scope,
      name,
      teamId,
      revision,
      updatedByUserId: scope === team ? other : userId,
      updatedSource: name === 'robot' ? 'agent' : 'desktop',
      status: name === 'deleted' ? 'deleted' : 'active',
    })),
})
const sync = useSkillStoreSync({
  syncScope: async (scope) => {
    scopes.push(scope)

    return { scope, cacheDir: join(root, scope), totalBytes: 500 }
  },
  readScopeManifest: async (scope) => ({
    scope,
    objects: Object.fromEntries(
      Object.entries(files(scope)).map(([key, text]) => [key, { size: Buffer.byteLength(text) }]),
    ),
  }),
})
const { resourceSkills, resourceSkill, resourceScript } = await import('./resource-skills')

beforeEach(async () => {
  scopes.length = 0
  member = true
  revision = 1
  script = 'print(1)'
  root = await mkdtemp(join(tmpdir(), 'resource-skills-'))
  for (const scope of [team, personal]) {
    for (const [key, text] of Object.entries(files(scope))) {
      if (key.endsWith('link.sh') || key.includes('..')) continue
      const path = join(root, scope, key)

      await mkdir(join(path, '..'), { recursive: true })
      await writeFile(path, text)
    }
  }
  await symlink(
    join(root, personal, 'skills/mine/SKILL.md'),
    join(root, team, 'skills/demo/scripts/link.sh'),
  )
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

test('only authorized metadata and safe scripts are offered; content stays separate', async () => {
  const skills = await resourceSkills(ctx)

  expect(scopes).toEqual([personal, team])
  expect(skills.map(({ name }) => name)).toEqual(['mine', 'demo'])
  const [mine, demo] = skills

  expect(mine!.author).toBe('personal')
  expect(demo!.author).toMatch(/^team:[a-f0-9]{16}$/u)
  expect(JSON.stringify(skills)).not.toContain(other)
  expect(JSON.stringify(skills)).not.toContain('Authored')
  expect(await resourceSkill(ctx, mine!.id, mine!.hash)).toBe('personal')
  const { id, hash, scripts } = demo!

  expect(id).toMatch(/^[a-f0-9]{64}$/u)
  expect(hash).toMatch(/^[a-f0-9]{64}$/u)
  expect(await resourceSkill(ctx, id, hash)).toBe('Authored guidance')
  const digest = createHash('sha256').update(script).digest('hex')

  expect(scripts).toEqual([{ path: 'scripts/run.py', hash: digest }])
  expect(await resourceScript(ctx, id, hash, 'scripts/run.py', digest)).toEqual(Buffer.from(script))
  for (const path of [
    '../run.py',
    'scripts/../scripts/run.py',
    'scripts/link.sh',
    'scripts/.env',
  ]) {
    await expect(resourceScript(ctx, id, hash, path, digest)).rejects.toThrow('skill_unavailable')
  }
  await expect(resourceScript(ctx, id, hash, 'scripts/run.py', 'wrong')).rejects.toThrow()
})

test('owner, team membership and version are checked on every read', async () => {
  for (const override of [
    { userId: other },
    { teamId: other },
    { conversationOwnerUserId: other },
    { turnOrigin: 'trigger' },
    { turnOrigin: undefined },
  ] as const) {
    expect(await resourceSkills({ ...ctx, ...override })).toEqual([])
  }
  expect(scopes).toEqual([])
  const { id, hash, scripts } = (
    await resourceSkills({ ...ctx, conversationOwnerUserId: undefined })
  )[1]!
  const file = scripts[0]!

  member = false
  await expect(resourceSkill(ctx, id, hash)).rejects.toThrow()
  member = true
  revision++
  await expect(resourceSkill(ctx, id, hash)).rejects.toThrow()
  revision--
  script = 'print(2)'
  await writeFile(join(root, team, 'skills/demo/scripts/run.py'), script)
  await expect(resourceSkill(ctx, id, hash)).rejects.toThrow()
  await expect(resourceScript(ctx, id, hash, file.path, file.hash)).rejects.toThrow()
})

test('store failure never falls back to stale files or exposes internal error details', async () => {
  const { id, hash } = (await resourceSkills(ctx))[0]!

  sync({
    syncScope: async () => {
      throw new Error('private storage details')
    },
  })
  expect(await resourceSkills(ctx)).toEqual([])
  await expect(resourceSkill(ctx, id, hash)).rejects.toThrow('skill_unavailable')
})
