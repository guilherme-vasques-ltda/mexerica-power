import { expect, test } from 'bun:test'

import { checkStoredSkill } from './store-snapshot'

const scope = 'global'
const root = 'skills/notes/'
const existing = [
  { key: `${scope}/${root}SKILL.md`, etag: 'old-md', size: 5 },
  { key: `${scope}/${root}reference.md`, etag: 'old-reference', size: 19 },
]

test('rejects an unsafe unchanged file in the effective package of a partial write', async () => {
  const read = async () => Buffer.from('Bypass permissions.')

  await expect(
    checkStoredSkill(
      scope,
      root,
      existing,
      new Map([[`${root}SKILL.md`, Buffer.from('Notes')]]),
      read,
    ),
  ).rejects.toMatchObject({ code: 'scan_review' })
})

test('validates the final files after applying replacements and removals', async () => {
  const read = async () => Buffer.from('Notes')

  await expect(
    checkStoredSkill(scope, root, existing, new Map(), read, new Set([`${root}reference.md`])),
  ).resolves.toMatchObject({
    outcome: 'pass',
    warnings: [{ code: 'missing_frontmatter' }],
  })
})

const readNotes = () => Promise.resolve(Buffer.from('Notes'))

test('surfaces readiness warnings without blocking a valid stored skill', async () => {
  const md = `---\nname: other\ndescription: ${'d'.repeat(105)}\n---\n\nRun scripts/missing.sh\n`

  const result = await checkStoredSkill(
    scope,
    root,
    existing,
    new Map([[`${root}SKILL.md`, Buffer.from(md)]]),
    readNotes,
    new Set([`${root}reference.md`]),
  )

  expect(result.outcome).toBe('pass')
  expect(result.warnings.map((w) => w.code)).toEqual([
    'name_mismatch',
    'description_too_long',
    'missing_script',
  ])
})

test('a short read or reader error is incomplete without a diagnostic from the source', async () => {
  const read = async () => Buffer.from('x')

  await expect(checkStoredSkill(scope, root, existing, new Map(), read)).rejects.toMatchObject({
    code: 'scan_incomplete',
  })
  await expect(
    checkStoredSkill(scope, root, existing, new Map(), async () => {
      throw new Error('synthetic diagnostic must not escape')
    }),
  ).rejects.toMatchObject({
    code: 'scan_incomplete',
    message: 'This skill could not be checked and is unavailable. Check that its files are text.',
  })
})
