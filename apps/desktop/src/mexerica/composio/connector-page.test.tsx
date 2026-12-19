import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { connectorPage } from './connector-page'

import type { CatalogGridState } from './use-catalog-grid'

const closed: string[] = []
const grid = (open: {
  official?: { id: string; name: string }
  detail?: { slug: string; name: string }
  agendas?: boolean
}) =>
  ({
    official: { detail: open.official ?? null, closeDetail: () => closed.push('official') },
    detail: open.detail ?? null,
    closeDetail: () => closed.push('plugins'),
    agendas: { open: open.agendas === true, setOpen: () => closed.push('agendas') },
  }) as unknown as CatalogGridState

test('with nothing open, the list stays', () => {
  assert.equal(connectorPage(grid({})), null)
})

test('an official connector, a Mexerica Plugins service and Calendars open as a page', () => {
  closed.length = 0
  const official = connectorPage(grid({ official: { id: 'titanos', name: 'Titanos' } }))
  const plugins = connectorPage(grid({ detail: { slug: 'notion', name: 'Notion' } }))
  const agendas = connectorPage(grid({ agendas: true }))

  assert.deepEqual(
    [official, plugins, agendas].map((page) => [page?.key, page?.title]),
    [
      ['official-titanos', 'Titanos'],
      ['plugins-notion', 'Notion'],
      ['agendas', 'Calendars'],
    ],
  )
  for (const page of [official, plugins, agendas]) page?.back()
  assert.deepEqual(closed, ['official', 'plugins', 'agendas'])
})
