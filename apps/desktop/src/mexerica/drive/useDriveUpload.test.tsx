import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'

import { atlasError } from '../../api/errors'

import type { DriveOperation, DriveResponse } from './contract'
import type { DriveUpload } from './useDriveUpload'

const dom = new Window({ url: 'http://localhost/' })

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
const reported: string[] = []

mock.module('../../lib/analytics', () => ({
  trackError: (report: unknown) => reported.push(JSON.stringify(report)),
}))

/** What the main process answers for a file, by name; anything else is stored. */
let answers: Record<string, DriveResponse>
let asked: string[]
let stored: string[]
let hold: Promise<void> | undefined

Object.assign(dom, {
  api: {
    mexericaDrive: async (team: string, op: DriveOperation): Promise<DriveResponse> => {
      assert.ok(op.kind === 'upload')
      asked.push(op.name)
      await hold
      const refused = answers[op.name] ?? answers['*']

      if (refused) return refused
      stored.push([op.userId, team, op.target.scope, op.folder, op.name].join('/'))

      return { ok: true, value: true }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { ToastProvider } = await import('../../components/ui/ToastProvider')
const { toastManager } = await import('../../components/ui/toast')
const { queryClient } = await import('../../lib/query/client')
const { useDriveUpload } = await import('./useDriveUpload')

const offline: DriveResponse = { ok: false, status: 0, message: 'Drive unavailable' }
const refusal = (status: number, message: string, code: string): DriveResponse => ({
  ok: false,
  status,
  message: atlasError({ message, code }).message,
})
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot>
let upload: DriveUpload
let refreshed: string[]

type PlaceProps = { teamId: string; userId: string; scope: 'personal' | 'team'; folder: string }

function Place({ onReady, ...place }: PlaceProps & { onReady: (ready: DriveUpload) => void }) {
  const ready = useDriveUpload({ ...place, target: { scope: place.scope } })

  useEffect(() => onReady(ready))

  return null
}

const show = (place?: PlaceProps) =>
  act(async () =>
    root.render(
      <ToastProvider>
        {place && (
          <Place
            {...place}
            onReady={(ready) => {
              upload = ready
            }}
          />
        )}
      </ToastProvider>,
    ),
  )
const trips: PlaceProps = { teamId: 'team', userId: 'ana', scope: 'team', folder: 'Trips' }
const settled = async (run: () => void) =>
  act(async () => {
    run()
    await new Promise((done) => setTimeout(done, 30))
  })
const file = (name: string) => new File([name], name)
const drop = (...names: string[]) => settled(() => upload.send(names.map(file)))
const buttons = (label: string) =>
  [...dom.document.querySelectorAll('button')].filter((b) => b.textContent === label)
const retries = () => buttons('Try again')
const press = (...pressed: ReturnType<typeof retries>) =>
  settled(() => {
    for (const button of pressed) button.click()
  })
const page = () => dom.document.body.textContent
const inTrips = (...names: string[]) => names.map((name) => `ana/team/team/Trips/${name}`)

beforeEach(async () => {
  answers = {}
  asked = []
  stored = []
  refreshed = []
  reported.length = 0
  hold = undefined
  queryClient.invalidateQueries = async ({ queryKey } = {}) => {
    refreshed.push(JSON.stringify(queryKey))
  }
  root = createRoot(container as unknown as HTMLElement)
  await show(trips)
})

afterEach(async () => {
  await settled(() => toastManager.close())
  await act(async () => root.unmount())
})

test('with no answer it stops, names what did not go, and sends only that, once', async () => {
  answers = { 'b.txt': offline }
  await drop('a.txt', 'b.txt', 'c.txt')
  assert.deepEqual(asked, ['a.txt', 'b.txt'])
  assert.deepEqual(stored, inTrips('a.txt'))
  assert.match(page(), /Upload failed.*b\.txt, c\.txt: Check your connection and try again\./)
  // What did go is in the list at once.
  assert.deepEqual(refreshed, ['["team","team","drive","ana","files",{"scope":"team"},"Trips"]'])

  // Still nothing, then back.
  answers = { '*': offline }
  await press(retries()[0]!)
  assert.equal(retries().length, 1)
  answers = {}
  const [button] = retries()

  await press(button!, button!)
  assert.deepEqual(stored.sort(), inTrips('a.txt', 'b.txt', 'c.txt'))
  assert.equal(retries().length, 0)
})

test('trying again sends to the first team, place and folder, wherever the person is', async () => {
  answers = { '*': offline }
  await drop('a.txt')
  await show({ ...trips, teamId: 'other', scope: 'personal', folder: 'Work' })
  answers = {}
  await press(retries()[0]!)
  answers = { '*': offline }
  await show(trips)
  await drop('b.txt')
  // Drive is closed: another Bot or page is open.
  await show()
  answers = {}
  await press(retries()[0]!)
  assert.deepEqual(stored, inTrips('a.txt', 'b.txt'))
})

for (const gone of ['AccountChangedError: The account changed. Try again.', 'Error: Not signed in'])
  test(`nothing else goes, is said or is offered after "${gone}"`, async () => {
    answers = {
      'a.txt': refusal(413, 'This file is too large', 'storage_file_too_large'),
      'b.txt': { ok: false, status: 0, message: gone },
    }
    await drop('a.txt', 'b.txt', 'c.txt')
    assert.deepEqual(asked, ['a.txt', 'b.txt'])
    assert.doesNotMatch(page(), /\.txt/)
    assert.equal(retries().length, 0)
  })

test('a file goes out as who chose it, never as who is there when it is sent again', async () => {
  answers = { '*': offline }
  await drop('a.txt')
  await show({ ...trips, userId: 'bia' })
  answers = {}
  await press(retries()[0]!)
  assert.deepEqual(stored, inTrips('a.txt'))
})

test('without access any more, the reason of the server shows', async () => {
  answers = { '*': refusal(403, 'You cannot write here', 'storage_read_only') }
  await drop('a.txt', 'b.txt')
  assert.match(page(), /Upload failed.*a\.txt, b\.txt: You do not have permission to change/)
})

test('a file that can never go does not hold back the others, nor loop', async () => {
  const big = file('big.zip')
  const deleted = file('deleted.txt')

  Object.defineProperty(big, 'size', { value: 100 * 1024 * 1024 + 1 })
  deleted.arrayBuffer = () => Promise.reject(new Error('NotFoundError'))
  await settled(() => upload.send([big, deleted, file('a.txt')]))
  assert.deepEqual(asked, ['a.txt'])
  assert.deepEqual(stored, inTrips('a.txt'))
  assert.match(page(), /big\.zip: Choose a file up to 100 MiB\. · deleted\.txt/)
  assert.doesNotMatch(page(), /NotFoundError/)

  // Only the one that may go is sent again: one press, one try.
  await press(retries()[0]!)
  assert.match(page(), /Could not upload the file.*deleted\.txt/)
  assert.doesNotMatch(page(), /big\.zip/)
  assert.deepEqual(asked, ['a.txt'])
  await settled(() => toastManager.close())

  // Too large alone: why, and nothing to press.
  await settled(() => upload.send([big]))
  assert.match(page(), /big\.zip: Choose a file up to 100 MiB\./)
  assert.equal(retries().length, 0)
})

test('a file that always cuts the connection is tried after the ones that never were', async () => {
  answers = { 'bad.mov': offline }
  await drop('bad.mov', 'a.txt', 'b.txt')
  assert.deepEqual(stored, [])
  await press(retries()[0]!)
  assert.deepEqual(stored, inTrips('a.txt', 'b.txt'))
  assert.match(page(), /Could not upload the file.*bad\.mov/)
})

test('two failed drops keep two notices, each with its own files', async () => {
  answers = { '*': offline }
  await drop('a.txt')
  await drop('a.txt')
  await show({ ...trips, folder: 'Work' })
  await drop('a.txt')
  assert.equal(retries().length, 3)
  answers = {}
  await press(...retries())
  assert.deepEqual(stored.sort(), [...inTrips('a.txt', 'a.txt'), 'ana/team/team/Work/a.txt'])
})

test('files dropped during an upload go after it, to the folder they were dropped on', async () => {
  const first = Promise.withResolvers<void>()

  hold = first.promise
  await drop('a.txt', 'b.txt')
  assert.equal(upload.uploading, true)
  await show({ ...trips, folder: 'Work' })
  await drop('c.txt')
  assert.deepEqual(asked, ['a.txt'])
  await settled(first.resolve)
  assert.deepEqual(stored, [...inTrips('a.txt', 'b.txt'), 'ana/team/team/Work/c.txt'])
  assert.equal(upload.uploading, false)
})

test('a refusal and no answer in one drop are each said of their own files', async () => {
  answers = {
    'a.txt': refusal(413, 'This file is too large', 'storage_file_too_large'),
    'b.txt': offline,
  }
  await drop('a.txt', 'b.txt', 'c.txt')
  assert.match(
    page(),
    /a\.txt: File is too large · b\.txt \+1 more: Check your connection and try again\./,
  )
})

test('fifty files that did not go fit in one line, and their names are never reported', async () => {
  const names = Array.from({ length: 50 }, (_, i) => `secret plan number ${i} for the year.txt`)

  answers = { '*': offline }
  await drop(...names)
  assert.match(
    page(),
    /Upload failed(secret plan nu… the year\.txt(, )?){3} \+47 more: Check your connection/,
  )
  assert.equal(reported.length, 1)
  assert.doesNotMatch(reported.join(), /secret/)
  answers = {}
  await press(retries()[0]!)
  assert.equal(new Set(stored).size, 50)
  assert.equal(stored.length, 50)
  assert.match(page(), /50 files uploaded/)
})
