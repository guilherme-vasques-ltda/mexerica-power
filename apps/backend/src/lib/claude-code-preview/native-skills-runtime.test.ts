import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import * as skillsS3 from '@/lib/agent/skill-store/skills-s3'
import { useDb } from '@/lib/test/doubles/db'

import { nativeSkillBundle } from './native-skills'

type ClaudeOptions = { env: Record<string, string>; plugins?: { path: string }[] }

// Both runtimes rebuild a bundle's revision from the files on disk before they offer the
// team's skills. They ship apart from the backend, so they are imported by path.
const { nuphosSyncRuntimeSkills } = (await import(
  join(import.meta.dir, '../../../../runtime/image/runtime-defaults.mjs')
)) as {
  nuphosSyncRuntimeSkills: (
    params: { _meta: { claudeCode: { options: ClaudeOptions } } },
    run: { script: string; sessionHome: string; env: Record<string, string> },
  ) => Promise<unknown>
}
const { nuphosSkillsTreeIntact } = (await import(
  join(import.meta.dir, '../../../../desktop/local-runtime/skills-plugin.mjs')
)) as { nuphosSkillsTreeIntact: (claudeDir: string) => Promise<boolean> }

useDb({
  db: () => ({
    collection: () => ({
      find: () => ({ toArray: async () => [] }),
      aggregate: () => ({ toArray: async () => [] }),
    }),
  }),
})

// Names whose order differs by code unit, code point and locale.
const TEAM_SKILL = new Map([
  ['SKILL.md', '# Contract\n'],
  ['a-b.md', 'dash\n'],
  ['a/b.md', 'nested\n'],
  ['Z.md', 'upper case\n'],
  ['ação.md', 'accent\n'],
  ['\u{1f34a}.md', 'surrogate pair\n'],
  ['\uff5e.md', 'above the surrogates\n'],
  ['empty.md', ''],
  ['scripts/run.sh', '#!/bin/sh\n'],
])

let root = ''
let spies: { mockRestore: () => void }[] = []

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'skills-contract-'))
  const store = {
    listUnderPrefix: (prefix: string) =>
      Promise.resolve(
        prefix.startsWith('teams/')
          ? [...TEAM_SKILL].map(([file, body]) => ({
              key: `${prefix}contract/${file}`,
              etag: file,
              size: Buffer.byteLength(body),
              lastModified: new Date(0),
            }))
          : [],
      ),
    getObjectBody: (key: string) =>
      Promise.resolve(Buffer.from(TEAM_SKILL.get(key.split('/skills/contract/')[1] ?? '') ?? '')),
  } as unknown as skillsS3.SkillsS3Client

  spies = [
    spyOn(skillsS3, 'isSkillsS3Configured').mockReturnValue(true),
    spyOn(skillsS3, 'getSkillsStore').mockReturnValue(store),
  ]
})

afterEach(() => {
  for (const spy of spies) spy.mockRestore()
  rmSync(root, { recursive: true, force: true })
})

/**
 * What each runtime's own check says of the tree in `workspace`. The container's is not
 * exported: with a sync that fails, it offers the team's skills only when the check passes.
 */
async function offered(workspace: string) {
  const options: ClaudeOptions = {
    env: { NUPHOS_RUNTIME_SKILLS_URL: 'https://backend', NUPHOS_RUNTIME_SKILLS_TOKEN: 'token' },
  }
  const desktop = await nuphosSkillsTreeIntact(join(workspace, '.claude'))

  await nuphosSyncRuntimeSkills(
    { _meta: { claudeCode: { options } } },
    {
      script: 'false',
      sessionHome: join(root, 'home'),
      env: { NUPHOS_RUNTIME_WORKSPACE: workspace },
    },
  )
  delete (globalThis as { nuphosRefreshSkills?: unknown }).nuphosRefreshSkills
  const plugins = (options.plugins ?? []).map((plugin) => basename(plugin.path))

  return { desktop, container: plugins.includes('team') }
}

test('both runtimes confirm the bundle the backend served, and nothing else', async () => {
  const bundle = await (await nativeSkillBundle(`team-contract-${String(Date.now())}`)).read()
  const paths = bundle.files.map((file) => file.path)
  let installs = 0
  const install = () => {
    installs += 1
    const workspace = join(root, String(installs))
    const claude = join(workspace, '.claude')

    for (const file of bundle.files) {
      const target = join(claude, 'skills', file.path)

      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, Buffer.from(file.contentBase64, 'base64'))
    }
    writeFileSync(join(claude, '.skills-revision'), bundle.revision)

    return { workspace, skills: join(claude, 'skills') }
  }

  for (const file of TEAM_SKILL.keys()) expect(paths).toContain(`contract/${file}`)
  // The builtin skills are in it too.
  expect(paths.length).toBeGreaterThan(TEAM_SKILL.size)
  expect(await offered(install().workspace)).toEqual({ desktop: true, container: true })

  const tampered: Record<string, (skills: string) => void> = {
    changed: (skills) => writeFileSync(join(skills, 'contract/SKILL.md'), '# Changed\n'),
    added: (skills) => writeFileSync(join(skills, 'contract/added.md'), 'added\n'),
    removed: (skills) => rmSync(join(skills, 'contract/empty.md')),
    linked: (skills) => {
      const target = join(skills, 'contract/a-b.md')

      writeFileSync(join(root, 'same.md'), 'dash\n')
      rmSync(target)
      symlinkSync(join(root, 'same.md'), target)
    },
  }

  for (const [name, tamper] of Object.entries(tampered)) {
    const { workspace, skills } = install()

    tamper(skills)
    expect({ name, ...(await offered(workspace)) }).toEqual({
      name,
      desktop: false,
      container: false,
    })
  }
})
