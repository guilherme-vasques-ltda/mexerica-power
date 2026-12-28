// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { listenOpenInApp } from '../../app/workspace/openInApp.ts'
import { selectMainPageTab } from '../../app/workspace/store/workspaceState.ts'
import { createWorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'
import {
  emptyNavigation,
  navigationFromAppPath,
  pageLocationForNavigation,
} from '../../lib/appRoutes.ts'
import { isFullWidthTeamPage, teamOverviewNavItemFor } from '../../lib/teamOverviewNav.ts'
import { WEB_BASE_URL } from '../../lib/webBaseUrl.ts'
import { BOT_FOLDERS } from '../files/contract.ts'

import { DRIVE_BROWSER, driveBrowserIntent, driveFolderFilter } from './contract.ts'
import { browse, canListFiles, importText, scopeOptions, start } from './library.ts'
import { driveLinkFilter, parseDriveLink } from './links.ts'
import { openDriveDocument, openDrivePage } from './open.ts'

import type { DriveEntry } from './contract'

const entry: DriveEntry = {
  id: 'one',
  title: 'Reunião',
  folder: '',
  scope: 'personal',
  version: 1,
  updatedAt: '2026-01-02',
  ownerId: 'owner',
  template: false,
  archived: false,
  canEdit: true,
  canManage: true,
  canPublish: false,
}

test('Drive, Documents and Wiki links preserve the team, page and optional document', () => {
  const scope = { kind: 'team', teamId: 'team-1' } as const

  for (const page of ['drive', 'documents', 'wiki']) {
    const active = `team.${page}`

    assert.ok(isFullWidthTeamPage(active))
    assert.equal(teamOverviewNavItemFor(active)?.key, active)
    for (const filter of [undefined, 'document-1']) {
      const nav = emptyNavigation(scope, active, { filter })
      const { href } = pageLocationForNavigation(nav)

      const suffix = filter ? `/${filter}` : ''

      assert.equal(href, `/teams/team-1/${page}${suffix}`)
      const parsed = navigationFromAppPath(new URL(href, WEB_BASE_URL).href)

      assert.deepEqual(parsed?.scope, scope)
      assert.equal(parsed?.active, active)
      assert.equal(parsed?.filter, filter)
    }
  }
})

test('opening a saved document targets the focused main pane and history restores it', () => {
  globalThis.window ??= new EventTarget() as Window & typeof globalThis
  const store = createWorkspaceStore()
  const stop = listenOpenInApp(
    new Map<string, (href: string) => void>([
      ['other', () => assert.fail('wrong pane')],
      [
        'active',
        (href: string) => {
          const nav = navigationFromAppPath(new URL(href, WEB_BASE_URL).href)

          assert.ok(nav)
          store.actions.enterTeam(nav.scope.teamId)
          openDrivePage(store.actions, nav)
        },
      ],
    ]),
    'active',
  )

  try {
    openDriveDocument('team-1', 'doc-1')
    const tab = selectMainPageTab(store.getState())

    assert.equal(tab?.active, 'team.documents')
    assert.equal(tab.filter, 'doc-1')
    store.actions.updateTab(tab.id, (current) => ({ ...current, filter: '' }))
    assert.equal(selectMainPageTab(store.getState())?.filter, '')
    store.actions.stepSurface(-1)
    assert.equal(selectMainPageTab(store.getState())?.filter, 'doc-1')
  } finally {
    stop()
  }
})

test('the browser keeps its read-only intent and team in the existing Drive route', () => {
  const scope = { kind: 'team', teamId: 'team-1' } as const

  for (const filter of [
    DRIVE_BROWSER,
    `${DRIVE_BROWSER}doc`,
    driveFolderFilter('Clientes/São José #1?'),
  ]) {
    const { href } = pageLocationForNavigation(emptyNavigation(scope, 'team.drive', { filter }))
    const parsed = navigationFromAppPath(new URL(href, WEB_BASE_URL).href)

    assert.deepEqual(parsed?.scope, scope)
    assert.equal(parsed?.active, 'team.drive')
    assert.equal(parsed?.filter, filter)
  }
})

test('workspace links preserve the target and reject unknown, malformed and private destinations', () => {
  const scope = { kind: 'team', teamId: 'our-team' } as const
  const target = { scope: 'group', ref: 'channel-a' } as const
  const path = 'Comunicação/Artes & imagens'
  const filter = driveLinkFilter({ type: 'folder', target, path }, 'ana', true)
  const { href } = pageLocationForNavigation(emptyNavigation(scope, 'team.drive', { filter }))
  const nav = navigationFromAppPath(new URL(href, WEB_BASE_URL).href)
  const { link } = driveBrowserIntent(nav!.filter)

  assert.deepEqual(parseDriveLink(link!, 'ben'), { target, folder: path })
  for (const invalid of [
    'invalid',
    '[]',
    '["bot","../other","",null]',
    '["personal","ana","Folder",null]',
    '["team","",null,"../file"]',
    '["remote","team","Folder",null]',
  ])
    assert.equal(parseDriveLink(invalid, 'ben'), null)
})

test('an address of the browser opens a document, a team folder, or neither', () => {
  assert.deepEqual(driveBrowserIntent(DRIVE_BROWSER), { documentId: '' })
  assert.deepEqual(driveBrowserIntent(`${DRIVE_BROWSER}doc`), { documentId: 'doc' })
  assert.deepEqual(driveBrowserIntent(driveFolderFilter('Clientes/Aurora')), {
    documentId: '',
    folder: 'Clientes/Aurora',
  })
  assert.deepEqual(start('team.drive', 'Clientes').target, { scope: 'team' })
  assert.deepEqual(start('team.drive').target, { scope: 'personal' })
})

test('personal and team omit ref, while groups and owned Bots keep distinct scopes', () => {
  const same = [{ id: 'one', name: 'One' }]
  const options = scopeOptions({ bots: same, groups: same, users: same })

  assert.deepEqual(
    options.map((option) => option.target),
    [
      { scope: 'personal' },
      { scope: 'team' },
      { scope: 'group', ref: 'one' },
      { scope: 'bot', ref: 'one' },
    ],
  )
  const location = { ...start('team.drive'), target: options[3].target }
  const doc = { ...entry, ...location.target }
  const rows = browse(
    [doc, { ...doc, scope: 'group' }, { ...doc, ref: 'two' }],
    undefined,
    location,
    'team.drive',
  )

  assert.deepEqual(rows.docs, [doc])
  assert.deepEqual(new Set(rows.folders), new Set(BOT_FOLDERS))
  assert.equal(canListFiles(location), false)
  for (const folder of ['artifacts/plan', 'gerados/plan', 'recebidos'])
    assert.ok(canListFiles({ ...location, folder }))
  for (const folder of ['recebidos/plan', 'Project'])
    assert.equal(canListFiles({ ...location, folder }), false)
})

test('folder navigation merges immediate children and search matches accents in descendants', () => {
  const location = { ...start('team.drive'), folder: 'Projetos' }
  const doc = { ...entry, folder: 'Projetos/Ativos/2026' }
  const entries = [
    doc,
    { ...entry, folder: 'Projetos2' },
    { ...doc, archived: true },
    { ...doc, scope: 'team' as const },
  ]
  const listing = { canWrite: true, files: [], folders: ['Ativos', 'Planos'] }
  const rows = browse(entries, listing, location, 'team.drive')

  assert.deepEqual(rows.folders, ['Ativos', 'Planos'])
  assert.deepEqual(rows.docs, [])
  const found = browse(entries, listing, { ...location, search: ' REUNIAO ' }, 'team.drive')

  assert.deepEqual(found.docs, [doc])
})

test('templates and archive stay separate from active documents and file requests', () => {
  const template = { ...entry, template: true }
  const archived = { ...template, archived: true }

  for (const category of ['templates', 'archived'] as const) {
    const location = { ...start('team.drive'), category }

    assert.equal(canListFiles(location), false)
    const rows = browse([entry, template, archived], undefined, location, 'team.drive')

    assert.deepEqual(rows.docs, [category === 'templates' ? template : archived])
  }
})

test('text import decodes UTF-8 and rejects binary, malformed and oversized input', async () => {
  assert.deepEqual(await importText(new File(['# Ação'], 'Plano.MD')), {
    title: 'Plano',
    content: '# Ação',
  })
  for (const file of [
    new File(['bad'], 'bad.pdf'),
    new File(['\0'], 'bad.txt'),
    new File([new Uint8Array([255])], 'bad.md'),
    new File(['a'.repeat(250001)], 'big.txt'),
  ])
    await assert.rejects(importText(file))
})
