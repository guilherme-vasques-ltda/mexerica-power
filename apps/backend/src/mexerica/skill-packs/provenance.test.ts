import { describe, expect, test } from 'bun:test'

import { readLimited } from './github'
import { installId, packInstallOf, withoutLocalEdits, withPackIds, writtenKeys } from './provenance'

import type { PackInstall } from './provenance'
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

  test('a pending write counts by what the store recorded it wrote, not by time', () => {
    const since = new Date('2026-12-05T01:00:00Z')
    const write = {
      opId: 'op',
      mutationId: 'm',
      commitSha: SHA,
      since,
      until: new Date('2026-12-05T01:02:00Z'),
    }
    const pending = { ...mark('tdd', null), write }
    const late = { ...origin('tdd'), installedAt: new Date('2026-12-05T01:30:00Z') }

    expect(packInstallOf(pending, late, true)).toEqual({
      commitSha: SHA,
      installedAt: late.installedAt,
    })
    expect(packInstallOf(pending, late, false)).toBeNull()
    expect(packInstallOf(pending, origin('tdd'), true)).toBeNull()
    expect(packInstallOf({ ...mark('tdd'), write }, origin('tdd'))).toEqual({
      commitSha: SHA,
      installedAt: INSTALLED,
    })
    expect(writtenKeys('m', 'tdd')).toEqual(['m:tdd', 'm:tdd:put'])
  })
})

describe('skill pack poll', () => {
  test('the head commit is read up to 256 bytes, and a longer body counts as nothing', async () => {
    expect(await readLimited(new Response(`${SHA}\n`), 256)).toBe(`${SHA}\n`)
    expect(await readLimited(new Response('a'.repeat(257)), 256)).toBe('')
    expect(await readLimited(new Response(null), 256)).toBe('')
  })
})

describe('local edits', () => {
  test("a pack skill whose files changed since its install is no longer the pack's", async () => {
    const installedEtags = { 'skills/tdd/SKILL.md': 'e1' }
    const tdd = { ...origin('tdd'), installedEtags, packId: 'p' }
    const plain = { ...origin('plain'), installedEtags }

    expect(await withoutLocalEdits([tdd, plain], () => Promise.resolve(installedEtags))).toEqual([
      tdd,
      plain,
    ])
    const edits: Record<string, string>[] = [
      { 'skills/tdd/SKILL.md': 'e2' },
      { ...installedEtags, 'skills/tdd/new.sh': 'e3' },
      {},
    ]

    for (const edited of edits) {
      const [local] = await withoutLocalEdits([tdd], () => Promise.resolve(edited))

      expect(local).not.toHaveProperty('packId')
      expect(local).toMatchObject({ name: 'tdd', commitSha: SHA })
    }
    const pending = { ...tdd, pending: true as const }

    expect(await withoutLocalEdits([pending], () => Promise.resolve({}))).toEqual([pending])
  })
})
