import { describe, expect, test } from 'bun:test'

import { autoUpdateActor } from './auto-guard'

import type { AutoGuardReads } from './auto-guard'
import type { SkillLink } from './store'
import type { NuphosTeamRole } from '@/lib/identity/types'

const TEAM = '0123456789abcdef01234567'
const ALICE = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const BOB = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const OLD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)
const teamOrigin = { scope: `teams/${TEAM}`, name: 'pdf', commitSha: OLD }

function reads(
  over: {
    link?: Partial<SkillLink> | null
    commit?: string | null
    roles?: Record<string, NuphosTeamRole>
  } = {},
): AutoGuardReads {
  const link =
    over.link === null
      ? null
      : ({ mode: 'auto', autoBy: ALICE, skippedCommit: null, ...over.link } as SkillLink)

  return {
    link: async () => link,
    originCommit: async () => (over.commit === undefined ? OLD : over.commit),
    role: async (userId) => over.roles?.[userId] ?? null,
  }
}

describe('autoUpdateActor', () => {
  test('an editor who chose auto, and still is one, authorizes the update', async () => {
    expect(await autoUpdateActor(teamOrigin, NEW, reads({ roles: { [ALICE]: 'EDITOR' } }))).toBe(
      ALICE,
    )
  })

  test('waits when the person moved back to notify or off during the check', async () => {
    for (const mode of ['notify', 'off'] as const) {
      expect(
        await autoUpdateActor(
          teamOrigin,
          NEW,
          reads({ link: { mode }, roles: { [ALICE]: 'ADMINISTRATOR' } }),
        ),
      ).toBeNull()
    }
  })

  test('waits when the link is gone or nobody is recorded as choosing auto', async () => {
    const roles = { [ALICE]: 'ADMINISTRATOR' as const }

    expect(await autoUpdateActor(teamOrigin, NEW, reads({ link: null, roles }))).toBeNull()
    expect(
      await autoUpdateActor(teamOrigin, NEW, reads({ link: { autoBy: null }, roles })),
    ).toBeNull()
  })

  test('waits when this version was skipped', async () => {
    expect(
      await autoUpdateActor(
        teamOrigin,
        NEW,
        reads({ link: { skippedCommit: NEW }, roles: { [ALICE]: 'EDITOR' } }),
      ),
    ).toBeNull()
  })

  test('waits when the skill moved since it was compared', async () => {
    expect(
      await autoUpdateActor(teamOrigin, NEW, reads({ commit: NEW, roles: { [ALICE]: 'EDITOR' } })),
    ).toBeNull()
    expect(
      await autoUpdateActor(teamOrigin, NEW, reads({ commit: null, roles: { [ALICE]: 'EDITOR' } })),
    ).toBeNull()
  })

  test('waits when the person lost the right to change team skills', async () => {
    expect(
      await autoUpdateActor(teamOrigin, NEW, reads({ roles: { [ALICE]: 'VIEWER' } })),
    ).toBeNull()
    expect(await autoUpdateActor(teamOrigin, NEW, reads({ roles: {} }))).toBeNull()
  })

  test('personal skills update only for their owner, while still in the team', async () => {
    const own = { ...teamOrigin, scope: `teams/${TEAM}/users/${ALICE}` }

    expect(await autoUpdateActor(own, NEW, reads({ roles: { [ALICE]: 'VIEWER' } }))).toBe(ALICE)
    expect(await autoUpdateActor(own, NEW, reads({ roles: {} }))).toBeNull()
    expect(
      await autoUpdateActor(
        own,
        NEW,
        reads({ link: { autoBy: BOB }, roles: { [BOB]: 'ADMINISTRATOR' } }),
      ),
    ).toBeNull()
  })
})
