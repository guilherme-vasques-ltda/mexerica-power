import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { AppError, errorHandler } from '@/lib/errors'

import {
  checkSkillPackUpdates,
  installSkillPack,
  listSkillPacks,
  previewSkillPack,
  removeSkillPack,
  updateSkillPack,
} from './packs'
import { createSkillPackRoutes, skillPackCapabilities } from './routes'
import { SKILL_PACK_SOURCES } from './sources'

import type { SkillPackDeps } from './packs'
import type { SkillPackSource } from './sources'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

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

function origin(name: string, repo = 'acme/skills'): SkillOrigin {
  return {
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

function deps(overrides: Partial<SkillPackDeps> = {}): SkillPackDeps & { downloads: string[] } {
  const downloads: string[] = []

  return {
    downloads,
    sources: [pack],
    download: async (source) => {
      downloads.push(`${source.owner}/${source.repo}`)

      return archive()
    },
    origins: async () => [
      origin('tdd'),
      origin('other', 'someone/else'),
      { ...origin('tagged'), ref: 'v1' },
    ],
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
          },
        ],
        truncated: false,
      }
    },
    install: async (_scope, input, _context, download) => {
      await given(download)(parseGithubSource(input.source), input.commitSha)

      return []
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
  }
}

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
    const preview = await previewSkillPack('scope', 'test-pack', deps())

    expect(preview.commitSha).toBe(SHA)
    expect(preview.license).toMatchObject({ spdx: 'MIT', file: 'LICENSE', matches: true })
    expect(preview.skills[0]?.executables).toEqual(['helper', 'scripts/run.sh'])
  })

  test('a license that changed upstream is reported', async () => {
    const changed = deps({
      download: async () => archive({ LICENSE: 'All rights reserved' }),
    })

    expect((await previewSkillPack('scope', 'test-pack', changed)).license.matches).toBe(false)
  })

  test('an unknown pack is refused', async () => {
    await expect(previewSkillPack('scope', 'nope', deps())).rejects.toMatchObject({
      code: 'skill_pack_not_found',
    })
  })

  test('a pack larger than its limit is refused before anything is installed', async () => {
    const big = deps({ download: async () => archive({ 'big.bin': 'x'.repeat(20_000) }) })

    await expect(
      installSkillPack('scope', 'test-pack', { commitSha: SHA, names: ['tdd'] }, context, big),
    ).rejects.toMatchObject({ code: 'skill_pack_too_large' })
  })

  test('only the pack repository is downloaded', async () => {
    const d = deps()

    await installSkillPack('scope', 'test-pack', { commitSha: SHA, names: ['tdd'] }, context, d)
    const updates = await checkSkillPackUpdates('scope', 'test-pack', d)

    expect(d.downloads).toEqual(['acme/skills', 'acme/skills'])
    expect(updates.map((u) => u.name)).toEqual(['tdd'])
    expect(updates[0]?.executables).toEqual(['helper', 'scripts/run.sh'])
  })

  test('only a commit this server read at the official head can be installed', async () => {
    const d = deps({ offered: offeredStub([]) })

    await expect(
      installSkillPack('scope', 'test-pack', { commitSha: SHA, names: ['tdd'] }, context, d),
    ).rejects.toMatchObject({ code: 'skill_pack_unknown_commit' })
    expect(d.downloads).toEqual([])
    await previewSkillPack('scope', 'test-pack', d)
    await installSkillPack('scope', 'test-pack', { commitSha: SHA, names: ['tdd'] }, context, d)
    expect(d.downloads).toEqual(['acme/skills', 'acme/skills'])
  })

  test('update and remove refuse skills the pack did not install', async () => {
    const input = { names: ['other'], overwriteEdited: [], commits: { other: SHA } }

    await expect(
      updateSkillPack('scope', 'test-pack', input, context, deps()),
    ).rejects.toMatchObject({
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
    expect((await checkSkillPackUpdates('scope', 'test-pack', d)).map((u) => u.name)).toEqual([
      'tdd',
    ])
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
  })
})

function server(enabled: boolean, role: string, overrides: Partial<SkillPackDeps> = {}) {
  const app = new Hono()

  app.use('*', async (c, next) => {
    c.set('teamId' as never, TEAM)
    c.set('userId' as never, USER)
    c.set('teamRole' as never, role)
    c.set('requestId' as never, c.req.header('x-request-id'))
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
      install: async (_scope, _input, context) => {
        keys.push(context.mutationId)

        return []
      },
    })
    const install = (names: string[]) =>
      app.request('/packs/test-pack/install', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-request-id': 'same' },
        body: JSON.stringify({ commitSha: SHA, names }),
      })

    await install(['tdd'])
    await install(['tdd'])
    await install(['other'])
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).not.toBe(keys[2])
    expect(keys[0]).toContain('mexerica-skill-pack:install:')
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
