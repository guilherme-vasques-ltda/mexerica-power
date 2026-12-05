import { describe, expect, test } from 'bun:test'

import { skillContentHash } from '@/lib/agent/skill-store/github/origin'

import { markNoticesSeen, stillBehind, unseenNotices } from './notices'
import { createSkillPackPush, skillPackAlert } from './push'
import { SKILL_PACK_SOURCES } from './sources'
import { checkPack, scopeUpdateId } from './watch'

import type { PackOrigin } from './provenance'
import type { PackCheck, ScopeUpdate, WatchDeps } from './watch'

const TEAM = '64b5f1c2e4b0a1d2c3e4f501'
const ALICE = '64b5f1c2e4b0a1d2c3e4f502'
const BOB = '64b5f1c2e4b0a1d2c3e4f503'
const OLD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)
const pack = SKILL_PACK_SOURCES[0]!
const text = (value: string) => new TextEncoder().encode(value)
const skillFiles = (body: string) =>
  new Map([['SKILL.md', text(`---\nname: tdd\ndescription: d\n---\n${body}`)]])

function origin(name: string, body: string, extra: Partial<PackOrigin> = {}): PackOrigin {
  return {
    _id: name,
    packId: 'mattpocock-skills',
    scope: `teams/${TEAM}`,
    name,
    repo: 'mattpocock/skills',
    ref: null,
    path: `skills/engineering/${name}`,
    commitSha: OLD,
    contentHash: skillContentHash(skillFiles(body)),
    installedEtags: {},
    installedAt: new Date('2026-12-01T00:00:00Z'),
    installedByUserId: ALICE,
    ...extra,
  }
}

function harness(origins: PackOrigin[], upstream: string) {
  const store = new Map<string, ScopeUpdate>()
  const pushes: string[] = []
  let downloads = 0
  let leased = true
  let check: Omit<PackCheck, '_id'> = { etag: null, latestCommit: OLD, checkedAt: new Date(0) }
  const members = new Set([ALICE, BOB])
  let latest: Awaited<ReturnType<WatchDeps['latest']>> = { status: 'new', sha: NEW, etag: '"e1"' }
  const deps: WatchDeps = {
    sources: [pack],
    now: () => new Date('2026-12-05T12:00:00Z'),
    lease: async (packId) => (leased ? { _id: packId, ...check } : null),
    save: async (_packId, next) => {
      check = { ...check, ...next }
    },
    latest: async () => latest,
    download: async () => {
      downloads++
      const files = new Map<string, Uint8Array>()

      for (const [path, data] of skillFiles(upstream))
        files.set(`skills/engineering/tdd/${path}`, data)

      return { commitSha: NEW, files, skipped: [] }
    },
    origins: async () => origins,
    existing: async () => [...store.values()],
    write: async (update) => {
      store.set(update._id, update)
    },
    drop: async (ids) => {
      for (const id of ids) store.delete(id)
    },
    push: async (userId) => {
      pushes.push(userId)
    },
    member: async (userId) => members.has(userId),
  }

  return {
    deps,
    store,
    pushes,
    downloads: () => downloads,
    members,
    stopLease: () => {
      leased = false
    },
    setLatest: (next: typeof latest) => {
      latest = next
    },
  }
}

describe('skill pack watch', () => {
  test('a changed skill is recorded and its installer told once per commit', async () => {
    const h = harness([origin('tdd', 'old')], 'new')

    expect(await checkPack(pack, h.deps)).toBe(1)
    const update = h.store.get(scopeUpdateId(`teams/${TEAM}`, pack.id))

    expect(update?.names).toEqual(['tdd'])
    expect(update?.latestCommit).toBe(NEW)
    expect(h.pushes).toEqual([ALICE])
    h.setLatest({ status: 'same' })
    await checkPack(pack, h.deps)
    expect(h.pushes).toEqual([ALICE])
  })

  test('a new commit that leaves the skill unchanged is not an update', async () => {
    const h = harness([origin('tdd', 'same')], 'same')

    expect(await checkPack(pack, h.deps)).toBe(0)
    expect(h.store.size).toBe(0)
    expect(h.pushes).toEqual([])
  })

  test('nothing is downloaded when every skill is already at the latest commit', async () => {
    const h = harness([origin('tdd', 'x', { commitSha: NEW })], 'y')

    await checkPack(pack, h.deps)
    expect(h.downloads()).toBe(0)
  })

  test('the archive is downloaded once per commit, not on every round', async () => {
    const h = harness([origin('tdd', 'old')], 'new')

    await checkPack(pack, h.deps)
    h.setLatest({ status: 'same' })
    await checkPack(pack, h.deps)
    await checkPack(pack, h.deps)
    expect(h.downloads()).toBe(1)
  })

  test('a pack over its size limit keeps the last update and tells no one again', async () => {
    const h = harness([origin('tdd', 'old')], 'new')

    expect(await checkPack(pack, h.deps)).toBe(1)
    const before = structuredClone([...h.store.values()])

    h.setLatest({ status: 'new', sha: 'c'.repeat(40), etag: '"e2"' })
    expect(await checkPack({ ...pack, maxBytes: 1 }, h.deps)).toBeNull()
    expect([...h.store.values()]).toEqual(before)
    expect(h.pushes).toEqual([ALICE])
  })

  test('someone who left the team is not told', async () => {
    const h = harness([origin('tdd', 'old')], 'new')

    h.members.delete(ALICE)
    expect(await checkPack(pack, h.deps)).toBe(1)
    expect(h.pushes).toEqual([])
    expect(h.store.get(scopeUpdateId(`teams/${TEAM}`, pack.id))?.userIds).toEqual([])
  })

  test('another server holding the lease, or GitHub unavailable, skips the round', async () => {
    const h = harness([origin('tdd', 'old')], 'new')

    h.setLatest({ status: 'unavailable' })
    expect(await checkPack(pack, h.deps)).toBeNull()
    h.stopLease()
    expect(await checkPack(pack, h.deps)).toBeNull()
    expect(h.downloads()).toBe(0)
  })

  test('a personal skill tells its owner, and an applied update clears the record', async () => {
    const scope = `teams/${TEAM}/users/${BOB}`
    const origins = [origin('tdd', 'old', { scope, installedByUserId: ALICE })]
    const h = harness(origins, 'new')

    await checkPack(pack, h.deps)
    expect(h.pushes).toEqual([BOB])
    origins[0] = {
      ...origins[0]!,
      commitSha: NEW,
      contentHash: skillContentHash(skillFiles('new')),
    }
    await checkPack(pack, h.deps)
    expect(h.store.size).toBe(0)
  })
})

describe('skill pack notices', () => {
  const update: ScopeUpdate = {
    _id: 'u1',
    scope: `teams/${TEAM}`,
    teamId: TEAM,
    packId: pack.id,
    latestCommit: NEW,
    names: ['tdd', 'pr'],
    userIds: [ALICE],
    seenBy: [],
    pushedFor: NEW,
    checkedAt: new Date(),
  }

  test('only skills still behind the latest commit count', () => {
    expect(
      stillBehind(update, [origin('tdd', 'x'), origin('pr', 'x', { commitSha: NEW })]),
    ).toEqual(['tdd'])
  })

  test('a person no longer in the team gets no notice', async () => {
    const deps = (member: boolean) => ({
      pending: async () => [update],
      member: async () => member,
      origins: async () => [origin('tdd', 'x')],
      markSeen: async () => {},
    })

    expect(await unseenNotices(ALICE, deps(true))).toMatchObject([
      { id: 'u1', teamId: TEAM, title: pack.title, count: 1, personal: false },
    ])
    expect(await unseenNotices(ALICE, deps(false))).toEqual([])
  })

  test('a skill of the same name from another repository is not behind', async () => {
    const deps = {
      pending: async () => [update],
      member: async () => true,
      origins: async () => [origin('tdd', 'x', { repo: 'someone/else' })],
      markSeen: async () => {},
    }

    expect(await unseenNotices(ALICE, deps)).toEqual([])
  })

  test('only a notice the person can read now, at its commit, is marked seen', async () => {
    const marked: unknown[] = []
    const deps = (member: boolean) => ({
      pending: async () => [update],
      member: async () => member,
      origins: async () => [origin('tdd', 'x')],
      markSeen: async (_userId: string, seen: unknown[]) => {
        marked.push(...seen)
      },
    })

    await markNoticesSeen(ALICE, [{ id: 'u1', latestCommit: NEW }], deps(false))
    await markNoticesSeen(ALICE, [{ id: 'u1', latestCommit: OLD }], deps(true))
    expect(marked).toEqual([])
    await markNoticesSeen(ALICE, [{ id: 'u1', latestCommit: NEW }], deps(true))
    expect(marked).toEqual([{ id: 'u1', latestCommit: NEW }])
  })

  test('the phone alert goes to iOS over APNs and to Android over FCM, each only when set up', async () => {
    const sent: string[] = []
    const devices = {
      listForUser: async () => [
        { platform: 'ios', token: 't1', environment: 'production' },
        { platform: 'android', token: 't2', projectId: 'p1' },
        { platform: 'android', token: 't3', projectId: 'other' },
      ],
      removeToken: async () => {},
    }
    const messages: unknown[] = []
    const make = (apns: boolean, project: string | null) =>
      createSkillPackPush({
        credentials: () => (apns ? ({} as never) : null),
        send: async (_c, request) => {
          sent.push(request.deviceToken)

          return { status: 200 }
        },
        devices: devices as never,
        now: () => 0,
        fcmProject: () => project,
        sendFcm: async (_project, message) => {
          messages.push(message)
          sent.push((message as { message: { token: string } }).message.token)

          return { status: 200, deadToken: false }
        },
      })

    await make(false, null)(ALICE, { teamId: TEAM, title: 'Pack', count: 2 })
    expect(sent).toEqual([])
    await make(true, null)(ALICE, { teamId: TEAM, title: 'Pack', count: 2 })
    expect(sent).toEqual(['t1'])
    sent.length = 0
    await make(false, 'p1')(ALICE, { teamId: TEAM, title: 'Pack', count: 2 })
    expect(sent).toEqual(['t2'])
    expect(messages[0]).toMatchObject({
      message: {
        data: {
          kind: 'mexerica-skill-pack',
          teamId: TEAM,
          accountId: ALICE,
          pack: 'Pack',
          count: '2',
        },
      },
    })
    expect(skillPackAlert({ teamId: TEAM, title: 'Pack', count: 1 }).body).toContain('1 skill can')
  })
})
