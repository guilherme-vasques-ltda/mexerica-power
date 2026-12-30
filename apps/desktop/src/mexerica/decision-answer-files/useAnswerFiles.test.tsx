import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { setStorageAccount } from '../../app/accountStorage'
import { dropUnsent } from '../../views/inbox/unsentAnswers'

import type { AnswerFiles, AnswerFilesPlace } from './useAnswerFiles'
import type { AttachmentReference, AttachmentUpload } from '../files/attachment-upload'

const dom = new Window()
const canceled: string[] = []
const notices: string[] = []
let paths: string[] = []
let upload = readyUpload
let userId = 'owner'
let picker = async () => paths
const team = 'team'
const place: AnswerFilesPlace = {
  teamId: team,
  sessionId: 'conversation',
  requestId: 'questions',
  revision: 0,
}

function readyUpload(request: AttachmentUpload): Promise<AttachmentReference> {
  return Promise.resolve({
    groupId: `reference-${request.answer?.index}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    files: [],
  })
}

Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(dom, {
  api: {
    mexericaAttachmentScope: async () => 'scope',
    mexericaUploadAttachment: (request: AttachmentUpload) => upload(request),
    mexericaCancelAttachment: async (id: string) => {
      canceled.push(id)
    },
    onMexericaAttachmentProgress: () => () => {},
  },
})
const realApi = { ...(await import('../../api')) }

mock.module('../../api', () => ({
  ...realApi,
  api: { ...realApi.api, selectLocalFile: () => picker() },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: userId }) }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => {}, info: (message: string) => notices.push(message) },
}))

const { createRoot } = await import('react-dom/client')
const { useAnswerFiles } = await import('./useAnswerFiles')

const mount = async (scope = place) => {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  let result: AnswerFiles | undefined

  function Test({ scope }: { scope?: AnswerFilesPlace }) {
    result = useAnswerFiles(scope)

    return null
  }

  const render = (scope?: AnswerFilesPlace) => act(async () => root.render(<Test scope={scope} />))

  await render(scope)

  return { value: () => result!, render, close: () => act(async () => root.unmount()) }
}

const append = (view: Awaited<ReturnType<typeof mount>>, index: number, path: string) =>
  act(async () => {
    paths = [path]
    await view.value().choose(index)
  })

const questions = [0, 1].map(() => ({
  question: 'Select an image',
  options: [],
  multiSelect: false,
}))
const states = [0, 1].map(() => ({ picked: [], other: true, words: '' }))
const answer = (view: Awaited<ReturnType<typeof mount>>) =>
  view.value().withFiles({ text: '' }, states, questions)

test('keeps the files that fit and reports the limit across questions', async () => {
  const view = await mount({ ...place, requestId: 'file-limit' })

  try {
    await act(async () => {
      paths = Array.from({ length: 19 }, (_, index) => `photo-${index}.png`)
      await view.value().choose(0)
    })
    await act(async () => {
      paths = ['fits.png', 'extra.png']
      await view.value().choose(1)
    })
    assert.equal(view.value().files.length, 20)
    assert.equal(view.value().files[19]?.path, 'fits.png')
    assert.deepEqual(notices, ['A reply can have up to 20 files.'])
  } finally {
    await view.close()
    dropUnsent('file-limit')
  }
})

test('restores a ready attachment before sending, retries the interrupted attachment only', async () => {
  let resolveOld: (() => void) | undefined
  const first = await mount()

  await append(first, 0, 'logo.png')
  upload = (request) =>
    new Promise<AttachmentReference>((resolve) => {
      resolveOld = () => void readyUpload(request).then(resolve)
    })
  await append(first, 1, 'photo.png')
  const interrupted = first.value().files[1]!.transferId

  assert.deepEqual(
    first.value().files.map(({ state }) => state),
    ['ready', 'uploading'],
  )
  await first.render(undefined)
  assert.ok(canceled.includes(interrupted))
  upload = readyUpload
  await first.render(place)
  const next = first

  try {
    assert.equal(next.value().files.length, 2)
    assert.deepEqual(
      next.value().files.map(({ state }) => state),
      ['ready', 'failed'],
    )
    assert.equal(next.value().isAnswered(0), true)
    assert.equal(next.value().missing(1), true)
    assert.equal(answer(next), undefined)
    await act(async () => resolveOld!())
    assert.equal(next.value().files[1]?.state, 'failed')
    await act(async () => next.value().retry(next.value().files[1]!))
    assert.deepEqual(answer(next), {
      questions: [{ attachments: ['reference-0'] }, { attachments: ['reference-1'] }],
    })
  } finally {
    await next.close()
    dropUnsent(place.requestId)
  }
})

test('files stay with their request, revision and account, and clear when answered', async () => {
  setStorageAccount('owner@fixture')
  const first = await mount()

  await append(first, 0, 'private.png')
  await first.close()

  const elsewhere = await mount({ ...place, sessionId: 'another' })

  assert.deepEqual(elsewhere.value().files, [])
  await elsewhere.close()

  const revised = await mount({ ...place, revision: 1 })

  assert.deepEqual(revised.value().files, [])
  await append(revised, 0, 'revised.png')
  await revised.close()

  const old = await mount()

  assert.deepEqual(old.value().files, [])
  await old.close()
  const latest = await mount({ ...place, revision: 1 })

  assert.equal(latest.value().files[0]?.name, 'revised.png')
  await latest.close()

  const second = await mount()

  await append(second, 0, 'another.png')
  await second.close()
  dropUnsent(place.requestId)

  const done = await mount()

  assert.deepEqual(done.value().files, [])
  await append(done, 0, 'remaining.png')
  await done.close()
  userId = 'other'
  setStorageAccount('other@fixture')
  const other = await mount()

  assert.deepEqual(other.value().files, [])
  await other.close()
  setStorageAccount(null)
  userId = 'owner'
})

test('a saved file with an expired reference must be replaced before sending', async () => {
  const scope = { ...place, requestId: 'expired-file' }

  upload = async (request) => ({
    ...(await readyUpload(request)),
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  })
  const first = await mount(scope)

  await append(first, 0, 'expired.png')
  await first.close()
  const next = await mount(scope)

  try {
    const expired = next.value().files[0]!

    assert.equal(next.value().expired(expired), true)
    assert.equal(next.value().missing(0), true)
    assert.equal(answer(next), undefined)
    upload = readyUpload
    await act(async () => next.value().retry(expired))
    assert.equal(next.value().isAnswered(0), true)
  } finally {
    upload = readyUpload
    await next.close()
    dropUnsent(scope.requestId)
  }
})

test('a file selection that ends after leaving the question does not start an upload', async () => {
  let finish: (paths: string[]) => void = () => {}
  let uploads = 0

  picker = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  const scope = { ...place, requestId: 'late-picker' }

  upload = (request) => {
    uploads++

    return readyUpload(request)
  }
  const first = await mount(scope)
  let choose: Promise<void> | undefined

  try {
    await act(async () => {
      choose = first.value().choose(0)
    })
    await first.close()
    finish(['selected-after-leaving.png'])
    await choose
    assert.equal(uploads, 0)
  } finally {
    picker = async () => paths
    upload = readyUpload
    dropUnsent(scope.requestId)
  }
})
