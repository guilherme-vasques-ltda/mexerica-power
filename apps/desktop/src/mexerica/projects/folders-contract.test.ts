import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  folderRequest,
  isFolderOperation,
  parseComputers,
  parseThisComputer,
} from '../../../shared/mexerica/project-folders.ts'

import { projectRequest } from './contract.ts'

const id = '00000000-0000-4000-8000-000000000001'
const device = 'a'.repeat(32)
const local = { projectId: id, folder: 'Mexerica/loja', repos: ['acme/site'] }

test('only reading and forgetting computers reach the server, on its routes', () => {
  const base = '/teams/t1/mexerica-projects'

  assert.deepEqual(folderRequest('t1', { kind: 'folders', projectId: id }), {
    method: 'GET',
    path: `${base}/${id}/folders`,
  })
  assert.deepEqual(folderRequest('t1', { kind: 'forgetComputer', projectId: id, device }), {
    method: 'DELETE',
    path: `${base}/${id}/folders/${device}`,
  })
  for (const kind of ['thisComputer', 'chooseFolder', 'defaultFolder'] as const)
    assert.throws(() => folderRequest('t1', { kind, ...local }))
  assert.throws(() => folderRequest('t1', { kind: 'localFolder', folder: 'Mexerica/loja' }))
  assert.throws(() =>
    folderRequest('t1', { kind: 'cloneRepo', projectId: id, fullName: 'acme/site' }),
  )
  assert.throws(() => folderRequest('t1', { kind: 'clones', projectId: id }))
  assert.throws(() =>
    folderRequest('t1', { kind: 'cancelClone', projectId: id, fullName: 'acme/site' }),
  )
  assert.throws(() => folderRequest('t1', { kind: 'folders', projectId: '../x' }))
  assert.throws(() =>
    folderRequest('t1', { kind: 'forgetComputer', projectId: id, device: '/home/ana' }),
  )
  for (const kind of ['startFromScratch', 'localRepos', 'publishLocal'] as const)
    assert.throws(() => folderRequest('t1', { kind, ...local } as never))
  assert.throws(() => projectRequest('t1', { kind: 'chooseFolder', ...local }))
})

test('folder operations are told apart from every other project operation', () => {
  for (const kind of [
    'folders',
    'forgetComputer',
    'thisComputer',
    'chooseFolder',
    'defaultFolder',
    'localFolder',
    'cloneRepo',
    'clones',
    'cancelClone',
    'startFromScratch',
    'localRepos',
    'publishLocal',
  ])
    assert.equal(isFolderOperation({ kind }), true)
  for (const op of [{ kind: 'list' }, { kind: 'area' }, null, undefined, { kind: 7 }])
    assert.equal(isFolderOperation(op as never), false)
})

test('computers read back without anything extra, and never carry a path', () => {
  const computers = parseComputers({
    computers: [
      {
        device,
        label: 'Notebook',
        folder: 'chosen',
        path: '/home/ana/loja',
        repos: [
          { fullName: 'acme/site', state: 'ready', path: '/x' },
          { fullName: 'acme/api', state: 'odd' },
        ],
        updatedAt: '2026-12-19T10:00:00.000Z',
      },
      { device: 'short', label: 'x', folder: 'chosen', updatedAt: '' },
      { device, label: 'x', folder: 'elsewhere', updatedAt: '' },
    ],
  })

  assert.deepEqual(computers, [
    {
      device,
      label: 'Notebook',
      folder: 'chosen',
      repos: [{ fullName: 'acme/site', state: 'ready' }],
      updatedAt: '2026-12-19T10:00:00.000Z',
    },
  ])
  assert.deepEqual(parseComputers(null), [])
})

test('this computer keeps its own path, or none when the folder moved', () => {
  assert.deepEqual(
    parseThisComputer({ device, label: 'Notebook', folder: 'moved', path: 3, repos: [] }),
    { device, label: 'Notebook', folder: 'moved', path: null, repos: [] },
  )
  assert.equal(parseThisComputer({ device, label: 'Notebook', folder: 'x' }), null)
})
