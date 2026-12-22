import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { afterAll, expect, test } from 'bun:test'

import { getScopeCacheDir } from '@/lib/agent/skill-store/sync'

import { livePackItems } from './items'

const teamId = 'a1b2c3d4e5f6a7b8c9d01597'
const scope = `teams/${teamId}`
const dir = getScopeCacheDir(scope)

afterAll(() => fs.rm(dir, { recursive: true, force: true }))

test('team skills are packs with their description; a built-in name is left out', async () => {
  const objects: Record<string, unknown> = {}

  for (const name of ['release-notes', 'github']) {
    const body = `---\nname: ${name}\ndescription: Writes the notes.\n---\nText`
    const key = `skills/${name}/SKILL.md`

    await fs.mkdir(path.join(dir, 'skills', name), { recursive: true })
    await fs.writeFile(path.join(dir, key), body)
    objects[key] = {
      etag: 'synthetic',
      size: Buffer.byteLength(body),
      sha256: createHash('sha256').update(body).digest('hex'),
    }
  }
  await fs.writeFile(
    path.join(dir, '.manifest.json'),
    JSON.stringify({ scope, syncedAt: '2026-12-22T00:00:00.000Z', objects }),
  )
  const source = { sessionId: 'bot', teamId, userId: 'owner', mcpServerIds: [] }

  expect(await livePackItems(source, new Set(['skill'] as const))).toEqual([
    {
      id: 'skill:release-notes',
      kind: 'skill',
      name: 'release-notes',
      description: 'Writes the notes.',
    },
  ])
  expect(await livePackItems(source, new Set())).toEqual([])
})
