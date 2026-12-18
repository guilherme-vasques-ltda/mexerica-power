import { describe, expect, test } from 'bun:test'

import { skillContentHash, skillFileHashes } from '@/lib/agent/skill-store/github/origin'

import { claimAutoUpdate } from './auto-guard'
import { autoApply, checkSkillLinks } from './watch'

import type { AutoGuardReads } from './auto-guard'
import type { SkillLink } from './store'
import type { LinkWatchDeps } from './watch'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'
import type { NuphosTeamRole } from '@/lib/identity/types'

const TEAM = '0123456789abcdef01234567'
const ALICE = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const BOB = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const OLD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)
const teamOrigin = { scope: `teams/${TEAM}`, name: 'pdf', commitSha: OLD }

/** A link in memory, claimed the way the database claims it. */
function memory(
  over: {
    link?: Partial<SkillLink> | null
    commit?: string | null
    roles?: Record<string, NuphosTeamRole>
  } = {},
) {
  const state = {
    link:
      over.link === null
        ? null
        : ({ mode: 'auto', autoBy: ALICE, skippedCommit: null, ...over.link } as SkillLink),
    released: 0,
  }
  const reads: AutoGuardReads = {
    claim: async (_id, sha, now) => {
      const link = state.link

      if (
        !link ||
        link.mode !== 'auto' ||
        typeof link.autoBy !== 'string' ||
        link.skippedCommit === sha ||
        (link.applyingUntil && link.applyingUntil > now)
      )
        return null
      link.applyingUntil = new Date(now.getTime() + 60_000)

      return { ...link }
    },
    release: async () => {
      state.released++
      if (state.link) state.link.applyingUntil = null
    },
    originCommit: async () => (over.commit === undefined ? OLD : over.commit),
    role: async (userId) => over.roles?.[userId] ?? null,
  }

  return { state, reads }
}

describe('claimAutoUpdate', () => {
  test('an editor who chose auto, and still is one, claims the update', async () => {
    const { reads, state } = memory({ roles: { [ALICE]: 'EDITOR' } })
    const claim = await claimAutoUpdate(teamOrigin, NEW, reads)

    expect(claim?.actor).toBe(ALICE)
    expect(state.link?.applyingUntil).toBeInstanceOf(Date)
    await claim?.[Symbol.asyncDispose]()
    expect(state.link?.applyingUntil).toBeNull()
  })

  test('waits when the person moved back to notify or off', async () => {
    for (const mode of ['notify', 'off'] as const) {
      const { reads } = memory({ link: { mode }, roles: { [ALICE]: 'ADMINISTRATOR' } })

      expect(await claimAutoUpdate(teamOrigin, NEW, reads)).toBeNull()
    }
  })

  test('waits when the link is gone, nobody chose auto, or this version was skipped', async () => {
    const roles = { [ALICE]: 'ADMINISTRATOR' as const }

    for (const link of [null, { autoBy: null }, { skippedCommit: NEW }]) {
      expect(await claimAutoUpdate(teamOrigin, NEW, memory({ link, roles }).reads)).toBeNull()
    }
  })

  test('waits, and lets go of the link, when the skill moved or the person lost the right', async () => {
    const cases: { commit?: string | null; roles: Record<string, NuphosTeamRole> }[] = [
      { commit: NEW, roles: { [ALICE]: 'EDITOR' as const } },
      { commit: null, roles: { [ALICE]: 'EDITOR' as const } },
      { roles: { [ALICE]: 'VIEWER' as const } },
      { roles: {} },
    ]

    for (const over of cases) {
      const { reads, state } = memory(over)

      expect(await claimAutoUpdate(teamOrigin, NEW, reads)).toBeNull()
      expect(state.released).toBe(1)
    }
  })

  test('personal skills update only for their owner, while still in the team', async () => {
    const own = { ...teamOrigin, scope: `teams/${TEAM}/users/${ALICE}` }

    expect(
      (await claimAutoUpdate(own, NEW, memory({ roles: { [ALICE]: 'VIEWER' } }).reads))?.actor,
    ).toBe(ALICE)
    expect(await claimAutoUpdate(own, NEW, memory({ roles: {} }).reads)).toBeNull()
    expect(
      await claimAutoUpdate(
        own,
        NEW,
        memory({ link: { autoBy: BOB }, roles: { [BOB]: 'ADMINISTRATOR' } }).reads,
      ),
    ).toBeNull()
  })
})

describe('a choice changed while the new version downloads', () => {
  const text = (s: string) => new TextEncoder().encode(s)
  const md = (body: string) => text(`---\nname: pdf\ndescription: PDFs\n---\n${body}`)
  const installed = new Map([['SKILL.md', md('v1')]])
  const origin: SkillOrigin = {
    _id: `teams/${TEAM}/skills/pdf`,
    scope: `teams/${TEAM}`,
    name: 'pdf',
    repo: 'acme/skills',
    ref: null,
    path: 'skills/pdf',
    commitSha: OLD,
    contentHash: skillContentHash(installed),
    fileHashes: skillFileHashes(installed),
    installedEtags: {},
    installedAt: new Date('2026-12-01'),
    installedByUserId: ALICE,
  }

  function run(change: (link: SkillLink) => void) {
    const { reads, state } = memory({ roles: { [ALICE]: 'EDITOR' } })
    const written: string[] = []
    const recorded: unknown[] = []
    const deps: LinkWatchDeps = {
      now: () => new Date(),
      origins: async () => [origin],
      links: async () => (state.link ? [{ ...state.link, _id: origin._id }] : []),
      lease: async () => ({ _id: 'x', etag: null, latestCommit: null, checkedAt: new Date(0) }),
      saveCheck: async () => {},
      latest: async () => ({ status: 'new', sha: NEW, etag: 'e' }),
      download: async () => {
        // The person acts while the archive is on its way.
        if (state.link) change(state.link)

        return {
          commitSha: NEW,
          files: new Map([['skills/pdf/SKILL.md', md('v2')]]),
          skipped: [],
        }
      },
      record: async (_o, found) => {
        recorded.push(found)
      },
      apply: autoApply(
        reads,
        async (_scope, input) => {
          written.push(...input.names)

          return []
        },
        (async () => ({ [Symbol.asyncDispose]: async () => {} })) as never,
      ),
    }

    return { deps, written, recorded }
  }

  test('auto still chosen: the downloaded version is written', async () => {
    const { deps, written } = run(() => {})

    await checkSkillLinks(deps)
    expect(written).toEqual(['pdf'])
  })

  test('turning auto off during the download writes nothing and keeps the notice', async () => {
    const { deps, written, recorded } = run((link) => {
      link.mode = 'off'
    })

    await checkSkillLinks(deps)
    expect(written).toEqual([])
    expect(recorded[0]).toMatchObject({ update: { latestCommit: NEW } })
  })

  test('skipping this version during the download writes nothing', async () => {
    const { deps, written } = run((link) => {
      link.skippedCommit = NEW
    })

    await checkSkillLinks(deps)
    expect(written).toEqual([])
  })

  test('switching back to notify during the download writes nothing', async () => {
    const { deps, written } = run((link) => {
      link.mode = 'notify'
    })

    await checkSkillLinks(deps)
    expect(written).toEqual([])
  })
})
