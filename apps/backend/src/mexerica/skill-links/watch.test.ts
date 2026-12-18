import { describe, expect, test } from 'bun:test'

import { skillContentHash, skillFileHashes } from '@/lib/agent/skill-store/github/origin'

import { changesSince, compare } from './compare'
import { checkSkillLinks } from './watch'

import type { SkillLink } from './store'
import type { LinkWatchDeps } from './watch'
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
  applyFails?: boolean
}) {
  const calls = {
    downloads: 0,
    applied: [] as string[],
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
    apply: async (o) => {
      if (opts.applyFails) throw new Error('edited')
      calls.applied.push(o.name)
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
  test('notify (the default) records the update and never applies it', async () => {
    const { deps, calls } = harness({ origins: [origin()] })

    await checkSkillLinks(deps)
    expect(calls.applied).toEqual([])
    expect(calls.recorded[0]?.found).toMatchObject({ update: { latestCommit: NEW } })
  })

  test('auto applies an update with no scripts and clears it', async () => {
    const { deps, calls } = harness({ origins: [origin()], links: [link('auto')] })

    await checkSkillLinks(deps)
    expect(calls.applied).toEqual(['pdf'])
    expect(calls.recorded[0]?.found).toEqual({ update: null, missing: false })
  })

  test('auto waits for a person when the new version brings a script', async () => {
    const { deps, calls } = harness({
      origins: [origin()],
      links: [link('auto')],
      files: { 'SKILL.md': skillMd('v2'), 'run.sh': text('#!/bin/sh') },
    })

    await checkSkillLinks(deps)
    expect(calls.applied).toEqual([])
    expect(calls.recorded[0]?.found).toMatchObject({ update: { executables: ['run.sh'] } })
  })

  test('auto waits for a person when a script stays and only the instructions change', async () => {
    const withScript = new Map([...installed, ['run.sh', text('#!/bin/sh')]])
    const { deps, calls } = harness({
      origins: [
        origin({
          contentHash: skillContentHash(withScript),
          fileHashes: skillFileHashes(withScript),
        }),
      ],
      links: [link('auto')],
      files: { 'SKILL.md': skillMd('v2'), 'ref.md': text('ref'), 'run.sh': text('#!/bin/sh') },
    })

    await checkSkillLinks(deps)
    expect(calls.applied).toEqual([])
    expect(calls.recorded[0]?.found).toMatchObject({
      update: { executables: [], packageExecutables: ['run.sh'] },
    })
  })

  test('auto that may not apply (edited here) is recorded for a person instead', async () => {
    const { deps, calls } = harness({
      origins: [origin()],
      links: [link('auto')],
      applyFails: true,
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
