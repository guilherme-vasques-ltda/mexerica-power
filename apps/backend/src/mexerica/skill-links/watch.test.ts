import { describe, expect, test } from 'bun:test'

import { skillContentHash, skillFileHashes } from '@/lib/agent/skill-store/github/origin'

import { changesSince, compare } from './compare'
import { linkId } from './store'
import { CHECK_INTERVAL_MS } from './hourly-watch'
import { checkSkillLinks } from './watch'

import type { SkillLink } from './store'
import type { LinkCheck, LinkWatchDeps } from './watch'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

const OLD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)
const text = (s: string) => new TextEncoder().encode(s)
const skillMd = (body: string) => text(`---\nname: pdf\ndescription: PDFs\n---\n${body}`)

const installed = new Map([
  ['SKILL.md', skillMd('v1')],
  ['ref.md', text('ref')],
])

function origin(over: Partial<SkillOrigin> = {}): SkillOrigin {
  return {
    _id: 'teams/0123456789abcdef01234567/skills/pdf',
    scope: 'teams/0123456789abcdef01234567',
    name: 'pdf',
    repo: 'acme/skills',
    ref: null,
    path: 'skills/pdf',
    commitSha: OLD,
    contentHash: skillContentHash(installed),
    fileHashes: skillFileHashes(installed),
    installedEtags: {},
    installedAt: new Date('2026-12-01'),
    installedByUserId: 'u1',
    ...over,
  }
}

function archive(files: Record<string, Uint8Array>, commitSha = NEW) {
  return {
    commitSha,
    files: new Map(Object.entries(files).map(([path, data]) => [`skills/pdf/${path}`, data])),
    skipped: [],
  }
}

function harness(opts: {
  origins: SkillOrigin[]
  links?: SkillLink[]
  files?: Record<string, Uint8Array>
  latest?: Awaited<ReturnType<LinkWatchDeps['latest']>>
  lease?: boolean
}) {
  const calls = {
    downloads: 0,
    recorded: [] as { name: string; found: unknown }[],
  }
  const deps: LinkWatchDeps = {
    now: () => new Date('2026-12-17T12:00:00Z'),
    origins: async () => opts.origins,
    links: async () => opts.links ?? [],
    lease: async () =>
      opts.lease === false
        ? null
        : { _id: 'x', etag: null, latestCommit: null, checkedAt: new Date(0) },
    saveCheck: async () => {},
    latest: async () => opts.latest ?? { status: 'new', sha: NEW, etag: 'e' },
    download: async () => {
      calls.downloads++

      return archive(opts.files ?? { 'SKILL.md': skillMd('v2'), 'ref.md': text('ref') })
    },
    record: async (o, found) => {
      calls.recorded.push({ name: o.name, found })
    },
  }

  return { deps, calls }
}

const link = (mode: SkillLink['mode']): SkillLink => ({
  _id: 'teams/0123456789abcdef01234567/skills/pdf',
  scope: 'teams/0123456789abcdef01234567',
  teamId: '0123456789abcdef01234567',
  name: 'pdf',
  mode,
})

describe('changesSince', () => {
  test('lists added, changed and removed files against the install', () => {
    const changes = changesSince(
      origin(),
      skillFileHashes(
        new Map([
          ['SKILL.md', skillMd('v2')],
          ['new.md', text('n')],
        ]),
      ),
    )

    expect(changes).toEqual({ added: ['new.md'], changed: ['SKILL.md'], removed: ['ref.md'] })
  })
})

describe('compare', () => {
  test('no update when the folder content is the same at a newer commit', () => {
    expect(
      compare(origin(), archive({ 'SKILL.md': skillMd('v1'), 'ref.md': text('ref') })),
    ).toEqual({
      update: null,
      missing: false,
    })
  })

  test('marks scripts among the new and changed files', () => {
    const found = compare(
      origin(),
      archive({ 'SKILL.md': skillMd('v2'), 'ref.md': text('ref'), 'run.sh': text('echo') }),
    )

    expect(found.update?.executables).toEqual(['run.sh'])
    expect(found.update?.latestCommit).toBe(NEW)
  })

  test('a folder gone from the source is reported as missing', () => {
    expect(compare(origin(), archive({})).missing).toBe(true)
  })
})

describe('checkSkillLinks', () => {
  test('notify (the default) records the update, scripts marked, for a person to review', async () => {
    const { deps, calls } = harness({
      origins: [origin()],
      files: { 'SKILL.md': skillMd('v2'), 'run.sh': text('#!/bin/sh') },
    })

    await checkSkillLinks(deps)
    expect(calls.recorded[0]?.found).toMatchObject({
      update: { latestCommit: NEW, executables: ['run.sh'] },
    })
  })

  test('a mode this server does not know reads as notify', async () => {
    const { deps, calls } = harness({
      origins: [origin()],
      links: [link('auto' as SkillLink['mode'])],
    })

    await checkSkillLinks(deps)
    expect(calls.recorded[0]?.found).toMatchObject({ update: { latestCommit: NEW } })
  })

  test('off is never checked', async () => {
    const { deps, calls } = harness({ origins: [origin()], links: [link('off')] })

    await checkSkillLinks(deps)
    expect(calls.downloads).toBe(0)
    expect(calls.recorded).toEqual([])
  })

  test('a skill already at the newest commit needs no download', async () => {
    const { deps, calls } = harness({ origins: [origin({ commitSha: NEW })] })

    await checkSkillLinks(deps)
    expect(calls.downloads).toBe(0)
    expect(calls.recorded[0]?.found).toEqual({ update: null, missing: false })
  })

  test('skills from one source share one download', async () => {
    const { deps, calls } = harness({
      origins: [
        origin(),
        origin({ scope: 'teams/0123456789abcdef01234567/users/0123456789abcdef01234568' }),
      ],
    })

    await checkSkillLinks(deps)
    expect(calls.downloads).toBe(1)
    expect(calls.recorded).toHaveLength(2)
  })

  test('a source checked recently by another server is left alone', async () => {
    const { deps, calls } = harness({ origins: [origin()], lease: false })

    await checkSkillLinks(deps)
    expect(calls.recorded).toEqual([])
  })

  test('GitHub unavailable leaves the last answer standing', async () => {
    const { deps, calls } = harness({ origins: [origin()], latest: { status: 'unavailable' } })

    await checkSkillLinks(deps)
    expect(calls.downloads).toBe(0)
    expect(calls.recorded).toEqual([])
  })
})

/** Keeps what the watch stores between rounds, as the database does. */
function keepingHarness(start: SkillOrigin[], files?: Record<string, Uint8Array>) {
  const rows = new Map<string, SkillLink>()
  const state = {
    origins: start,
    files: files ?? { 'SKILL.md': skillMd('v2'), 'ref.md': text('ref') },
    sha: NEW,
    now: new Date('2026-12-17T12:00:00Z'),
    check: { _id: 'x', etag: null, latestCommit: null, checkedAt: new Date(0) } as LinkCheck,
    offline: false,
    downloads: 0,
    records: 0,
    rows,
  }
  const deps: LinkWatchDeps = {
    now: () => state.now,
    origins: async () => state.origins,
    links: async (ids) =>
      ids.flatMap((id) => {
        const row = rows.get(id)

        return row ? [structuredClone(row)] : []
      }),
    lease: async () => ({ ...state.check }),
    saveCheck: async (_id, check) => {
      Object.assign(state.check, check)
    },
    latest: async (_repo, _ref, etag) =>
      etag === state.sha ? { status: 'same' } : { status: 'new', sha: state.sha, etag: state.sha },
    download: async (_repo, sha) => {
      state.downloads++
      if (state.offline) throw new Error('GitHub is down')

      return archive(state.files, sha)
    },
    record: async (o, found, now, checkedFor) => {
      state.records++
      const _id = linkId(o.scope, o.name)
      const teamId = '0123456789abcdef01234567'

      rows.set(_id, {
        ...(rows.get(_id) ?? { _id, scope: o.scope, teamId, name: o.name }),
        ...found,
        checkedAt: now,
        checkedFor,
      })
    },
  }
  const round = async () => {
    state.now = new Date(state.now.getTime() + CHECK_INTERVAL_MS)
    await checkSkillLinks(deps)
  }
  const row = (o = origin()) => rows.get(linkId(o.scope, o.name))

  return { state, round, row }
}

describe('a source that did not change since the last round', () => {
  test('an update waiting for review downloads once in four rounds, and stays shown', async () => {
    const { state, round, row } = keepingHarness([origin()])

    await round()
    const update = row()?.update

    expect(update).toMatchObject({ latestCommit: NEW, changes: { changed: ['SKILL.md'] } })
    for (let i = 0; i < 3; i++) await round()
    expect(state.downloads).toBe(1)
    expect(state.records).toBe(4)
    expect(row()).toMatchObject({ update, missing: false, checkedAt: state.now })
  })

  test('a skill whose folder is the same at the new commit downloads once in four rounds', async () => {
    const { state, round, row } = keepingHarness([origin()], Object.fromEntries(installed))

    for (let i = 0; i < 4; i++) await round()
    expect(state.downloads).toBe(1)
    expect(state.records).toBe(4)
    expect(row()).toMatchObject({ update: null, missing: false, checkedAt: state.now })
  })

  test('a folder gone from the source stays reported as missing', async () => {
    const { state, round, row } = keepingHarness([origin()], {})

    for (let i = 0; i < 4; i++) await round()
    expect(state.downloads).toBe(1)
    expect(row()).toMatchObject({ update: null, missing: true, checkedAt: state.now })
  })

  test('a new commit downloads again', async () => {
    const { state, round, row } = keepingHarness([origin()])

    await round()
    state.sha = 'c'.repeat(40)
    await round()
    await round()
    expect(state.downloads).toBe(2)
    expect(row()?.update?.latestCommit).toBe(state.sha)
  })

  test('other installed content, or another folder, downloads again', async () => {
    const { state, round, row } = keepingHarness([origin()])

    await round()
    const now = new Map(Object.entries(state.files))

    state.origins = [origin({ contentHash: skillContentHash(now) })]
    await round()
    expect(state.downloads).toBe(2)
    expect(row()?.update).toBeNull()

    state.origins = [origin({ contentHash: skillContentHash(now), path: 'skills/other' })]
    await round()
    expect(state.downloads).toBe(3)
    expect(row()?.missing).toBe(true)
  })

  test('a row deleted, stored by an older server or by older compare rules downloads again', async () => {
    const { state, round, row } = keepingHarness([origin()])

    await round()
    state.rows.clear()
    await round()
    expect(state.downloads).toBe(2)

    delete row()?.checkedFor
    await round()
    expect(state.downloads).toBe(3)

    Object.assign(row()?.checkedFor ?? {}, { rules: 0 })
    await round()
    expect(state.downloads).toBe(4)
  })

  test('a failed download is tried again on the next round', async () => {
    const { state, round, row } = keepingHarness([origin()])

    state.offline = true
    await round()
    expect(state.records).toBe(0)

    state.offline = false
    await round()
    await round()
    expect(state.downloads).toBe(2)
    expect(row()?.update?.latestCommit).toBe(NEW)
  })

  test('a skill linked after the last round gets its first comparison', async () => {
    const late = origin({ scope: 'teams/0123456789abcdef01234567/users/0123456789abcdef01234568' })
    const { state, round, row } = keepingHarness([origin()])

    await round()
    state.origins = [origin(), late]
    await round()
    expect(state.downloads).toBe(2)
    expect(row(late)?.update?.latestCommit).toBe(NEW)
    await round()
    expect(state.downloads).toBe(2)
  })

  test('an answer given without comparing files is not reused', async () => {
    const { state, round, row } = keepingHarness([origin()])

    await round()
    state.origins = [origin({ commitSha: NEW })]
    await round()
    expect(row()?.update).toBeNull()

    state.origins = [origin()]
    await round()
    expect(state.downloads).toBe(2)
    expect(row()?.update?.latestCommit).toBe(NEW)
  })
})
