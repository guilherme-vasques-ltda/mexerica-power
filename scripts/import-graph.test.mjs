import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import madge from 'madge'

import { importGraph, runtimeImports } from './mexerica/import-graph.mjs'

function project(t, files) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'import-graph-')))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }

  return root
}

const TS_CONFIG = JSON.stringify({
  compilerOptions: {
    module: 'esnext',
    moduleResolution: 'bundler',
    allowImportingTsExtensions: true,
    noEmit: true,
    baseUrl: '.',
    paths: { '@/*': ['src/*'] },
  },
})

function named(root, graph) {
  const name = (file) => path.relative(path.join(root, 'src'), file)

  return Object.fromEntries(
    [...graph].map(([file, targets]) => [name(file), targets.map(name).sort()]).sort(),
  )
}

test('names what a file loads, and nothing that only its types name', () => {
  const text = `
    import type { A } from './type-only'
    import { type B } from './all-types'
    import { type C, d } from './mixed'
    import e, { type F } from './default'
    import './effect'
    export { g } from './again'
    export type { H } from './type-again'
    export * from './everything'
    type I = import('./type-query').I
    const later = () => import('./later')
    const text = "import x from './quoted'" // import y from './commented'
  `

  assert.deepEqual(runtimeImports(text, 'a.ts'), [
    './mixed',
    './default',
    './effect',
    './again',
    './everything',
    './later',
  ])
})

test('reads an import that comes after the code, with or without a dynamic one', () => {
  assert.deepEqual(runtimeImports("run()\nexport { a } from './a'\nmore()", 'a.ts'), ['./a'])
  assert.deepEqual(runtimeImports('const a = <b>text</b>\nexport { c } from "./c"', 'a.tsx'), [
    './c',
  ])
  assert.deepEqual(runtimeImports('run()', 'a.ts'), [])
})

test('draws the graph madge draws', async (t) => {
  const root = project(t, {
    'tsconfig.json': TS_CONFIG,
    'src/a.ts': "import { b } from '@/b'\nimport type { C } from './c'\nexport const a = b",
    'src/b.ts': "import { c } from './folder'\nexport const b = () => import('./a')",
    'src/c.ts': "import './b'\nexport type C = 1",
    'src/folder/index.ts': "export { c } from '../view.tsx'",
    'src/view.tsx': "import fs from 'node:fs'\nexport const c = <p>{String(fs)}</p>",
  })
  const src = path.join(root, 'src')
  const tsConfig = path.join(root, 'tsconfig.json')
  const mine = named(root, importGraph({ roots: [src], extensions: ['ts', 'tsx'], tsConfig }))
  const madges = await madge(src, {
    fileExtensions: ['ts', 'tsx'],
    tsConfig,
    detectiveOptions: { ts: { skipTypeImports: true }, tsx: { skipTypeImports: true } },
  })

  assert.deepEqual(mine, madges.obj())
  assert.deepEqual((await madge(mine)).circular(), [['a.ts', 'b.ts']])
})

test('follows a script behind its declarations, and a stylesheet', (t) => {
  const root = project(t, {
    'tsconfig.json': TS_CONFIG,
    'src/a.ts': "import './b.mjs'\nimport './a.css'\nimport './missing'",
    'src/b.mjs': "import './c.ts'",
    'src/b.d.mts': 'export {}',
    'src/c.ts': '',
    'src/a.css': '',
  })
  const graph = importGraph({
    roots: [path.join(root, 'src')],
    extensions: ['ts'],
    tsConfig: path.join(root, 'tsconfig.json'),
  })

  assert.deepEqual(named(root, graph)['a.ts'], ['a.css', 'b.mjs'])
  assert.deepEqual(named(root, graph)['b.mjs'], ['c.ts'])
})
