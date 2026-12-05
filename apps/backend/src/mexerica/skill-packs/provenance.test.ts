import { describe, expect, test } from 'bun:test'

import { readLimited } from './github'
import { installId, packInstallOf, refusePackSkills, withPackIds } from './provenance'

import type { PackInstall, PackOrigin } from './provenance'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

const SHA = 'a'.repeat(40)
const SCOPE = 'teams/64b5f1c2e4b0a1d2c3e4f5a6'
const INSTALLED = new Date('2026-12-05T00:00:00Z')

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
    installedAt: INSTALLED,
    installedByUserId: 'u1',
  }
}

function mark(name: string, commitSha: string | null = SHA): PackInstall {
  return {
    _id: installId(SCOPE, name),
    scope: SCOPE,
    name,
    packId: 'mattpocock-skills',
    commitSha,
    installedAt: commitSha ? INSTALLED : null,
    write: null,
    recordedAt: INSTALLED,
  }
}

describe('skill pack provenance', () => {
  test("a skill is the pack's only while it is the install the pack recorded", () => {
    const installs = new Map([
      [installId(SCOPE, 'tdd'), mark('tdd')],
      [installId(SCOPE, 'moved'), mark('moved')],
    ])
    const [tdd, moved, other] = withPackIds(
      [origin('tdd'), origin('moved', 'b'.repeat(40)), origin('other')],
      installs,
    )

    expect(tdd?.packId).toBe('mattpocock-skills')
    expect(moved?.packId).toBeUndefined()
    expect(other?.packId).toBeUndefined()
  })

  test("deleted on the Skills page and added again at the same commit, it is not the pack's", () => {
    const installs = new Map([[installId(SCOPE, 'tdd'), mark('tdd')]])
    const [again] = withPackIds([{ ...origin('tdd'), installedAt: new Date() }], installs)

    expect(again?.packId).toBeUndefined()
  })

  test('a write the server stopped before settling still counts, while its lock lasted', () => {
    const since = new Date('2026-12-05T01:00:00Z')
    const until = new Date('2026-12-05T01:15:00Z')
    const pending = { ...mark('tdd', null), write: { opId: 'op', commitSha: SHA, since, until } }
    const at = (time: string) => ({ ...origin('tdd'), installedAt: new Date(time) })

    expect(packInstallOf(pending, at('2026-12-05T01:05:00Z'))).toEqual({
      commitSha: SHA,
      installedAt: new Date('2026-12-05T01:05:00Z'),
    })
    expect(packInstallOf(pending, at('2026-12-05T02:00:00Z'))).toBeNull()
    expect(packInstallOf(pending, origin('tdd'))).toBeNull()
    expect(packInstallOf({ ...mark('tdd'), write: pending.write }, origin('tdd'))).toEqual({
      commitSha: SHA,
      installedAt: INSTALLED,
    })
  })

  test('the plain GitHub install and update refuse a pack skill, or one held by a write', async () => {
    const origins = async (): Promise<PackOrigin[]> => [
      { ...origin('tdd'), packId: 'mattpocock-skills' },
      origin('mine'),
    ]
    const held = new Set<string>()
    const locks = {
      acquire: async (_scope: string, names: string[]) => !names.some((name) => held.has(name)),
      release: async () => {},
    }
    const sources = { origins, locks, lockMs: 1000 }

    await expect(
      refusePackSkills(SCOPE, ['mine', 'tdd'], sources, () => true),
    ).rejects.toMatchObject({ status: 409, code: 'skill_pack_managed' })
    await refusePackSkills(SCOPE, ['mine', 'new'], sources, () => true)
    await refusePackSkills(SCOPE, ['tdd'], sources, () => false)
    held.add('mine')
    await expect(refusePackSkills(SCOPE, ['mine'], sources, () => true)).rejects.toMatchObject({
      code: 'skill_pack_managed',
    })
  })
})

describe('skill pack poll', () => {
  test('the head commit is read up to 256 bytes, and a longer body counts as nothing', async () => {
    expect(await readLimited(new Response(`${SHA}\n`), 256)).toBe(`${SHA}\n`)
    expect(await readLimited(new Response('a'.repeat(257)), 256)).toBe('')
    expect(await readLimited(new Response(null), 256)).toBe('')
  })
})
