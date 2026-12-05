import { describe, expect, test } from 'bun:test'

import { readLimited } from './github'
import { installId, refusePackSkills, settlement, withPackIds } from './provenance'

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
    pendingUntil: null,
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

  test('after a write, only skills stored at their target are marked; the rest keep or lose the mark', () => {
    const landed = [{ name: 'written', commitSha: SHA, installedAt: INSTALLED }]
    const existing = [mark('written', null), mark('kept', 'b'.repeat(40)), mark('new', null)]

    expect(settlement(['written', 'kept', 'new'], landed, existing)).toEqual({
      mark: landed,
      release: ['kept'],
      drop: ['new'],
    })
  })

  test('the plain GitHub install and update refuse a pack skill, or one being written', async () => {
    const origins = async (): Promise<PackOrigin[]> => [
      { ...origin('tdd'), packId: 'mattpocock-skills' },
      origin('mine'),
    ]
    const sources = { origins, reserved: async () => [] }

    await expect(
      refusePackSkills(SCOPE, ['mine', 'tdd'], sources, () => true),
    ).rejects.toMatchObject({ status: 409, code: 'skill_pack_managed' })
    await refusePackSkills(SCOPE, ['mine', 'new'], sources, () => true)
    await refusePackSkills(SCOPE, ['tdd'], sources, () => false)
    await expect(
      refusePackSkills(SCOPE, ['mine'], { origins, reserved: async () => ['mine'] }, () => true),
    ).rejects.toMatchObject({ code: 'skill_pack_managed' })
  })
})

describe('skill pack poll', () => {
  test('the head commit is read up to 256 bytes, and a longer body counts as nothing', async () => {
    expect(await readLimited(new Response(`${SHA}\n`), 256)).toBe(`${SHA}\n`)
    expect(await readLimited(new Response('a'.repeat(257)), 256)).toBe('')
    expect(await readLimited(new Response(null), 256)).toBe('')
  })
})
