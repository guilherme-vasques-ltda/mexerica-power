import assert from 'node:assert/strict'
import test from 'node:test'

import { nestItems } from '../../components/sidebar/nest-items.ts'
import { SERVER_PROJECT_KEY } from '../projects/sidebar.ts'

import { withProjectSources } from './capy-project-rows.ts'

import type { Item } from '../../components/sidebar/types'
import type { ProjectSource } from './capy-project-rows.ts'

const row = (key: string, extra: Partial<Item> = {}): Item => ({
  key,
  label: key,
  enabled: true,
  ...extra,
})
const power = `${SERVER_PROJECT_KEY}power`
const quiet = `${SERVER_PROJECT_KEY}quiet`
const items = [
  row(power, { project: true }),
  row(quiet, { project: true }),
  row('job', { task: true, parentKey: power }),
  row('helper', { task: true, parentKey: 'job' }),
  row('other', { task: true, parentKey: quiet }),
  row('bot', { task: true, bot: true, parentKey: power }),
]
const source = (id: string, label: string, rows: [string, string[]][]): ProjectSource => ({
  id,
  label,
  icon: null,
  rows: new Map(rows.map(([project, keys]) => [project, keys.map((key) => row(key))])),
})
const capy = source('capy', 'Capy', [['power', ['captain']]])
const group = (rows: Item[], sources: ProjectSource[]) =>
  withProjectSources(rows, sources, { label: 'Mexerica', icon: null }, () => {})
const outline = (rows: Item[]) =>
  nestItems(rows).map(({ item, depth }) => `${'  '.repeat(depth)}${item.label}`)

test('a team project with linked work splits into one group per source', () => {
  assert.deepEqual(outline(group(items, [capy])), [
    power,
    '  Capy',
    '    captain',
    '  Mexerica',
    '    job',
    '      helper',
    '    bot',
    quiet,
    '  other',
  ])
})

test('without linked work the list is the one it was', () => {
  assert.equal(group(items, [source('capy', 'Capy', [])]), items)
  assert.equal(group(items, [source('capy', 'Capy', [['elsewhere', ['captain']]])]), items)
})

test('no empty group, and another source takes its own', () => {
  const later = source('later', 'Later', [['power', ['thing']]])
  const bare = [items[0]!, row('bot', { task: true, bot: true, parentKey: power })]

  assert.deepEqual(outline(group(bare, [capy, later])), [
    power,
    '  bot',
    '  Capy',
    '    captain',
    '  Later',
    '    thing',
  ])
})

test('folding a source group hides only what is in it', () => {
  const rows = group(items, [capy])
  const shown = nestItems(rows, (key) => key === 'mexerica-source:capy:power')

  assert.equal(
    shown.some(({ item }) => item.label === 'captain'),
    false,
  )
  assert.equal(
    shown.some(({ item }) => item.label === 'job'),
    true,
  )
})
