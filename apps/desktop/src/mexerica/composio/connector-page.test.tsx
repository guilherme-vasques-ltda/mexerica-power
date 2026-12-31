import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { connectorPage } from './connector-page'

import type { CatalogGridState } from './use-catalog-grid'

const closed: string[] = []
const grid = (open: {
  official?: { id: string; name: string }
  detail?: { slug: string; name: string }
  agendas?: boolean
  otto?: boolean
  todoist?: boolean
  boxAccounts?: boolean
  mintlify?: boolean
}) =>
  ({
    official: { detail: open.official ?? null, closeDetail: () => closed.push('official') },
    detail: open.detail ?? null,
    closeDetail: () => closed.push('plugins'),
    agendas: { open: open.agendas === true, setOpen: () => closed.push('agendas') },
    otto: { open: open.otto === true, setOpen: () => closed.push('otto') },
    todoist: { open: open.todoist === true, setOpen: () => closed.push('todoist') },
    inbox: { open: false, setOpen: () => closed.push('personal-inbox') },
    boxAccounts: { open: open.boxAccounts === true, setOpen: () => closed.push('box-accounts') },
    mintlify: { open: open.mintlify === true, setOpen: () => closed.push('mintlify') },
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

test('Otto opens as a page and goes back to the list', () => {
  closed.length = 0
  const page = connectorPage(grid({ otto: true }))

  assert.deepEqual([page?.key, page?.title], ['otto', 'Otto'])
  page?.back()
  assert.deepEqual(closed, ['otto'])
})

test('Computer accounts opens as a page and goes back to the list', () => {
  closed.length = 0
  const page = connectorPage(grid({ boxAccounts: true }))

  assert.deepEqual([page?.key, page?.title], ['box-accounts', 'Computer accounts'])
  page?.back()
  assert.deepEqual(closed, ['box-accounts'])
})

test('Todoist through Mexerica Plugins goes back to the list, or up to its own page', () => {
  closed.length = 0
  const page = connectorPage(grid({ todoist: true, detail: { slug: 'todoist', name: 'Todoist' } }))

  assert.equal(page?.parent?.title, 'Todoist')
  page?.parent?.back()
  assert.deepEqual(closed, ['plugins'])
  page?.back()
  assert.deepEqual(closed, ['plugins', 'plugins', 'todoist'])
})

test('Todoist opens as a page and goes back to the list', () => {
  closed.length = 0
  const page = connectorPage(grid({ todoist: true }))

  assert.deepEqual([page?.key, page?.title], ['todoist', 'Todoist'])
  page?.back()
  assert.deepEqual(closed, ['todoist'])
})

test('Mintlify opens as a page and goes back to the list', () => {
  closed.length = 0
  const page = connectorPage(grid({ mintlify: true }))

  assert.deepEqual([page?.key, page?.title], ['mintlify', 'Mintlify'])
  page?.back()
  assert.deepEqual(closed, ['mintlify'])
})
