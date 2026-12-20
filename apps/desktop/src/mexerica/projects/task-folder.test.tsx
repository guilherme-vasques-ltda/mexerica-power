import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

const opened: string[] = []
const messages: string[] = []
let answer: { ok: true; value: unknown } | { ok: false; status: number; message: string } = {
  ok: true,
  value: '/home/ana/code/loja',
}
const asked: unknown[] = []

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) Reflect.set(globalThis, key, Reflect.get(dom, key))
Object.assign(globalThis, { window: dom, navigator: dom.navigator })
Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: unknown) => {
      asked.push(op)

      return answer
    },
  },
})
mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (text: string) => messages.push(text),
    apiError: (text: string) => messages.push(text),
  },
}))

const { projectFolderForTask } = await import('./task-folder')
const project = { id: '00000000-0000-4000-8000-000000000001', folder: 'Mexerica/loja' }

afterEach(() => {
  opened.length = 0
  messages.length = 0
  asked.length = 0
})

test('a task works where this computer keeps the project', async () => {
  assert.equal(await projectFolderForTask('team-a', project), '/home/ana/code/loja')
  assert.deepEqual(asked, [{ kind: 'localFolder', folder: 'Mexerica/loja', projectId: project.id }])
  assert.deepEqual(messages, [])
})

test('a chosen folder that moved starts nothing and opens the project to choose it again', async () => {
  answer = { ok: false, status: 409, message: 'moved' }
  assert.equal(await projectFolderForTask('team-a', project), null)
  assert.deepEqual(messages, ['This project’s folder moved on this computer. Choose it again.'])
  assert.deepEqual(opened, [`/teams/team-a/projects/settings/${project.id}`])
})

test('any other failure says the project could not open, and goes nowhere', async () => {
  answer = { ok: false, status: 0, message: 'down' }
  assert.equal(await projectFolderForTask('team-a', project), null)
  assert.deepEqual(messages, ['Could not open the project'])
  assert.deepEqual(opened, [])
})
