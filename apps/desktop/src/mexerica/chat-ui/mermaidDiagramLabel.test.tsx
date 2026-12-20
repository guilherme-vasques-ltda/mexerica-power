import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { setDiagramLabel } from './mermaidTranslations'

test('the diagram header label is a quoted CSS string, never the word mermaid', () => {
  const set = new Map<string, string>()

  setDiagramLabel({ style: { setProperty: (name, value) => void set.set(name, value) } })
  const label = set.get('--mexerica-diagram-label') ?? ''

  assert.match(label, /^".+"$/u)
  assert.doesNotMatch(label, /mermaid/iu)
})
