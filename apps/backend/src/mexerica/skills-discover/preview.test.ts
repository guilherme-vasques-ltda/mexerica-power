import { describe, expect, test } from 'bun:test'

import { readRepoTarball } from '@/lib/agent/skill-store/github/tarball'
import { useSkillStoreService } from '@/lib/test/doubles/skill-store-service'
import { repoTarball } from '@/lib/test/repo-tarball'

import { previewDiscovered } from './preview'

const sha = 'd'.repeat(40)
const scope = 'teams/aaaaaaaaaaaaaaaaaaaaaaaa'
const skillMd = (name: string) =>
  `---\nname: ${name}\ndescription: ${name} helper\n---\n\nUse it.\n`
const archive = () =>
  readRepoTarball(
    repoTarball(
      [
        { path: 'LICENSE', content: '\nMIT License\n\nCopyright (c) Acme\n' },
        { path: 'skills/pdf/SKILL.md', content: skillMd('pdf') },
        { path: 'skills/pdf/scripts/fill.py', content: 'print("fill")\n' },
        { path: 'skills/pdf/notes.md', content: 'notes\n' },
        { path: 'skills/other/SKILL.md', content: skillMd('other') },
      ],
      { commitSha: sha },
    ),
  ) as ReturnType<typeof readRepoTarball> & { commitSha: string }

let stored = new Set<string>()

useSkillStoreService({
  listBuiltinSkillNames: async () => [],
  getSkillManifest: async () => ({
    scope,
    skills: [...stored].map((name) => ({ name })),
    orphans: [],
    truncated: false,
    limit: 5000,
  }),
  skillPackageExists: async (_scope, name) => stored.has(name),
})

describe('previewDiscovered', () => {
  test('shows the commit, license, files and scripts from the author, and the source to install', async () => {
    stored = new Set()
    const refs: (string | null)[] = []
    const preview = await previewDiscovered(scope, 'acme/skills/pdf', async (_source, ref) => {
      refs.push(ref)

      return archive()
    })

    expect(refs).toEqual([null])
    expect(preview).toMatchObject({
      repo: 'acme/skills',
      commitSha: sha,
      source: 'acme/skills/skills/pdf',
      license: 'MIT License',
      executables: ['scripts/fill.py'],
    })
    expect(preview.files).toEqual(['SKILL.md', 'notes.md', 'scripts/fill.py'])
    expect(preview.skill).toMatchObject({ name: 'pdf', problem: null })
  })

  test('a skill that is already installed is shown with its problem', async () => {
    stored = new Set(['pdf'])
    const preview = await previewDiscovered(scope, 'acme/skills/pdf', async () => archive())

    expect(preview.skill.problem?.code).toBe('exists')
  })

  test('a skill the repository does not hold is a 404', async () => {
    stored = new Set()

    await expect(
      previewDiscovered(scope, 'acme/skills/missing', async () => archive()),
    ).rejects.toMatchObject({ status: 404, code: 'skill_not_in_source' })
  })
})
