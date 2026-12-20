import assert from 'node:assert/strict'
import test from 'node:test'

import { carriedFilesToast, carryFilesPlan, fileMoveFailure } from './files.ts'

import type { CarryFilesCheck } from './files.ts'

const base: CarryFilesCheck = {
  computer: null,
  losing: [],
  canGrant: false,
  label: 'Mac Studio do escritório',
}

test('an old server or a project conversation keeps the move exactly as it was', () => {
  assert.deepEqual(carryFilesPlan(null, true), { carry: false })
  assert.deepEqual(carryFilesPlan(base, true), { carry: false })
})

test('files that cannot be read, or no files at all, move without a notice', () => {
  for (const unavailable of ['unsupported', 'offline'] as const) {
    assert.deepEqual(carryFilesPlan({ ...base, files: { unavailable } }, true), {
      carry: false,
      notice: "This conversation's files stay on this computer.",
    })
  }
  assert.deepEqual(carryFilesPlan({ ...base, files: { count: 0, bytes: 0 } }, true), {
    carry: false,
  })
})

test('files over the limit stay behind and the notice says the limit', () => {
  for (const overLimit of ['files', 'file_size', 'total', 'path'] as const) {
    const plan = carryFilesPlan(
      { ...base, files: { count: 0, bytes: 0, overLimit }, filesDestination: 'ok' },
      true,
    )

    assert.equal(plan.carry, false)
    assert.equal(
      plan.notice,
      "This conversation's files are larger than the limit to move (500 files or 200 MB). Only the conversation moves; the files stay on this computer.",
    )
  }
})

test('with the setting off, files stay and the notice says so', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 2, bytes: 3_400_000 }, filesDestination: 'ok' },
    false,
  )

  assert.equal(plan.carry, false)
  assert.equal(plan.notice, "This conversation's files stay on this computer.")
})

test('an outdated destination keeps the conversation moving without its files', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 2, bytes: 3_400_000 }, filesDestination: 'unsupported' },
    true,
  )

  assert.equal(plan.carry, false)
  assert.equal(
    plan.notice,
    "Update the Mexerica app on Mac Studio do escritório to move this conversation's files. Only the conversation moves for now.",
  )
})

test('with the setting on and a ready destination, the files go with their size and count', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 2, bytes: 3_400_000 }, filesDestination: 'ok' },
    true,
  )

  assert.equal(plan.carry, true)
  assert.equal(
    plan.notice,
    '2 files (3.4 MB) from this conversation go to Mac Studio do escritório.',
  )
})

test('one file reads in the singular', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 1, bytes: 1_000_000 }, filesDestination: 'ok' },
    true,
  )

  assert.equal(plan.carry, true)
  assert.equal(
    plan.notice,
    '1 file (1 MB) from this conversation goes to Mac Studio do escritório.',
  )
})

const atlasError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'server raw text' })}`)

test('the file error codes read as what stayed and what to do, never the raw code', () => {
  const cases: [string, RegExp][] = [
    [
      'conversation_files_over_limit',
      /This conversation's files are larger than the limit to move \(500 files or 200 MB\)\.$/,
    ],
    ['conversation_files_timeout', /Moving the files took too long\. Try again\.$/],
    [
      'conversation_files_unsupported',
      /Update the Mexerica app on the computer that has these files and try again\.$/,
    ],
    [
      'file_import_unsupported',
      /Update the Mexerica app on Mac Studio do escritório and try again\.$/,
    ],
    ['file_changed', /A file changed while the conversation was moving\. Try again\.$/],
  ]

  for (const [code, reason] of cases) {
    const line = fileMoveFailure(
      atlasError(code),
      { label: 'Notebook da Ana' },
      {
        label: 'Mac Studio do escritório',
      },
    )

    assert.match(line ?? '', /^The conversation stayed on Notebook da Ana\. /)
    assert.match(line ?? '', reason)
    assert.doesNotMatch(line ?? '', new RegExp(code))
    assert.doesNotMatch(line ?? '', /__ATLAS_API_ERROR__|server raw text/)
  }

  assert.equal(
    fileMoveFailure(new Error('plain transport error'), { label: 'Mac' }, { label: 'Mac 2' }),
    undefined,
  )
  assert.equal(
    fileMoveFailure(atlasError('other_code'), { label: 'Mac' }, { label: 'Mac 2' }),
    undefined,
  )
})

test('the end toast names the computer and offers a retry only when it can help', () => {
  const target = { label: 'Mac Studio do escritório' }

  assert.equal(
    carriedFilesToast({ status: 'importing', count: 2, delivered: 0 }, target),
    undefined,
  )
  assert.deepEqual(carriedFilesToast({ status: 'done', count: 2, delivered: 2 }, target), {
    type: 'success',
    retry: false,
    text: '2 files copied to Mac Studio do escritório.',
  })
  assert.deepEqual(carriedFilesToast({ status: 'done', count: 1, delivered: 1 }, target), {
    type: 'success',
    retry: false,
    text: '1 file copied to Mac Studio do escritório.',
  })
  assert.deepEqual(carriedFilesToast({ status: 'partial', count: 2, delivered: 1 }, target), {
    type: 'error',
    retry: true,
    text: '1 of 2 files copied to Mac Studio do escritório. Some could not be verified.',
  })
  assert.deepEqual(carriedFilesToast({ status: 'failed', count: 2, delivered: 0 }, target), {
    type: 'error',
    retry: true,
    text: 'The files could not be copied to Mac Studio do escritório. The conversation already moved; its files stay on the previous computer.',
  })
  assert.deepEqual(carriedFilesToast({ status: 'expired', count: 2, delivered: 0 }, target), {
    type: 'error',
    retry: false,
    text: 'The files could not be copied to Mac Studio do escritório. The conversation already moved; its files stay on the previous computer.',
  })
})
