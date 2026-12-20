import { createHash } from 'node:crypto'
import { mkdtempSync, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

import { useSkillStoreSync } from '@/lib/test/doubles/skill-store-sync'

const cacheRoot = mkdtempSync(path.join(tmpdir(), 'brand-skills-'))

useSkillStoreSync({
  getSkillsCacheRoot: () => cacheRoot,
  isSkillsStoreConfigured: () => false,
})

const { nativeSkillBundle } = await import('@/lib/claude-code-preview/native-skills')
const { getScopeCacheDir } = await import('@/lib/agent/skill-store/sync')

const TEAM = '64f1a2b3c4d5e6f7a8b9c0d2'
const ORIGIN = /\bNuphos\b(?![_-])|Grok Bot alternative/u
const TEAM_SKILL = 'Compare our runbook with Nuphos.'

async function cacheSkill(scope: string, name: string, body: string) {
  const dir = getScopeCacheDir(scope)

  await fs.mkdir(path.join(dir, 'skills', name), { recursive: true })
  await fs.writeFile(path.join(dir, 'skills', name, 'SKILL.md'), body, 'utf8')
  await fs.writeFile(
    path.join(dir, '.manifest.json'),
    JSON.stringify({
      scope,
      syncedAt: '2026-12-01T00:00:00.000Z',
      objects: {
        [`skills/${name}/SKILL.md`]: {
          etag: 'fixture',
          size: Buffer.byteLength(body),
          sha256: createHash('sha256').update(body).digest('hex'),
        },
      },
    }),
  )
}

async function files() {
  const bundle = await (await nativeSkillBundle(TEAM)).read()

  return new Map(
    bundle.files.map((file) => [file.path, Buffer.from(file.contentBase64, 'base64').toString()]),
  )
}

function builtinMarkdown(all: Map<string, string>) {
  return [...all].filter(([file]) => file.endsWith('.md') && !file.startsWith('team-runbook/'))
}

afterEach(async () => {
  await fs.rm(cacheRoot, { recursive: true, force: true })
})

describe('the skills a runtime installs', () => {
  test('built-in skills name the product from the brand', async () => {
    const all = await files()
    const markdown = builtinMarkdown(all)

    expect(markdown.length).toBeGreaterThan(50)
    for (const [file, text] of markdown)
      expect({ file, text }).toEqual({ file, text: expect.not.stringMatching(ORIGIN) })
    expect(all.get('grok-bot-export/SKILL.md')).toContain('Prepare a portable Mexerica Bot bundle')
    expect(all.get('k8s-monitoring/SKILL.md')).not.toContain('Zeabur')
    expect(all.get('nuphos-api/scripts/openapi.sh')).toMatch(/nuphos/iu)
  })

  test('from the skills store, built-ins are branded and a team skill keeps its words', async () => {
    await cacheSkill(
      `teams/${TEAM}`,
      'team-runbook',
      `---\nname: team-runbook\n---\n${TEAM_SKILL}\n`,
    )
    await cacheSkill('global', 'global-notes', '---\nname: global-notes\n---\nGlobal notes.\n')
    const all = await files()

    expect(all.get('team-runbook/SKILL.md')).toContain(TEAM_SKILL)
    expect(all.get('global-notes/SKILL.md')).toContain('Global notes.')
    for (const [file, text] of builtinMarkdown(all))
      expect({ file, text }).toEqual({ file, text: expect.not.stringMatching(ORIGIN) })
  })
})
