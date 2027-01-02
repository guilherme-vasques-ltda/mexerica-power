import { describe, expect, setSystemTime, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { skillNameFromObjectKey, teamSkillsScope } from '@/lib/agent/skill-store/service'
import { AppError, errorHandler } from '@/lib/errors'
import * as identity from '@/lib/identity'

import { heldSkillWrites } from './agent-writes'
import { checkSkillPackUpdates, removeSkillPack, updateSkillPack } from './pack-updates'
import { installSkillPack, listSkillPacks, previewSkillPack } from './packs'
import { holdPlainSkills, LOCK_TIMING } from './pack-writes'
import { installId, packInstallOf, withPackIds, writtenKeys } from './provenance'
import { createSkillPackRoutes, skillPackCapabilities } from './routes'
import { SKILL_PACK_SOURCES } from './sources'

import type { SkillPackDeps } from './packs'
import type { PackInstall, PackWrite } from './provenance'
import type { PackReview, Reviews } from './reviews'
import type { SkillPackSource } from './sources'
import type { GithubSkillCandidate } from '@/lib/agent/skill-store/github/install'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'
import type { SkillMutationContext as MutationContext } from '@/lib/agent/skill-store/service'

const SHA = 'a'.repeat(40)
const TEAM = '64b5f1c2e4b0a1d2c3e4f501'
const USER = '64b5f1c2e4b0a1d2c3e4f502'
const text = (value: string) => new TextEncoder().encode(value)
const given = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('download not passed')

  return value
}

const pack: SkillPackSource = {
  ...SKILL_PACK_SOURCES[0]!,
  id: 'test-pack',
  owner: 'acme',
  repo: 'skills',
  maxBytes: 10_000,
}

function archive(extra: Record<string, string> = {}) {
  const files: Record<string, string> = {
    LICENSE: 'MIT License\n\nPermission is hereby granted, free of charge, to any person',
    'skills/tdd/SKILL.md': '---\nname: tdd\ndescription: Test first\n---\n',
    'skills/tdd/scripts/run.sh': 'echo hi',
    'skills/tdd/helper': '#!/usr/bin/env python3\nprint(1)',
    'skills/tdd/notes.md': '# notes',
    ...extra,
  }

  return {
    commitSha: SHA,
    files: new Map(Object.entries(files).map(([path, body]) => [path, text(body)])),
    skipped: [],
  }
}

function memoryReviews(seed: PackReview[] = []): Reviews & { all: PackReview[] } {
  const all = [...seed]

  return {
    all,
    issue: async (review) => {
      const _id = `r${String(all.length + 1)}`

      all.push({ ...review, _id, expiresAt: new Date(Date.now() + 60_000) })

      return _id
    },
    find: async (id) => all.find((review) => review._id === id) ?? null,
  }
}

function memoryLocks() {
  const held = new Map<string, { owner: string; until: number }>()

  return {
    held,
    acquire: async (scope: string, names: string[], owner: string, ms: number) => {
      const ids = names.map((name) => installId(scope, name))
      const busy = ids.some((id) => {
        const lock = held.get(id)

        return lock && lock.owner !== owner && lock.until > Date.now()
      })

      if (busy) return false
      for (const id of ids) held.set(id, { owner, until: Date.now() + ms })

      return true
    },
    renew: async (scope: string, names: string[], owner: string, ms: number) => {
      const mine = names.map((name) => held.get(installId(scope, name)))
      const kept = mine.every((lock) => lock?.owner === owner && lock.until > Date.now())

      for (const lock of mine) if (kept && lock) lock.until = Date.now() + ms

      return kept
    },
    owns: async (scope: string, names: string[], owner: string) =>
      names.every((name) => {
        const lock = held.get(installId(scope, name))

        return lock?.owner === owner && lock.until > Date.now()
      }),
    release: async (scope: string, names: string[], owner: string) => {
      for (const name of names) {
        const id = installId(scope, name)

        if (held.get(id)?.owner === owner) held.delete(id)
      }
    },
  }
}

function memoryProvenance() {
  const installs = new Map<string, PackInstall>()
  const forgotten: string[] = []
  /** Mutation ids the skill store recorded as applied. */
  const applied = new Set<string>()
  const stored = (origins: SkillOrigin[], name: string) => origins.find((o) => o.name === name)
  const wrote = (install: PackInstall) =>
    Boolean(install.write) &&
    writtenKeys(install.write!.mutationId, install.name).some((key) => applied.has(key))

  return {
    installs,
    forgotten,
    applied,
    begin: async (
      scope: string,
      packId: string,
      op: Omit<PackWrite, 'commitSha'>,
      commits: Record<string, string>,
      origins: SkillOrigin[],
    ) => {
      for (const [name, commitSha] of Object.entries(commits)) {
        if (installs.get(installId(scope, name))?.write) throw new Error('E11000 duplicate key')
        const id = installId(scope, name)
        const had = installs.get(id)
        const kept = had ? packInstallOf(had, stored(origins, name)) : null

        installs.set(id, {
          _id: id,
          scope,
          name,
          packId,
          commitSha: kept?.commitSha ?? null,
          installedAt: kept?.installedAt ?? null,
          write: { ...op, commitSha },
          recordedAt: new Date(),
        })
      }
    },
    finish: async (scope: string, opId: string, names: string[], origins: SkillOrigin[]) => {
      for (const name of names) {
        const id = installId(scope, name)
        const install = installs.get(id)

        if (install?.write?.opId !== opId) continue
        const settled = packInstallOf(install, stored(origins, name), wrote(install))

        const origin = stored(origins, name)

        if (
          wrote(install) &&
          !(
            origin?.commitSha === install.write.commitSha &&
            origin.installedAt >= install.write.since
          )
        )
          continue
        if (settled) installs.set(id, { ...install, ...settled, write: null })
        else if (install.commitSha === null) installs.delete(id)
        else installs.set(id, { ...install, write: null })
      }
    },
    extend: async (scope: string, opId: string, names: string[], until: Date) => {
      for (const name of names) {
        const write = installs.get(installId(scope, name))?.write

        if (write?.opId === opId) write.until = until
      }
    },
    unsettled: async (scope: string, names: string[]) =>
      names.flatMap((name) => {
        const install = installs.get(installId(scope, name))

        return install?.write ? [install] : []
      }),
    forget: async (scope: string, names: string[]) => {
      forgotten.push(...names)
      for (const name of names) installs.delete(installId(scope, name))
    },
    attach: async (origins: SkillOrigin[]) =>
      withPackIds(
        origins,
        installs,
        new Set([...installs.values()].filter(wrote).map((install) => install._id)),
      ),
  }
}

function origin(name: string, repo = 'acme/skills'): SkillOrigin & { packId?: string } {
  return {
    packId: repo === 'acme/skills' ? 'test-pack' : undefined,
    _id: name,
    scope: `teams/${TEAM}`,
    name,
    repo,
    ref: null,
    path: `skills/${name}`,
    commitSha: SHA,
    contentHash: 'x',
    installedEtags: {},
    installedAt: new Date('2026-12-05T00:00:00Z'),
    installedByUserId: USER,
  }
}

function offeredStub(known: string[]) {
  const shas = new Set(known)

  return {
    record: async (_pack: SkillPackSource, sha: string) => {
      shas.add(sha)
    },
    has: async (_pack: SkillPackSource, sha: string) => shas.has(sha),
  }
}

function deps(
  overrides: Partial<Omit<SkillPackDeps, 'reviews' | 'provenance' | 'locks'>> & {
    reviews?: ReturnType<typeof memoryReviews>
  } = {},
) {
  const downloads: string[] = []
  const reviews = memoryReviews()
  const provenance = memoryProvenance()
  const locks = memoryLocks()
  const stored = new Map<string, SkillOrigin & { packId?: string }>(
    [
      origin('tdd'),
      origin('other', 'someone/else'),
      { ...origin('tagged'), ref: 'v1' },
      { ...origin('unproven'), packId: undefined },
    ].map((o) => [o.name, o]),
  )

  /** Each skill's file ETags, as the skill store lists them. */
  const files = new Map<string, Record<string, string>>(
    [...stored.keys()].map((name) => [name, { [`skills/${name}/SKILL.md`]: 'v1' }]),
  )

  return {
    downloads,
    reviews,
    provenance,
    locks,
    files,
    etags: async (_scope: string, name: string) => files.get(name) ?? {},
    sources: [pack],
    download: async (source) => {
      downloads.push(`${source.owner}/${source.repo}`)

      return archive()
    },
    stored,
    origins: async () => provenance.attach([...stored.values()]),
    preview: async (_scope, source, download) => {
      const read = await given(download)(parseGithubSource(source), null)

      return {
        repo: source,
        ref: null,
        subpath: null,
        commitSha: read.commitSha,
        skills: [
          {
            name: 'tdd',
            description: 'Test first',
            path: 'skills/tdd',
            fileCount: 4,
            totalBytes: 10,
            skipped: [],
            problem: null,
            warnings: [],
          },
        ],
        truncated: false,
      }
    },
    install: async (scope, input, mutation, download): Promise<GithubSkillCandidate[]> => {
      await given(download)(parseGithubSource(input.source), input.commitSha)
      for (const name of input.names) {
        if (name === 'broken') throw new AppError(502, 'source_unavailable', 'Download failed')
        provenance.applied.add(`${mutation.mutationId}:${name}`)
        stored.set(name, {
          ...origin(name),
          scope,
          packId: undefined,
          commitSha: input.commitSha,
          installedAt: new Date(),
        })
      }

      return input.names.map((name) => ({
        name,
        description: null,
        path: `skills/${name}`,
        fileCount: 1,
        totalBytes: 1,
        skipped: [],
        problem: null,
        warnings: [],
      }))
    },
    checkUpdates: async (_scope, download) => {
      const reports = []

      const tracked = [
        { name: 'tdd', repo: 'acme/skills', ref: null },
        { name: 'other', repo: 'someone/else', ref: null },
        { name: 'tagged', repo: 'acme/skills', ref: 'v1' },
      ]

      for (const { name, repo, ref } of tracked) {
        try {
          await given(download)(parseGithubSource(repo), ref)
        } catch (err) {
          if (!(err instanceof AppError) || err.code !== 'source_not_found') throw err
        }
        reports.push({
          name,
          repo,
          ref,
          path: 'skills/tdd',
          installedCommit: 'b'.repeat(40),
          latestCommit: SHA,
          status: 'update_available' as const,
          edited: false,
          changes: { added: ['helper'], changed: ['scripts/run.sh', 'SKILL.md'], removed: [] },
          problem: null,
        })
      }

      return reports
    },
    update: async () => [],
    remove: async () => ({}),
    skillExists: async (_scope, name) => name !== 'deleted',
    offered: offeredStub([SHA, 'c'.repeat(40)]),
    pendingUpdate: async (scope, packId) => ({
      _id: `${scope}|${packId}`,
      scope,
      teamId: TEAM,
      packId,
      latestCommit: 'c'.repeat(40),
      names: ['tdd', 'gone'],
      userIds: [USER],
      seenBy: [],
      pushedFor: null,
      checkedAt: new Date('2026-12-05T06:00:00Z'),
    }),
    ...overrides,
  } satisfies SkillPackDeps & {
    downloads: string[]
    stored: typeof stored
    files: typeof files
    etags: (scope: string, name: string) => Promise<Record<string, string>>
  }
}

/** A preview by USER in `scope`, as the app shows it before installing. */
const reviewed = async (d: SkillPackDeps, scope = 'scope') =>
  (await previewSkillPack(scope, 'test-pack', USER, d)).reviewId

const context = { actor: { userId: USER, source: 'import' as const } }

describe('skill packs', () => {
  test('the list shows each pack and the skills installed from it, nothing else', async () => {
    const [listed] = await listSkillPacks('scope', deps())

    expect(listed?.repo).toBe('acme/skills')
    expect(listed?.license).toBe('MIT')
    expect(listed?.installed.map((skill) => skill.name)).toEqual(['tdd'])
    expect(listed?.installed[0]?.commitSha).toBe(SHA)
    expect(listed?.update).toEqual({
      latestCommit: 'c'.repeat(40),
      names: ['tdd'],
      checkedAt: '2026-12-05T06:00:00.000Z',
    })
  })

  test('a preview pins the commit, reads the license and flags executables', async () => {
    const preview = await previewSkillPack('scope', 'test-pack', USER, deps())

    expect(preview.commitSha).toBe(SHA)
    expect(preview.license).toMatchObject({ spdx: 'MIT', file: 'LICENSE', matches: true })
    expect(preview.skills[0]?.executables).toEqual(['helper', 'scripts/run.sh'])
  })

  test('a license that changed upstream is reported', async () => {
    const changed = deps({
      download: async () => archive({ LICENSE: 'All rights reserved' }),
    })

    expect((await previewSkillPack('scope', 'test-pack', USER, changed)).license.matches).toBe(
      false,
    )
  })

  test('an unknown pack is refused', async () => {
    await expect(previewSkillPack('scope', 'nope', USER, deps())).rejects.toMatchObject({
      code: 'skill_pack_not_found',
    })
  })

  test('a pack larger than its limit is refused before anything is installed', async () => {
    const big = deps({ download: async () => archive({ 'big.bin': 'x'.repeat(20_000) }) })

    await expect(previewSkillPack('scope', 'test-pack', USER, big)).rejects.toMatchObject({
      code: 'skill_pack_too_large',
    })
  })

  test('only the pack repository is downloaded', async () => {
    const d = deps()

    const reviewId = await reviewed(d)

    await installSkillPack(
      'scope',
      'test-pack',
      { commitSha: SHA, names: ['tdd'], reviewId },
      context,
      d,
    )
    const { updates } = await checkSkillPackUpdates('scope', 'test-pack', USER, d)

    expect(d.downloads).toEqual(['acme/skills', 'acme/skills', 'acme/skills'])
    expect(updates.map((u) => u.name)).toEqual(['tdd'])
    expect(updates[0]?.executables).toEqual(['helper', 'scripts/run.sh'])
  })

  test('only a commit this server read at the official head can be installed', async () => {
    const d = deps({ offered: offeredStub([]) })
    const forged = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'install',
      commits: { tdd: SHA },
    })

    await expect(
      installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId: forged },
        context,
        d,
      ),
    ).rejects.toMatchObject({ code: 'skill_pack_unknown_commit' })
    expect(d.downloads).toEqual([])
    const reviewId = await reviewed(d)

    await installSkillPack(
      'scope',
      'test-pack',
      { commitSha: SHA, names: ['tdd'], reviewId },
      context,
      d,
    )
    expect(d.downloads).toEqual(['acme/skills', 'acme/skills'])
  })

  test("an install needs this person's preview, in this scope, at this commit", async () => {
    const d = deps()
    const reviewId = await reviewed(d)
    const install = (
      input: { commitSha?: string; reviewId?: string },
      scope = 'scope',
      userId = USER,
    ) =>
      installSkillPack(
        scope,
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId, ...input },
        { actor: { userId, source: 'import' as const } },
        d,
      )

    for (const refused of [
      () => install({ reviewId: 'unknown' }),
      () => install({}, 'other-scope'),
      () => install({}, 'scope', '64b5f1c2e4b0a1d2c3e4f5ff'),
      () => install({ commitSha: 'c'.repeat(40) }),
    ])
      await expect(refused()).rejects.toMatchObject({ code: 'skill_pack_review_required' })
    expect(d.downloads).toEqual(['acme/skills'])
    await install({})
    expect(d.provenance.installs.get(installId('scope', 'tdd'))).toMatchObject({
      packId: 'test-pack',
      commitSha: SHA,
      write: null,
    })
  })

  test('a batch that fails half way marks the skill it wrote and drops the one it did not', async () => {
    const d = deps()
    const reviewId = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'install',
      commits: { tdd: SHA, broken: SHA },
    })

    await expect(
      installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd', 'broken'], reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ code: 'source_unavailable' })
    expect(d.provenance.installs.get(installId('scope', 'tdd'))).toMatchObject({
      commitSha: SHA,
      write: null,
    })
    expect(d.provenance.installs.has(installId('scope', 'broken'))).toBe(false)
    expect(d.locks.held.size).toBe(0)
    const tdd = (await d.origins('scope')).find((o) => o.name === 'tdd')

    expect(tdd?.packId).toBe('test-pack')
  })

  test('two writes of one skill do not overlap, and the one that fails leaves the other alone', async () => {
    let finish = () => {}
    let reached = () => {}
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    const atGate = new Promise<void>((resolve) => {
      reached = resolve
    })
    const d = deps()
    const base = d.install
    let calls = 0

    d.install = async (...args) => {
      calls++
      if (calls === 1) {
        reached()
        await gate
      } else throw new AppError(502, 'source_unavailable', 'Download failed')

      return base(...args)
    }
    const install = async () =>
      installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId: await reviewed(d) },
        context,
        d,
      )
    const first = install()

    await atGate
    await expect(install()).rejects.toMatchObject({ code: 'skill_pack_busy' })
    await expect(holdPlainSkills('scope', ['tdd'], d, () => true)).rejects.toMatchObject({
      code: 'skill_pack_busy',
    })
    finish()
    await first
    expect(d.provenance.installs.get(installId('scope', 'tdd'))).toMatchObject({
      commitSha: SHA,
      write: null,
    })
    expect(d.locks.held.size).toBe(0)
  })

  test('a plain GitHub write holds the skill until it ends, and refuses a pack skill', async () => {
    const d = deps()

    await expect(holdPlainSkills('scope', ['tdd'], d, () => true)).rejects.toMatchObject({
      status: 409,
      code: 'skill_pack_managed',
    })
    await using _off = await holdPlainSkills('scope', ['tdd'], d, () => false)
    expect(d.locks.held.size).toBe(0)
    const plain = await holdPlainSkills('scope', ['fresh'], d, () => true)
    const reviewId = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'install',
      commits: { fresh: SHA },
    })

    await expect(
      installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['fresh'], reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ code: 'skill_pack_busy' })
    await plain[Symbol.asyncDispose]()
    expect(d.locks.held.size).toBe(0)
    await holdPlainSkills('scope', ['fresh'], d, () => true).then((h) => h[Symbol.asyncDispose]())
  })

  test('a file edited on the Skills page waits for a pack write, then makes the skill local', async () => {
    const d = deps()
    const tdd = { ...origin('tdd'), packId: undefined }
    const id = installId(tdd.scope, 'tdd')
    const packOf = async () => (await d.origins(tdd.scope)).find((o) => o.name === 'tdd')?.packId

    d.stored.set('tdd', tdd)
    d.provenance.installs.set(id, {
      _id: id,
      scope: tdd.scope,
      name: 'tdd',
      packId: 'test-pack',
      commitSha: SHA,
      installedAt: tdd.installedAt,
      write: null,
      recordedAt: tdd.installedAt,
    })
    const local = () =>
      holdPlainSkills(tdd.scope, ['tdd'], d, () => true, undefined, { abandon: false })

    expect(await d.locks.acquire(tdd.scope, ['tdd'], 'pack-op', 60_000)).toBe(true)
    await expect(local()).rejects.toMatchObject({ code: 'skill_pack_busy' })
    await d.locks.release(tdd.scope, ['tdd'], 'pack-op')

    // An edit that changes nothing (a file that is not there: 404) leaves the pack's skill.
    await local().then((h) => h[Symbol.asyncDispose]())
    expect(await packOf()).toBe('test-pack')
    await expect(holdPlainSkills(tdd.scope, ['tdd'], d, () => true)).rejects.toMatchObject({
      code: 'skill_pack_managed',
    })

    const edit = await local()

    expect(d.locks.held.size).toBe(1)
    d.files.set('tdd', { 'skills/tdd/SKILL.md': 'v2' })
    await edit[Symbol.asyncDispose]()
    expect(d.locks.held.size).toBe(0)
    expect(d.provenance.installs.has(id)).toBe(false)
    expect(await packOf()).toBeUndefined()
    await expect(checkSkillPackUpdates(tdd.scope, 'test-pack', USER, d)).resolves.toMatchObject({
      updates: [],
    })
    await holdPlainSkills(tdd.scope, ['tdd'], d, () => true).then((h) => h[Symbol.asyncDispose]())
  })

  test("the agent's skill tools hold the skill as the Skills page does", async () => {
    const d = deps()
    const tdd = { ...origin('tdd'), packId: undefined }
    const id = installId(tdd.scope, 'tdd')
    const key = 'skills/tdd/notes.md'
    const calls: string[] = []
    let during = 0
    let fail = false
    const agent = heldSkillWrites(
      (scope, target) =>
        holdPlainSkills(
          scope,
          [target.name ?? skillNameFromObjectKey(target.key ?? '') ?? ''],
          d,
          () => true,
          undefined,
          { abandon: Boolean(target.name) },
        ),
      {
        putSkillObjects: async (_scope, writes) => {
          during = d.locks.held.size
          if (fail) throw new Error('store failed')
          d.files.set('tdd', { ...d.files.get('tdd'), [writes[0]!.key]: 'agent' })
          calls.push(writes[0]!.key)

          return []
        },
        deleteSkillByName: async (_scope, name) => {
          d.files.delete(name)
          calls.push(`delete:${name}`)

          return { name, deletedCount: 1, keys: [] }
        },
      },
    )
    const save = () => agent.putSkillObjects(tdd.scope, [{ key, body: Buffer.from('n') }], context)

    d.stored.set('tdd', tdd)
    d.provenance.installs.set(id, {
      _id: id,
      scope: tdd.scope,
      name: 'tdd',
      packId: 'test-pack',
      commitSha: SHA,
      installedAt: tdd.installedAt,
      write: null,
      recordedAt: tdd.installedAt,
    })
    // While a pack or GitHub update holds the skill, the agent's save and delete store nothing.
    expect(await d.locks.acquire(tdd.scope, ['tdd'], 'an-update', 60_000)).toBe(true)
    await expect(save()).rejects.toMatchObject({ status: 409, code: 'skill_pack_busy' })
    await expect(agent.deleteSkillByName(tdd.scope, 'tdd', context)).rejects.toMatchObject({
      code: 'skill_pack_busy',
    })
    expect(calls).toEqual([])
    await d.locks.release(tdd.scope, ['tdd'], 'an-update')

    fail = true
    await expect(save()).rejects.toThrow('store failed')
    expect(d.locks.held.size).toBe(0)
    expect(d.provenance.installs.has(id)).toBe(true)
    fail = false
    await save()
    expect(calls).toEqual([key])
    expect(during).toBe(1)
    expect(d.locks.held.size).toBe(0)
    // What the agent saved is local content: the pack no longer updates the skill.
    expect(d.provenance.installs.has(id)).toBe(false)
    await agent.deleteSkillByName(tdd.scope, 'tdd', context)
    expect(calls).toEqual([key, 'delete:tdd'])
    expect(d.locks.held.size).toBe(0)
  })

  test('an edit that fails half way still makes the skill local, and frees it', async () => {
    const d = deps()
    const tdd = { ...origin('tdd'), packId: undefined }
    const id = installId(tdd.scope, 'tdd')

    d.stored.set('tdd', tdd)
    d.provenance.installs.set(id, {
      _id: id,
      scope: tdd.scope,
      name: 'tdd',
      packId: 'test-pack',
      commitSha: SHA,
      installedAt: tdd.installedAt,
      write: null,
      recordedAt: tdd.installedAt,
    })
    const edit = async () => {
      await using _hold = await holdPlainSkills(tdd.scope, ['tdd'], d, () => true, undefined, {
        abandon: false,
      })

      d.files.set('tdd', { 'skills/tdd/SKILL.md': 'v1', 'skills/tdd/half.md': 'h' })
      throw new Error('store failed')
    }

    await expect(edit()).rejects.toThrow('store failed')
    expect(d.provenance.installs.has(id)).toBe(false)
    expect(d.locks.held.size).toBe(0)
  })

  test('a pack write left half way, then edited, shows as edited and stays unsettled when an update is refused', async () => {
    const d = deps()
    const tdd = { ...origin('tdd'), packId: undefined }
    const id = installId(tdd.scope, 'tdd')
    const since = new Date('2026-12-05T01:00:00Z')
    const asked: string[][] = []
    const check: SkillPackDeps['checkUpdates'] = d.checkUpdates

    d.stored.set('tdd', tdd)
    d.provenance.installs.set(id, {
      _id: id,
      scope: tdd.scope,
      name: 'tdd',
      packId: 'test-pack',
      commitSha: SHA,
      installedAt: tdd.installedAt,
      write: null,
      recordedAt: since,
    })
    await d.provenance.begin(
      tdd.scope,
      'test-pack',
      { opId: 'u', mutationId: 'm-u', since, until: new Date('2026-12-05T01:10:00Z') },
      { tdd: SHA },
      [tdd],
    )
    d.provenance.applied.add('m-u:tdd:put')
    // A file saved by a writer that does not hold the skill, on top of the half-written ones.
    d.files.set('tdd', { 'skills/tdd/SKILL.md': 'from-the-pack', 'skills/tdd/notes.md': 'agent' })
    d.checkUpdates = async (...args: Parameters<typeof check>) =>
      (await check(...args)).map((r) => (r.name === 'tdd' ? { ...r, edited: true } : r))
    // As the skill store answers an update of an edited skill nobody confirmed.
    d.update = async (_scope, input) => {
      asked.push(input.overwriteEdited)
      throw new AppError(
        409,
        'skill_edited',
        'tdd was edited in Nuphos; confirm to replace the edits',
      )
    }
    const unsettled = () => d.provenance.installs.get(id)?.write?.opId

    expect((await d.origins(tdd.scope)).find((o) => o.name === 'tdd')).toMatchObject({
      packId: 'test-pack',
      pending: true,
    })
    await expect(
      holdPlainSkills(tdd.scope, ['tdd'], d, () => true, undefined, { abandon: false }),
    ).rejects.toMatchObject({ code: 'skill_pack_busy' })
    const { updates, reviewId } = await checkSkillPackUpdates(tdd.scope, 'test-pack', USER, d)

    expect(updates.find((u) => u.name === 'tdd')).toMatchObject({ edited: true })
    await expect(
      updateSkillPack(
        tdd.scope,
        'test-pack',
        { names: ['tdd'], overwriteEdited: ['tdd'], commits: { tdd: SHA }, reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'skill_edited' })
    // Refused before the pack records a write of its own: the earlier one is still there.
    expect(asked).toEqual([])
    expect(unsettled()).toBe('u')
    expect(d.locks.held.size).toBe(0)
    expect((await d.origins(tdd.scope)).find((o) => o.name === 'tdd')).toMatchObject({
      packId: 'test-pack',
      pending: true,
    })
    // So the Skills page still refuses the skill: its GitHub update, and an edit.
    await expect(holdPlainSkills(tdd.scope, ['tdd'], d, () => true)).rejects.toMatchObject({
      code: 'skill_pack_busy',
    })
    await expect(
      holdPlainSkills(tdd.scope, ['tdd'], d, () => true, undefined, { abandon: false }),
    ).rejects.toMatchObject({ code: 'skill_pack_busy' })
    expect(unsettled()).toBe('u')
    await removeSkillPack(tdd.scope, 'test-pack', { names: ['tdd'] }, context, d)
    expect(d.provenance.installs.has(id)).toBe(false)
  })

  test('an update the skill store refuses leaves the pack skill settled as it was', async () => {
    const d = deps()
    const tdd = { ...origin('tdd'), packId: undefined }
    const id = installId(tdd.scope, 'tdd')
    const settled = {
      _id: id,
      scope: tdd.scope,
      name: 'tdd',
      packId: 'test-pack',
      commitSha: SHA,
      installedAt: tdd.installedAt,
      write: null,
      recordedAt: tdd.installedAt,
    }

    d.stored.set('tdd', tdd)
    d.provenance.installs.set(id, settled)
    d.update = async () => {
      throw new AppError(
        409,
        'skill_edited',
        'tdd was edited in Nuphos; confirm to replace the edits',
      )
    }
    const { reviewId } = await checkSkillPackUpdates(tdd.scope, 'test-pack', USER, d)

    await expect(
      updateSkillPack(
        tdd.scope,
        'test-pack',
        { names: ['tdd'], overwriteEdited: [], commits: { tdd: SHA }, reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'skill_edited' })
    expect(d.provenance.installs.get(id)).toMatchObject({
      ...settled,
      recordedAt: expect.any(Date),
    })
    expect(d.locks.held.size).toBe(0)
  })

  test('deleting the skill on the Skills page clears a pack write abandoned half way', async () => {
    const d = deps()
    const since = new Date('2026-12-05T01:00:00Z')
    const later = () => new Date('2026-12-05T03:00:00Z')

    await d.provenance.begin(
      'scope',
      'test-pack',
      { opId: 'i', mutationId: 'm-i', since, until: new Date('2026-12-05T01:10:00Z') },
      { fresh: SHA },
      [],
    )
    d.provenance.applied.add('m-i:fresh')
    d.files.set('fresh', { 'skills/fresh/SKILL.md': 'half' })
    const local = (abandon: boolean) =>
      holdPlainSkills('scope', ['fresh'], d, () => true, later, { abandon })

    await expect(local(false)).rejects.toMatchObject({ code: 'skill_pack_busy' })
    const removal = await local(true)

    d.files.delete('fresh')
    await removal[Symbol.asyncDispose]()
    expect(d.provenance.installs.has(installId('scope', 'fresh'))).toBe(false)
    expect(d.locks.held.size).toBe(0)
  })

  test('a plain write whose check fails lets the skill go at once', async () => {
    const d = deps()
    const failing = {
      ...d,
      origins: async () => {
        throw new Error('database unavailable')
      },
    }

    await expect(holdPlainSkills('scope', ['fresh'], failing, () => true)).rejects.toThrow(
      'database unavailable',
    )
    expect(await d.locks.acquire('scope', ['fresh'], 'someone', 1000)).toBe(true)
  })

  test('a pack write whose renewal fails keeps the skill from the Skills page, and still owns it', async () => {
    let finish = () => {}
    let reached = () => {}
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    const atGate = new Promise<void>((resolve) => {
      reached = resolve
    })
    const d = { ...deps(), timing: { leaseMs: 1000, renewMs: 5 } }
    const base = d.install
    const renew = d.locks.renew

    d.install = async (...args) => {
      reached()
      await gate

      return base(...args)
    }
    const reviewId = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'install',
      commits: { fresh: SHA },
    })
    const first = installSkillPack(
      'scope',
      'test-pack',
      { commitSha: SHA, names: ['fresh'], reviewId },
      context,
      d,
    )

    await atGate
    d.locks.renew = async () => {
      throw new Error('database unavailable')
    }
    await Bun.sleep(20)
    d.locks.renew = renew
    // The lock lapses and someone else takes it: the unsettled write still refuses them.
    d.locks.held.clear()
    await expect(holdPlainSkills('scope', ['fresh'], d, () => true)).rejects.toMatchObject({
      code: 'skill_pack_busy',
    })
    finish()
    await first
    expect(d.provenance.installs.get(installId('scope', 'fresh'))).toMatchObject({
      commitSha: SHA,
      write: null,
    })
    await expect(holdPlainSkills('scope', ['fresh'], d, () => true)).rejects.toMatchObject({
      code: 'skill_pack_managed',
    })
  })

  test('a pack write whose server stopped is settled by what it wrote, once surely over', async () => {
    const d = deps()
    const since = new Date('2026-12-05T01:00:00Z')
    const until = new Date('2026-12-05T01:10:00Z')
    const op = (opId: string) => ({ opId, mutationId: `m-${opId}`, since, until })
    const at = (time: string) => () => new Date(time)
    const later = at('2026-12-05T03:00:00Z')

    await d.provenance.begin('scope', 'test-pack', op('lost'), { fresh: SHA, landed: SHA }, [])
    // "landed" reached its commit after the lease ended, and the store recorded its files.
    d.provenance.applied.add('m-lost:landed')
    d.stored.set('landed', {
      ...origin('landed'),
      scope: 'scope',
      packId: undefined,
      installedAt: new Date('2026-12-05T01:40:00Z'),
    })

    await expect(
      holdPlainSkills('scope', ['fresh'], d, () => true, at('2026-12-05T01:30:00Z')),
    ).rejects.toMatchObject({ code: 'skill_pack_busy' })
    await expect(
      holdPlainSkills('scope', ['fresh', 'landed'], d, () => true, later),
    ).rejects.toMatchObject({ code: 'skill_pack_managed' })
    expect(d.provenance.installs.has(installId('scope', 'fresh'))).toBe(false)
    expect(d.provenance.installs.get(installId('scope', 'landed'))).toMatchObject({
      commitSha: SHA,
      write: null,
    })
    const held = await holdPlainSkills('scope', ['fresh'], d, () => true, later)

    await held[Symbol.asyncDispose]()
  })

  test('files stored without their origin stay unresolved until the skill is deleted: the pack never repairs it', async () => {
    const d = deps()
    const since = new Date('2026-12-05T01:00:00Z')
    const op = (opId: string) => ({
      opId,
      mutationId: `m-${opId}`,
      since,
      until: new Date('2026-12-05T01:10:00Z'),
    })
    const later = () => new Date('2026-12-05T03:00:00Z')

    // tdd: an update stored its files, not its origin (still the pack's earlier install).
    d.provenance.installs.set(installId('scope', 'tdd'), {
      _id: installId('scope', 'tdd'),
      scope: 'scope',
      name: 'tdd',
      packId: 'test-pack',
      commitSha: SHA,
      installedAt: origin('tdd').installedAt,
      write: null,
      recordedAt: since,
    })
    await d.provenance.begin('scope', 'test-pack', op('u'), { tdd: 'c'.repeat(40) }, [
      { ...origin('tdd'), scope: 'scope' },
    ])
    d.provenance.applied.add('m-u:tdd:put')
    // fresh and deleted: an install stored its files and no origin.
    await d.provenance.begin('scope', 'test-pack', op('i'), { fresh: SHA, deleted: SHA }, [])
    d.provenance.applied.add('m-i:fresh')
    d.provenance.applied.add('m-i:deleted')

    for (const name of ['tdd', 'fresh'])
      await expect(holdPlainSkills('scope', [name], d, () => true, later)).rejects.toMatchObject({
        code: 'skill_pack_busy',
      })
    expect(d.provenance.installs.get(installId('scope', 'tdd'))?.write?.opId).toBe('u')
    expect(d.provenance.installs.get(installId('scope', 'fresh'))?.write?.opId).toBe('i')
    const held = await holdPlainSkills('scope', ['deleted'], d, () => true, later)

    expect(d.provenance.installs.has(installId('scope', 'deleted'))).toBe(false)
    await held[Symbol.asyncDispose]()
    const reviewId = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'update',
      commits: { tdd: 'c'.repeat(40) },
    })

    const asked: string[] = []

    d.update = async () => {
      asked.push('update')

      return []
    }
    d.install = async () => {
      asked.push('install')

      return []
    }
    await expect(
      updateSkillPack(
        'scope',
        'test-pack',
        { names: ['tdd'], overwriteEdited: [], commits: { tdd: 'c'.repeat(40) }, reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'skill_edited' })
    const installReview = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'install',
      commits: { tdd: SHA, fresh: SHA },
    })

    for (const name of ['tdd', 'fresh'])
      await expect(
        installSkillPack(
          'scope',
          'test-pack',
          { commitSha: SHA, names: [name], reviewId: installReview },
          context,
          d,
        ),
      ).rejects.toMatchObject({ status: 409, code: 'skill_edited' })
    expect(asked).toEqual([])
    expect(d.provenance.installs.get(installId('scope', 'tdd'))?.write?.opId).toBe('u')
    expect(d.provenance.installs.get(installId('scope', 'fresh'))?.write?.opId).toBe('i')
    expect(d.locks.held.size).toBe(0)
    // Deleting the skill ends it: by removing it from the pack, or on the Skills page.
    await removeSkillPack('scope', 'test-pack', { names: ['tdd'] }, context, d)
    expect(d.provenance.installs.has(installId('scope', 'tdd'))).toBe(false)
    d.files.set('fresh', { 'skills/fresh/SKILL.md': 'half' })
    const gone = await holdPlainSkills('scope', ['fresh'], d, () => true, later, { abandon: true })

    d.files.delete('fresh')
    await gone[Symbol.asyncDispose]()
    expect(d.provenance.installs.has(installId('scope', 'fresh'))).toBe(false)
  })

  test('a pack write without a request id writes under its own mutation id', async () => {
    const d = deps()
    const ids: (string | undefined)[] = []
    const base = d.install

    d.install = async (scope, input, mutation, download) => {
      ids.push(mutation.mutationId)

      return base(scope, input, mutation, download)
    }
    for (let i = 0; i < 2; i++)
      await installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId: await reviewed(d) },
        context,
        d,
      )
    expect(ids[0]).toMatch(/^mexerica-skill-pack:[0-9a-f-]{36}$/)
    expect(ids[1]).not.toBe(ids[0])
  })

  test('another pack write or removal waits for an unsettled one instead of replacing it', async () => {
    const d = deps()
    const now = new Date()

    await d.provenance.begin(
      'scope',
      'test-pack',
      { opId: 'running', mutationId: 'm-running', since: now, until: now },
      { tdd: SHA },
      [],
    )
    const reviewId = await reviewed(d)

    await expect(
      installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ code: 'skill_pack_busy' })
    await expect(
      removeSkillPack('scope', 'test-pack', { names: ['tdd'] }, context, d),
    ).rejects.toMatchObject({ code: 'skill_pack_busy' })
    expect(d.provenance.installs.get(installId('scope', 'tdd'))?.write?.opId).toBe('running')
  })

  test('a write longer than its lease renews it, and still marks what it stored', async () => {
    let finish = () => {}
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    let reach = () => {}
    const reached = new Promise<void>((resolve) => {
      reach = resolve
    })
    const d = deps()
    const base = d.install

    d.install = async (...args) => {
      reach()
      await gate

      return base(...args)
    }
    const reviewId = await reviewed(d)
    const { leaseMs, renewMs } = LOCK_TIMING

    // The test moves the clock and rings each renewal itself, so a slow machine changes nothing.
    const intervals = spyOn(globalThis, 'setInterval')
    const started = Date.now()

    try {
      const first = installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId },
        context,
        d,
      )

      await reached
      const renewal = intervals.mock.calls.find(([, every]) => every === renewMs)![0]

      for (let passed = renewMs; passed <= 2 * leaseMs; passed += renewMs) {
        setSystemTime(started + passed)
        renewal()
        // The renewal, all in memory here, ends before the clock moves again.
        for (let step = 0; step < 20; step++) await Promise.resolve()
      }
      expect(await d.locks.acquire('scope', ['tdd'], 'someone', leaseMs)).toBe(false)
      finish()
      await first
      const install = d.provenance.installs.get(installId('scope', 'tdd'))

      expect(install).toMatchObject({ commitSha: SHA, write: null })
      expect(install?.installedAt?.getTime()).toBeGreaterThan(started + leaseMs)
    } finally {
      setSystemTime()
      intervals.mockRestore()
    }
  })

  test('an expired preview no longer installs', async () => {
    const d = deps()
    const reviewId = await reviewed(d)

    d.reviews.all[0]!.expiresAt = new Date(0)
    await expect(
      installSkillPack(
        'scope',
        'test-pack',
        { commitSha: SHA, names: ['tdd'], reviewId },
        context,
        d,
      ),
    ).rejects.toMatchObject({ code: 'skill_pack_review_required' })
  })

  test('an update needs the update list this person reviewed, at its commits', async () => {
    const d = deps()
    const { reviewId } = await checkSkillPackUpdates('scope', 'test-pack', USER, d)
    const update = (commit: string) =>
      updateSkillPack(
        'scope',
        'test-pack',
        { names: ['tdd'], overwriteEdited: [], commits: { tdd: commit }, reviewId },
        context,
        d,
      )

    await expect(update('c'.repeat(40))).rejects.toMatchObject({
      code: 'skill_pack_review_required',
    })
    await update(SHA)
  })

  test('an update never replaces local edits, even when the client asks to', async () => {
    const d = deps()
    const asked: string[][] = []

    d.update = async (_scope, input) => {
      asked.push(input.overwriteEdited)

      return []
    }
    const { reviewId } = await checkSkillPackUpdates('scope', 'test-pack', USER, d)

    await updateSkillPack(
      'scope',
      'test-pack',
      { names: ['tdd'], overwriteEdited: ['tdd'], commits: { tdd: SHA }, reviewId },
      context,
      d,
    )
    expect(asked).toEqual([[]])
  })

  test('update and remove refuse skills the pack did not install', async () => {
    const d = deps()
    const reviewId = await d.reviews.issue({
      userId: USER,
      scope: 'scope',
      packId: 'test-pack',
      kind: 'update',
      commits: { other: SHA },
    })
    const input = { names: ['other'], overwriteEdited: [], commits: { other: SHA }, reviewId }

    await expect(updateSkillPack('scope', 'test-pack', input, context, d)).rejects.toMatchObject({
      code: 'skill_not_in_pack',
    })
    await expect(
      removeSkillPack('scope', 'test-pack', { names: ['other'] }, context, deps()),
    ).rejects.toMatchObject({ code: 'skill_not_in_pack' })
  })

  test('a skill added at a branch or tag of the same repository is not part of the pack', async () => {
    const d = deps()
    const [listed] = await listSkillPacks('scope', d)

    expect(listed?.installed.map((s) => s.name)).toEqual(['tdd'])
    expect(
      (await checkSkillPackUpdates('scope', 'test-pack', USER, d)).updates.map((u) => u.name),
    ).toEqual(['tdd'])
    await expect(
      removeSkillPack('scope', 'test-pack', { names: ['tagged'] }, context, d),
    ).rejects.toMatchObject({ code: 'skill_not_in_pack' })
  })

  test('remove without names uninstalls every skill of the pack', async () => {
    const removed: string[] = []
    const d = deps({ remove: async (_scope, name) => removed.push(name) })

    expect(await removeSkillPack('scope', 'test-pack', {}, context, d)).toEqual({
      removed: ['tdd'],
    })
    expect(removed).toEqual(['tdd'])
    expect(d.provenance.forgotten).toEqual(['tdd'])
  })
})

function server(enabled: boolean, role: string, overrides: Parameters<typeof deps>[0] = {}) {
  const app = new Hono()

  app.use('*', async (c, next) => {
    c.set('teamId' as never, TEAM)
    c.set('userId' as never, USER)
    c.set('teamRole' as never, role)
    c.set('requestId' as never, c.req.header('x-request-id'))
    if (c.req.header('x-as') !== 'cli') c.set('sessionId' as never, 's1')
    if (c.req.header('x-as') === 'run') c.set('agentRun' as never, true)
    await next()
  })
  app.route(
    '/packs',
    createSkillPackRoutes(() => enabled, deps(overrides)),
  )
  app.onError(errorHandler)

  return app
}

describe('skill pack routes', () => {
  test('capabilities announce packs only when the flag is on', async () => {
    expect(skillPackCapabilities(false)).toEqual({})
    expect(
      await (await server(false, 'ADMINISTRATOR').request('/packs/capabilities')).json(),
    ).toEqual({})
    expect(
      await (await server(true, 'ADMINISTRATOR').request('/packs/capabilities')).json(),
    ).toEqual({
      skillPacks: 1,
    })
  })

  test('with the flag off every other route answers 404', async () => {
    const app = server(false, 'ADMINISTRATOR')

    expect((await app.request('/packs')).status).toBe(404)
    expect((await app.request('/packs/test-pack/preview', { method: 'POST' })).status).toBe(404)
  })

  test('a viewer can list but not download into the team, and can into personal skills', async () => {
    const app = server(true, 'VIEWER')

    expect((await app.request('/packs')).status).toBe(200)
    expect((await app.request('/packs/test-pack/preview', { method: 'POST' })).status).toBe(403)
    expect(
      (await app.request('/packs/test-pack/preview?scope=personal', { method: 'POST' })).status,
    ).toBe(200)
  })

  test('the list tells who may remove: administrators, or anyone in personal skills', async () => {
    const canRemove = async (role: string, query = '') =>
      (
        (await (await server(true, role).request(`/packs${query}`)).json()) as {
          packs: { canRemove: boolean }[]
        }
      ).packs[0]?.canRemove

    expect(await canRemove('ADMINISTRATOR')).toBe(true)
    expect(await canRemove('EDITOR')).toBe(false)
    expect(await canRemove('EDITOR', '?scope=personal')).toBe(true)
  })

  test('removing team skills is for administrators', async () => {
    const post = (role: string) =>
      server(true, role).request('/packs/test-pack/remove', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })

    expect((await post('EDITOR')).status).toBe(403)
    expect((await post('ADMINISTRATOR')).status).toBe(200)
  })

  test('a reused request id with another body is another mutation', async () => {
    const keys: (string | undefined)[] = []
    const app = server(true, 'EDITOR', {
      reviews: memoryReviews([
        {
          _id: 'seen',
          userId: USER,
          scope: teamSkillsScope(TEAM),
          packId: 'test-pack',
          kind: 'install',
          commits: { tdd: SHA, other: SHA },
          expiresAt: new Date(Date.now() + 60_000),
        },
      ]),
      install: async (_scope, _input, context) => {
        keys.push(context.mutationId)

        return []
      },
    })
    const install = (names: string[]) =>
      app.request('/packs/test-pack/install', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-request-id': 'same' },
        body: JSON.stringify({ commitSha: SHA, names, reviewId: 'seen' }),
      })

    await install(['tdd'])
    await install(['tdd'])
    await install(['other'])
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).not.toBe(keys[2])
    expect(keys[0]).toContain('mexerica-skill-pack:install:')
  })

  test('only a person signed in to the app can preview, install, update or remove', async () => {
    for (const as of ['cli', 'run']) {
      const app = server(true, 'ADMINISTRATOR')
      const post = (path: string, body = '{}') =>
        app.request(`/packs/test-pack/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-as': as },
          body,
        })

      expect((await app.request('/packs', { headers: { 'x-as': as } })).status).toBe(200)
      for (const path of ['preview', 'install', 'updates', 'update', 'remove']) {
        const response = await post(path)

        expect(response.status).toBe(403)
        expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
          'session_required',
        )
      }
    }
  })

  test('install and update read the access again before saving what they downloaded', async () => {
    const saved: string[] = []
    const confirmed =
      (kind: string) => async (_s: string, _i: unknown, context: MutationContext) => {
        await context.confirmAccess?.()
        saved.push(kind)

        return []
      }
    const seen = (kind: 'install' | 'update'): PackReview => ({
      _id: kind,
      userId: USER,
      scope: teamSkillsScope(TEAM),
      packId: 'test-pack',
      kind,
      commits: { tdd: SHA },
      expiresAt: new Date(Date.now() + 60_000),
    })
    const membership = spyOn(identity, 'getTeamMembership')
    const send = async (path: 'install' | 'update') => {
      const app = server(true, 'EDITOR', {
        origins: async () => (path === 'update' ? [origin('tdd')] : []),
        reviews: memoryReviews([seen('install'), seen('update')]),
        install: confirmed('install'),
        update: confirmed('update'),
      })
      const body =
        path === 'install'
          ? { commitSha: SHA, names: ['tdd'], reviewId: path }
          : { commits: { tdd: SHA }, names: ['tdd'], reviewId: path }

      return app.request(`/packs/test-pack/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    }

    try {
      for (const now of [null, { role: 'VIEWER' }]) {
        membership.mockResolvedValue(now as never)
        expect((await send('install')).status).toBe(403)
        expect((await send('update')).status).toBe(403)
      }
      expect(saved).toEqual([])
      membership.mockResolvedValue({ role: 'EDITOR' } as never)
      expect((await send('install')).status).toBe(201)
      expect((await send('update')).status).toBe(200)
      expect(saved).toEqual(['install', 'update'])
    } finally {
      membership.mockRestore()
    }
  })

  test('an install needs a full commit id', async () => {
    const response = await server(true, 'EDITOR').request('/packs/test-pack/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ commitSha: 'main', names: ['tdd'] }),
    })

    expect(response.status).toBe(400)
  })
})
