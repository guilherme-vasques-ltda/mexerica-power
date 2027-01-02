import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const dropped: string[] = []
let dropFails = false

mock.module('../agent/http.ts', {
  namedExports: { agentAccount: () => Promise.resolve({}) },
})
mock.module('./project-folders.ts', {
  namedExports: {
    projectFolderHere: () => Promise.resolve(null),
    serverProjects: () => Promise.reject(new Error('offline')),
  },
})
mock.module('./project-folders-store.ts', {
  namedExports: { appData: () => 'data', keyFor: () => Promise.resolve({}) },
})
mock.module('./project-repos/linked.ts', {
  namedExports: { folderName: () => '', isCheckoutOf: () => Promise.resolve(false) },
})
mock.module('./project-copy-core.ts', {
  namedExports: {
    refreshCopy: () => Promise.resolve(),
    dropCopies: (_data: string, team: string, project: string) => {
      dropped.push(`${team}/${project}`)

      return dropFails ? Promise.reject(new Error('busy')) : Promise.resolve()
    },
  },
})
const { prepareProjectCopy } = await import('./project-copy.ts')

test('asking the server fails: the copy is removed, and one that stays is not read', async () => {
  assert.equal(await prepareProjectCopy('team', 'project'), true)
  assert.deepEqual(dropped, ['team/project'])

  dropFails = true
  assert.equal(await prepareProjectCopy('team', 'project'), false)
})
