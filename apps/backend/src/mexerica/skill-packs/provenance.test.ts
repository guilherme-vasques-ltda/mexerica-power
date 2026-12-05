import { describe, expect, test } from 'bun:test'

import { readLimited } from './github'
import { installId, refusePackSkills, withPackIds } from './provenance'

import type { PackOrigin } from './provenance'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

const SHA = 'a'.repeat(40)
const SCOPE = 'teams/64b5f1c2e4b0a1d2c3e4f5a6'

function origin(name: string, commitSha = SHA): SkillOrigin {
  return {
    _id: name,
    scope: SCOPE,
    name,
    repo: 'mattpocock/skills',
    ref: null,
    path: `skills/${name}`,
    commitSha,
    contentHash: 'x',
    installedEtags: {},
    installedAt: new Date('2026-12-05T00:00:00Z'),
    installedByUserId: 'u1',
  }
}

describe('skill pack provenance', () => {
  test("a skill is the pack's only while it sits on the commit the pack recorded", () => {
    const installs = new Map([
      [installId(SCOPE, 'tdd'), { packId: 'mattpocock-skills', commitSha: SHA }],
      [installId(SCOPE, 'moved'), { packId: 'mattpocock-skills', commitSha: SHA }],
    ])
    const [tdd, moved, other] = withPackIds(
      [origin('tdd'), origin('moved', 'b'.repeat(40)), origin('other')],
      installs,
    )

    expect(tdd?.packId).toBe('mattpocock-skills')
    expect(moved?.packId).toBeUndefined()
    expect(other?.packId).toBeUndefined()
  })

  test('the plain GitHub install and update refuse a pack skill while packs are on', async () => {
    const origins = async (): Promise<PackOrigin[]> => [
      { ...origin('tdd'), packId: 'mattpocock-skills' },
      origin('mine'),
    ]

    await expect(
      refusePackSkills(SCOPE, ['mine', 'tdd'], origins, () => true),
    ).rejects.toMatchObject({ status: 409, code: 'skill_pack_managed' })
    await refusePackSkills(SCOPE, ['mine', 'new'], origins, () => true)
    await refusePackSkills(SCOPE, ['tdd'], origins, () => false)
  })
})

describe('skill pack poll', () => {
  test('the head commit is read up to 256 bytes, and a longer body counts as nothing', async () => {
    expect(await readLimited(new Response(`${SHA}\n`), 256)).toBe(`${SHA}\n`)
    expect(await readLimited(new Response('a'.repeat(257)), 256)).toBe('')
    expect(await readLimited(new Response(null), 256)).toBe('')
  })
})
