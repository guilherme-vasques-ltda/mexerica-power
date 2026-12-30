// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSkillOriginDTO, recordSkillOrigin } from '@/lib/agent/skill-store/github/origin'
import {
  getSkillRecord,
  setupSkillMetadataIndexes,
  skillRecords,
} from '@/lib/agent/skill-store/metadata'
import { getSkillManifest, putSkillObjects } from '@/lib/agent/skill-store/service'
import * as store from '@/lib/agent/skill-store/skills-s3'
import { syncScope } from '@/lib/agent/skill-store/sync'
import { closeDb, connectDb } from '@/lib/db'
import { useSkillApproval } from '@/mexerica/skill-approval/gate'
import { approvedScopePackages } from '@/mexerica/skill-validation/delivery'

import { changeSkillArchive, confirmedSkillArchiveChanges } from './state'
import { archiveVersion } from './version'
import { holdSkillContent } from './write-guard'

import type { SkillsS3Client } from '@/lib/agent/skill-store/skills-s3'

describe.skipIf(!process.env.TEST_MONGODB_URI)('reversible Skills archive', () => {
  const team = new ObjectId().toHexString()
  const unrelated = new ObjectId().toHexString()
  const user = new ObjectId().toHexString()
  const scope = `teams/${team}`
  const otherScope = `teams/${unrelated}`
  const previousCache = config.skillsStore.cacheDir
  const entry = Buffer.from(
    '---\nname: cookbook\ndescription: Describe the cookbook\n---\n\nRead the cookbook.',
  )
  const reference = Buffer.from('Original steps')
  const content = new Map([
    [`${scope}/skills/cookbook/SKILL.md`, entry],
    [`${scope}/skills/cookbook/reference.md`, reference],
    [`${otherScope}/skills/cookbook/SKILL.md`, entry],
  ])
  const object = (key: string, body: Buffer) => ({
    key,
    etag: `etag-${String(body.length)}`,
    size: body.length,
    lastModified: new Date(0),
    contentType: 'text/markdown',
  })
  const fake = {
    listUnderPrefix: async (prefix: string) =>
      Array.from(content.entries())
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, body]) => object(key, body)),
    getObjectBody: async (key: string) => content.get(key)!,
  } as unknown as SkillsS3Client
  let clean = () => {}

  beforeAll(async () => {
    await connectDb()
    await setupSkillMetadataIndexes()
    config.skillsStore.cacheDir = await mkdtemp(path.join(tmpdir(), 'skill-archive-'))
    const configured = spyOn(store, 'isSkillsS3Configured').mockReturnValue(true)
    const storage = spyOn(store, 'getSkillsStore').mockReturnValue(fake)
    const restorePolicy = useSkillApproval({ enabled: () => false })

    clean = () => {
      restorePolicy()
      configured.mockRestore()
      storage.mockRestore()
    }
  })

  afterAll(async () => {
    clean()
    if (config.skillsStore.cacheDir !== previousCache)
      await rm(config.skillsStore.cacheDir, { recursive: true, force: true })
    config.skillsStore.cacheDir = previousCache
    await skillRecords().deleteMany({ teamId: { $in: [team, unrelated] } })
    await closeDb()
  })

  test('archives legacy files, reconciles a lost reply, and restores the same files and link', async () => {
    await recordSkillOrigin({
      scope,
      name: 'cookbook',
      repo: 'sample/cookbook',
      ref: 'main',
      path: 'skills/cookbook',
      commitSha: 'a'.repeat(40),
      contentHash: '',
      installedEtags: {},
      installedAt: new Date(0),
      installedByUserId: user,
    })
    const origin = await getSkillOriginDTO(scope, 'cookbook')

    await syncScope(scope)
    expect((await approvedScopePackages(scope)).get('cookbook')?.get('reference.md')).toEqual(
      reference,
    )

    const manifest = await getSkillManifest(scope, true)
    const name = 'cookbook'
    const version = manifest.skills[0]!.archiveVersion!
    const target = { name, version }
    const mutationId = randomUUID()

    expect(version).toBe('0:')
    expect(await getSkillRecord(scope, name)).toBeNull()
    expect(
      await changeSkillArchive(
        scope,
        [target, target, { name: 'gone', version }],
        true,
        mutationId,
        user,
      ),
    ).toEqual([
      { name, status: 'applied' },
      { name: 'gone', status: 'refused' },
    ])
    expect(
      await confirmedSkillArchiveChanges(scope, [name, 'gone'], mutationId, true, user),
    ).toEqual([name])
    expect(
      await confirmedSkillArchiveChanges(scope, [name], mutationId, true, 'someone-else'),
    ).toEqual([])
    expect(await confirmedSkillArchiveChanges(otherScope, [name], mutationId, true, user)).toEqual(
      [],
    )
    expect((await getSkillManifest(otherScope)).skills.map((row) => row.name)).toEqual([name])
    expect((await getSkillManifest(scope)).skills).toEqual([])
    expect((await approvedScopePackages(scope)).has(name)).toBe(false)
    expect(await getSkillRecord(scope, name)).toMatchObject({ status: 'active', revision: 0 })

    const archived = (await getSkillManifest(scope, true)).archivedSkills![0]!

    expect(archived.name).toBe(name)
    expect(archived.fileCount).toBe(2)
    expect(await changeSkillArchive(scope, [target], true, mutationId, user)).toEqual([
      { name, status: 'applied' },
    ])
    expect(await changeSkillArchive(scope, [target], false, randomUUID(), user)).toEqual([
      { name, status: 'refused' },
    ])

    await expect(
      putSkillObjects(
        scope,
        [
          {
            key: 'skills/cookbook/SKILL.md',
            body: Buffer.from('# edit'),
          },
        ],
        { actor: { source: 'desktop', userId: user } },
      ),
    ).rejects.toMatchObject({ code: 'skill_archived' })

    const restore = { name, version: archived.archiveVersion! }

    expect(await changeSkillArchive(scope, [restore], false, randomUUID(), user)).toEqual([
      { name, status: 'applied' },
    ])
    expect((await approvedScopePackages(scope)).get(name)).toEqual(
      new Map([
        ['reference.md', reference],
        ['SKILL.md', entry],
      ]),
    )
    expect(await getSkillOriginDTO(scope, name)).toEqual(origin)
    expect((await getSkillManifest(scope, true)).archivedSkills).toEqual([])
  })

  test('refuses archiving while a content writer holds the skill', async () => {
    const name = 'cookbook'
    const version = archiveVersion(await getSkillRecord(otherScope, name))

    await using _held = await holdSkillContent(otherScope, name)

    expect(
      await changeSkillArchive(otherScope, [{ name, version }], true, randomUUID(), user),
    ).toEqual([{ name, status: 'refused' }])
    expect(await getSkillRecord(otherScope, name)).toBeNull()
  })
})
