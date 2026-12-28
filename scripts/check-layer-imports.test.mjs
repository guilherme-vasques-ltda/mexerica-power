// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifyEdge,
  evaluateRatchet,
  extractImports,
  resolveSpecifier,
  scanFiles,
} from './check-layer-imports.mjs'

test('extracts static imports, re-exports, dynamic imports and distinguishes type-only', () => {
  const source = [
    "import { foo } from './runtime-a'",
    "import type { Bar } from './type-a'",
    "import { type Baz, type Qux } from './type-b'",
    "import { type Mixed, real } from './runtime-b'",
    "export { thing } from './reexport-runtime'",
    "export type { Shape } from './reexport-type'",
    "export { type OnlyType } from './reexport-named-type'",
    "const mod = await import('./dynamic-a')",
    "// import { ignored } from './commented-out'",
    'const text = "import { alsoIgnored } from \'./string-literal\'"',
  ].join('\n')

  assert.deepEqual(extractImports(source, 'sample.ts'), [
    { specifier: './runtime-a', typeOnly: false },
    { specifier: './type-a', typeOnly: true },
    { specifier: './type-b', typeOnly: true },
    { specifier: './runtime-b', typeOnly: false },
    { specifier: './reexport-runtime', typeOnly: false },
    { specifier: './reexport-type', typeOnly: true },
    { specifier: './reexport-named-type', typeOnly: true },
    { specifier: './dynamic-a', typeOnly: false },
  ])
})

test('resolves relative specifiers and backend @/ alias while ignoring external packages', () => {
  assert.equal(
    resolveSpecifier('apps/backend/src/mexerica/a.ts', '@/routes/agent/router'),
    'apps/backend/src/routes/agent/router',
  )
  assert.equal(
    resolveSpecifier('apps/desktop/src/ui/Card.tsx', '../../electron/preload.ts'),
    'apps/desktop/electron/preload.ts',
  )
  assert.equal(resolveSpecifier('apps/desktop/src/ui/Card.tsx', '@/routes/x'), null)
  assert.equal(resolveSpecifier('apps/backend/src/mexerica/a.ts', 'hono'), null)
})

test('classifies desktop src to electron runtime vs type-only imports separately', () => {
  assert.deepEqual(
    classifyEdge('apps/desktop/src/view.tsx', 'apps/desktop/electron/main.ts', false),
    ['desktop/src->desktop/electron:runtime'],
  )
  assert.deepEqual(
    classifyEdge('apps/desktop/src/view.tsx', 'apps/desktop/electron/main.ts', true),
    ['desktop/src->desktop/electron:type'],
  )
})

test('scans files and tallies cross-layer edges deterministically', () => {
  const sources = {
    'apps/backend/src/mexerica/domain.ts': [
      "import { router } from '@/routes/agent/router'",
      "import { auth } from '../middleware/auth'",
      "import { ok } from './local'",
    ].join('\n'),
    'packages/skyberga/src/index.ts': "import { x } from '../../../apps/backend/src/config'",
  }

  const { counts, edges } = scanFiles(Object.keys(sources), (file) => sources[file])

  assert.equal(counts['backend/mexerica->backend/routes'], 1)
  assert.equal(counts['backend/mexerica->backend/middleware'], 1)
  assert.equal(counts['packages->apps'], 1)
  assert.equal(counts['backend->desktop'], 0)
  assert.deepEqual(edges['backend/mexerica->backend/routes'], [
    'apps/backend/src/mexerica/domain.ts -> apps/backend/src/routes/agent/router',
  ])
})

test('ratchet fails when a boundary exceeds its ceiling and reports tightenable reductions', () => {
  const rules = [
    { id: 'a->b', from: 'a/', to: 'b/', kind: 'any' },
    { id: 'c->d', from: 'c/', to: 'd/', kind: 'any' },
    { id: 'e->f', from: 'e/', to: 'f/', kind: 'any' },
  ]
  const result = evaluateRatchet(
    { 'a->b': 2, 'c->d': 1, 'e->f': 0 },
    { 'a->b': 1, 'c->d': 3, 'e->f': 0 },
    rules,
  )

  assert.deepEqual(result.failures, [
    { id: 'a->b', actual: 2, ceiling: 1, reason: 'exceeded ceiling' },
  ])
  assert.deepEqual(result.tightenable, [{ id: 'c->d', actual: 1, ceiling: 3 }])
})

test('ratchet fails when a rule has no ceiling in the baseline', () => {
  const rules = [{ id: 'x->y', from: 'x/', to: 'y/', kind: 'any' }]
  const result = evaluateRatchet({ 'x->y': 0 }, {}, rules)

  assert.deepEqual(result.failures, [
    { id: 'x->y', actual: 0, ceiling: null, reason: 'missing baseline ceiling' },
  ])
})

test('finds a crossing import wherever its quote falls, and ignores one inside a comment', () => {
  const sources = {
    'packages/a/src/one.ts': "const text = \"it's\"; await import('../../../apps/backend/src/x')",
    'packages/a/src/two.ts': "import {\n  a,\n} from\n  '../../../apps/desktop/src/y'",
    'packages/a/src/three.ts': "// import '../../../apps/backend/src/z'",
    'packages/a/src/four.ts': "import './five'",
  }
  const { edges } = scanFiles(Object.keys(sources), (file) => sources[file])

  assert.deepEqual(edges['packages->apps'], [
    'packages/a/src/one.ts -> apps/backend/src/x',
    'packages/a/src/two.ts -> apps/desktop/src/y',
  ])
})
