import assert from 'node:assert/strict'
import test from 'node:test'

import { getShortcutGroups } from '../../lib/shortcutsCatalog.ts'
import { visibleShortcutGroups } from '../chat/visibleShortcutGroups.ts'

import { filterShortcutGroups } from './shortcut-search.ts'

const sample = [
  {
    title: 'Conversa',
    entries: [
      { label: 'Ir à próxima conversa', combos: ['mod+alt+enter'] },
      { label: 'Aprovar ou enviar', combos: ['mod+enter'] },
      { label: 'Inserir uma linha', combos: ['enter', 'shift+enter'] },
      { label: 'Enviar agora', combos: [], menuOnly: true, searchTerms: ['Fila após o turno'] },
    ],
  },
  {
    title: 'Geral',
    entries: [
      { label: 'Fechar', combos: ['esc'] },
      { label: 'Aproximar', combos: ['mod+plus'] },
      { label: 'Voltar', combos: ['ctrl+left'] },
    ],
  },
]

function labels(query: string, mac: boolean) {
  return filterShortcutGroups(sample, query, mac).flatMap((g) => g.entries.map((e) => e.label))
}

test('search folds accents, matches action synonyms, keeps the original order and omits empty groups', () => {
  assert.equal(filterShortcutGroups(sample, '  \t  '), sample)
  assert.deepEqual(filterShortcutGroups(sample, 'inexistente'), [])
  assert.deepEqual(labels('proxima', false), ['Ir à próxima conversa', 'Aproximar'])
  assert.deepEqual(labels('  PRÓXIMA  ', false), ['Ir à próxima conversa', 'Aproximar'])
  assert.deepEqual(labels('fila apos', false), ['Enviar agora'])
  assert.deepEqual(
    filterShortcutGroups(sample, 'aprovar').map((g) => g.title),
    ['Conversa'],
  )
})

test('search matches only active platform names, symbols and complete combined keys', () => {
  assert.deepEqual(labels('control+enter', false), ['Aprovar ou enviar'])
  assert.deepEqual(labels('Ctrl+Alt+Enter', false), ['Ir à próxima conversa'])
  assert.deepEqual(labels('shift + enter', false), ['Inserir uma linha'])
  assert.deepEqual(labels('Ctrl++', false), ['Aproximar'])
  assert.deepEqual(labels('⌘↵', true), ['Aprovar ou enviar'])
  assert.deepEqual(labels('⌘Return', true), ['Aprovar ou enviar'])
  assert.deepEqual(labels('cmd + return', true), ['Aprovar ou enviar'])
  assert.deepEqual(labels('option+cmd+return', true), ['Ir à próxima conversa'])
  assert.deepEqual(labels('control+left', true), ['Voltar'])
  assert.deepEqual(labels('Ctrl+Enter', true), [])
  assert.deepEqual(labels('⌘↵', false), [])
  assert.deepEqual(labels('cmd+return', false), [])
})

test('the same catalog switches chords without duplicates and hides inactive effort rows', () => {
  for (const mac of [true, false]) {
    for (const mode of ['enter-to-send', 'enter-for-newline'] as const) {
      const groups = visibleShortcutGroups(getShortcutGroups(mode, mac), false, mac)
      const entries = groups.flatMap((group) => group.entries)
      const exact = entries.flatMap((entry) => entry.combos).filter((combo) => combo !== 'esc')

      assert.equal(exact.length, new Set(exact).size)
      assert.deepEqual(
        entries.find((entry) => entry.combos.includes('enter'))?.combos,
        mode === 'enter-to-send' ? ['enter'] : ['enter', 'shift+enter'],
      )
      assert.equal(
        entries.find((entry) => entry.menuOnly)?.label,
        mode === 'enter-to-send' ? undefined : 'Send now',
      )
      assert.deepEqual(filterShortcutGroups(groups, 'lower effort', mac), [])
      assert.equal(filterShortcutGroups(groups, 'queue', mac).length, 1)
    }
  }
})
