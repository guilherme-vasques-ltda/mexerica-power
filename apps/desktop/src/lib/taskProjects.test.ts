// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  nextTaskProject,
  pickNextTaskAgent,
  startNextTaskIn,
  takeNextTaskWorkspace,
} from './taskProjects.ts'

const folder = '/Users/me/project-alpha'
const computerAgent = { kind: 'local' }

test("an agent picked on this computer keeps the next task's project and its folder", () => {
  startNextTaskIn('team-1', folder)
  pickNextTaskAgent('team-1', true)

  assert.equal(nextTaskProject('team-1'), folder)
  assert.deepEqual(takeNextTaskWorkspace('team-1', computerAgent), { kind: 'folder', path: folder })
})

test('an agent picked on another computer starts a plain task; the folder never reaches it', () => {
  startNextTaskIn('team-1', folder)
  pickNextTaskAgent('team-1', false)

  assert.equal(nextTaskProject('team-1'), null)
  // That computer's agent is a computer agent too: with the project still set it would get
  // this computer's folder path.
  assert.equal(takeNextTaskWorkspace('team-1', computerAgent), undefined)
})

test('without a project, or in another team, a pick changes nothing', () => {
  startNextTaskIn('team-1', null)
  pickNextTaskAgent('team-1', false)
  pickNextTaskAgent('team-1', true)
  assert.equal(nextTaskProject('team-1'), null)

  startNextTaskIn('team-1', folder)
  pickNextTaskAgent('team-2', false)
  pickNextTaskAgent(undefined, false)
  assert.equal(nextTaskProject('team-1'), folder)
})

test('a team project stays with the next task on any computer; only its folder stays here', async () => {
  const { nextTaskProjectId } = await import('./taskProjects.ts')
  const id = '00000000-0000-4000-8000-000000000001'
  const home = '/Users/me/Mexerica/loja'

  startNextTaskIn('team-1', home, 'Loja', id)
  pickNextTaskAgent('team-1', false)
  assert.equal(nextTaskProject('team-1'), null)
  assert.equal(nextTaskProjectId('team-1'), id)
  assert.equal(takeNextTaskWorkspace('team-1', computerAgent), undefined)
  assert.equal(nextTaskProjectId('team-1'), undefined)

  startNextTaskIn('team-1', home, 'Loja', id)
  assert.equal(nextTaskProjectId('team-2'), undefined)
  assert.deepEqual(takeNextTaskWorkspace('team-1', computerAgent), { kind: 'folder', path: home })
  startNextTaskIn('team-1', home, 'Loja', id)
  startNextTaskIn('team-1', null)
  assert.equal(nextTaskProjectId('team-1'), undefined)
})
