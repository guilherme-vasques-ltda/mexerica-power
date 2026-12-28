// A project change that failed without words of the server says why, once, through the real main-side
// request, the real clients and the real toast; one that outlived its account stays quiet.
import assert from 'node:assert/strict'

import { afterAll, afterEach, mock, spyOn, test } from 'bun:test'

import type { AnyProjectOperation } from '../../../shared/mexerica/project-folders'

mock.module('electron', () => ({
  app: { getPath: () => '/nowhere', isPackaged: false, on: () => 0 },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: {},
  ipcMain: {},
  net: {},
  safeStorage: {},
  shell: {},
}))

const { authSession } = await import('../../../electron/auth-session.ts')
const { runProjects } = await import('../../../electron/mexerica/projects.ts')
let answer: () => Response = () => new Response()
const server = Bun.serve({ port: 0, fetch: () => answer() })
const closed = Bun.serve({ port: 0, fetch: () => new Response() })
const nobody = closed.url.origin

await closed.stop(true)
afterAll(() => server.stop(true))
afterEach(() => mock.restore())

const { isAccountGone } = await import('../../api/errors.ts')
const { toast, toastManager } = await import('../../components/ui/toast')
const { retryRead } = await import('../../lib/query/client')
const { addNote, deleteGroup, listNotes, updateProject } = await import('./client')
const { cloneRepository } = await import('./folders-client')
const { projectSaveFailed } = await import('./save-error')
const { updateDeliverable } = await import('../projects-area/deliverables/client')
const { downloadDeliverablesZip } = await import('../projects-area/deliverables/downloadZip')
const { reportDeliverableError } = await import('../projects-area/deliverables/report')
const { removeWorkflow } = await import('../projects-area/workflows/client')
const { notifyWorkflowError } = await import('../projects-area/workflows/errors')
const shown: string[] = []

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    api: {
      mexericaProjects: async (team: string, op: AnyProjectOperation) =>
        structuredClone(await runProjects(team, op)),
      mexericaSaveDeliverablesZip: () =>
        Promise.reject(
          new Error("Error invoking remote method 'x': Error: ENOSPC, write '/a.zip'"),
        ),
    },
  },
})

toastManager.add = (options) => {
  shown.push(`${String(options.title)} / ${String(options.description)}`)

  return ''
}

const team = 'a'.repeat(24)
const id = '00000000-0000-4000-8000-000000000001'
const draft = { name: 'A', repos: [], instructions: '', visibility: 'team' as const, memberIds: [] }
const changes: [string, () => Promise<unknown>, (error: unknown) => void][] = [
  ['Could not save the project', () => updateProject(team, id, 1, draft), projectSaveFailed],
  ...(
    [
      ['Could not save the note', () => addNote(team, id, { kind: 'note', text: 'x' })],
      ['Could not delete the group', () => deleteGroup(team, id, id)],
    ] as const
  ).map(
    ([title, run]) =>
      [title, run, (error: unknown) => void toast.apiError(title, error)] as [
        string,
        () => Promise<unknown>,
        (error: unknown) => void,
      ],
  ),
  [
    'Could not save the deliverable',
    () => updateDeliverable(team, id, id, 1, { title: 'x' }),
    (error) => reportDeliverableError(error, 'Could not save the deliverable', () => assert.fail()),
  ],
  [
    'Could not remove the workflow',
    () => removeWorkflow(team, id, 'c'.repeat(24)),
    (error) => notifyWorkflowError(error, 'Could not remove the workflow'),
  ],
]

/** What each change shows on screen when it fails on this server. */
async function told(api: string) {
  shown.length = 0
  for (const [, run, fail] of changes) {
    authSession.use(api, crypto.randomUUID(), 'me')
    await run().then(() => assert.fail('the change cannot go through'), fail)
  }

  return [...shown]
}
const withReason = (reason: string) => changes.map(([title]) => `${title} / ${reason}`)

test('with no connection, or a proxy answering for a stopped server, each change says so once', async () => {
  const reason = 'Check your connection and try again.'

  assert.deepEqual(await told(nobody), withReason(reason))
  answer = () => new Response('<html>Bad gateway</html>', { status: 502 })
  assert.deepEqual(await told(server.url.origin), withReason(reason))
})

test('a failure that is no lost connection says so too, with no detail of it', async () => {
  answer = () => new Response('<html>Welcome</html>')
  assert.deepEqual(await told(server.url.origin), withReason('Something went wrong. Try again.'))
  shown.length = 0
  await downloadDeliverablesZip({
    teamId: team,
    projectId: id,
    zipName: 'a',
    targets: [],
    mode: 'all',
  })
  assert.deepEqual(shown, ['Download failed / Something went wrong. Try again.'])
})

test('what the server answers is still what the person reads', async () => {
  answer = () =>
    Response.json({ error: { code: 'new_code', message: 'Said so.' } }, { status: 400 })
  assert.deepEqual(await told(server.url.origin), withReason('Said so.'))
})

test('an older server without the route is told as before', async () => {
  answer = () =>
    Response.json(
      { error: { code: 'route_not_found', message: 'Route POST /x not found' } },
      { status: 404 },
    )
  assert.deepEqual(await told(server.url.origin), [
    'Could not save the project / Try again in a moment.',
    'This deliverable is no longer available. / undefined',
    'This workflow is no longer available. / undefined',
  ])
})

test('a change that outlived its account, or was aborted, stays quiet', async () => {
  for (const next of ['another', null]) {
    answer = () => {
      authSession.set(next, next && 'someone')

      return Response.json({})
    }
    assert.deepEqual(await told(server.url.origin), [])
    // The clone has a text of its own for any other failure, so its error must tell this one apart.
    authSession.use(server.url.origin, crypto.randomUUID(), 'me')
    await assert.rejects(cloneRepository(team, id, 'acme/site'), isAccountGone)
  }
  await assert.rejects(cloneRepository(team, id, 'acme/site'), isAccountGone, 'signed out already')
  spyOn(globalThis, 'fetch').mockRejectedValue(
    new DOMException('This operation was aborted', 'AbortError'),
  )

  assert.deepEqual(await told(server.url.origin), [])
})

test('a read that failed is still tried once more, and never for an account that is gone', async () => {
  const again = async (api: string) => {
    authSession.use(api, crypto.randomUUID(), 'me')

    return listNotes(team, id).then(
      () => assert.fail('the read cannot go through'),
      (error: unknown) => [retryRead(0, error), retryRead(1, error)],
    )
  }

  assert.deepEqual(await again(nobody), [true, false])
  answer = () => new Response('<html>Bad gateway</html>', { status: 502 })
  assert.deepEqual(await again(server.url.origin), [true, false])
  answer = () => new Response('<html>Welcome</html>')
  assert.deepEqual(await again(server.url.origin), [true, false])
  answer = () => Response.json({ error: { code: 'forbidden', message: 'No.' } }, { status: 403 })
  assert.deepEqual(await again(server.url.origin), [false, false])
  answer = () => {
    authSession.set('another', 'someone')

    return Response.json({})
  }
  assert.deepEqual(await again(server.url.origin), [false, false])
})
