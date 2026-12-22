import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { FILE_SEARCH, runProjectFiles } from './project-files.ts'

import type { ProjectFilesFound } from '../../shared/mexerica/project-files.ts'
import type { ProjectFilesDeps } from './project-files.ts'

const loja = { id: 'p-loja', name: 'Loja', folder: 'Mexerica/loja' }
const longe = { id: 'p-longe', name: 'Longe', folder: 'Mexerica/longe' }
let home = ''
let root = ''
let shown: string[] = []

const deps = (over: Partial<ProjectFilesDeps> = {}): ProjectFilesDeps => ({
  projects: () => Promise.resolve([loja]),
  localFolder: ({ folder }) => Promise.resolve(path.join(home, folder)),
  reveal: (file) => shown.push(file),
  ...over,
})
const search = async (query: string, over?: Partial<ProjectFilesDeps>) =>
  (await runProjectFiles({ kind: 'searchFiles', query }, deps(over))) as ProjectFilesFound
const reveal = (file: string, projectId = loja.id) =>
  runProjectFiles({ kind: 'revealFile', projectId, path: file }, deps())

before(async () => {
  home = await realpath(await mkdtemp(path.join(tmpdir(), 'project-files-')))
  root = path.join(home, 'Mexerica/loja')
  await mkdir(path.join(root, 'docs'), { recursive: true })
  await mkdir(path.join(root, 'node_modules/frete'), { recursive: true })
  await writeFile(path.join(root, 'docs/Política de frete.md'), 'Sem nada')
  await writeFile(path.join(root, 'notas.txt'), 'um\nO prazo do frete é 3 dias\n')
  await writeFile(path.join(root, '.env'), 'TOKEN=frete-secreto')
  await writeFile(path.join(root, 'foto.bin'), Buffer.from([0, 1, 2, ...Buffer.from('frete')]))
  await writeFile(path.join(root, 'node_modules/frete/index.js'), 'frete')
  await writeFile(path.join(home, 'fora.txt'), 'frete de fora')
  await symlink(path.join(home, 'fora.txt'), path.join(root, 'atalho.txt'))
  await symlink(home, path.join(root, 'pasta-fora'))
})
after(() => rm(home, { recursive: true, force: true }))

test('names come first, then the first line with the words', async () => {
  const found = await search('frete')

  assert.deepEqual(found, {
    hits: [
      { projectId: loja.id, project: 'Loja', path: 'docs/Política de frete.md' },
      {
        projectId: loja.id,
        project: 'Loja',
        path: 'notas.txt',
        line: 2,
        text: 'O prazo do frete é 3 dias',
      },
    ],
    more: false,
    partial: false,
    away: [],
  })
  assert.deepEqual(
    (await search('politica')).hits.map((hit) => hit.path),
    ['docs/Política de frete.md'],
  )
})

test('never follows a link, reads a secret file, or tells where the folder is', async () => {
  assert.deepEqual((await search('secreto')).hits, [])
  assert.deepEqual((await search('de fora')).hits, [])
  assert.equal(JSON.stringify(await search('frete')).includes(home), false)
})

test('a project without a folder here is told, not passed over', async () => {
  const both = { projects: () => Promise.resolve([loja, longe]) }

  assert.deepEqual((await search('frete', both)).away, ['Longe'])
  const moved = await search('frete', { localFolder: () => Promise.resolve(null) })

  assert.deepEqual([moved.hits, moved.away], [[], ['Loja']])
})

test('past a limit it says the search was partial or cut', async () => {
  const limited = (limits: Partial<typeof FILE_SEARCH>) =>
    search('frete', { limits: { ...FILE_SEARCH, ...limits } })

  assert.equal((await limited({ entries: 1 })).partial, true)
  assert.equal((await limited({ totalBytes: 1 })).partial, true)
  const cut = await limited({ hits: 1 })

  assert.deepEqual([cut.hits.length, cut.more], [1, true])
})

test('shows only a real file inside a project the person sees', async () => {
  shown = []
  await reveal('docs/Política de frete.md')
  assert.deepEqual(shown, [path.join(root, 'docs/Política de frete.md')])
  for (const file of ['../../fora.txt', 'atalho.txt', 'pasta-fora/fora.txt', 'docs', '/etc/hosts'])
    await assert.rejects(async () => reveal(file), undefined, file)
  await assert.rejects(async () => reveal('notas.txt', 'p-outro'))
  assert.equal(shown.length, 1)
})
