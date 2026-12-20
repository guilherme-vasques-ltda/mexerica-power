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
  assert.deepEqual(carryFilesPlan(null, true), { carry: false, withoutFiles: false })
  assert.deepEqual(carryFilesPlan(base, true), { carry: false, withoutFiles: false })
})

test('files that cannot be read stay behind; no files at all moves without a notice', () => {
  for (const unavailable of ['unsupported', 'offline'] as const) {
    assert.deepEqual(carryFilesPlan({ ...base, files: { unavailable } }, true), {
      carry: false,
      withoutFiles: true,
      notice: 'Only the conversation moves; its files do not go along.',
    })
  }
  assert.deepEqual(carryFilesPlan({ ...base, files: { count: 0, bytes: 0 } }, true), {
    carry: false,
    withoutFiles: false,
  })
})

test('files over the limit explain the reason and keep the closing sentence', () => {
  for (const overLimit of ['files', 'total'] as const) {
    const plan = carryFilesPlan(
      {
        ...base,
        files: { count: 620, bytes: 240_000_000, overLimit },
        filesDestination: 'ok',
      },
      true,
    )

    assert.equal(plan.carry, false)
    assert.equal(plan.withoutFiles, true)
    assert.equal(
      plan.notice,
      'This conversation has 620 files (240 MB), over the limit of 500 files or 200 MB. Only the conversation moves; its files do not go along.',
    )
  }

  const single = carryFilesPlan(
    {
      ...base,
      files: { count: 1, bytes: 30_000_000, overLimit: 'file_size' },
      filesDestination: 'ok',
    },
    true,
  )

  assert.equal(single.withoutFiles, true)
  assert.equal(
    single.notice,
    'A file in this conversation is larger than 25 MB, the limit per file. Only the conversation moves; its files do not go along.',
  )

  const path = carryFilesPlan(
    {
      ...base,
      files: { count: 1, bytes: 1_000_000, overLimit: 'path' },
      filesDestination: 'ok',
    },
    true,
  )

  assert.equal(path.withoutFiles, true)
  assert.equal(
    path.notice,
    'A file in this conversation cannot be moved. Only the conversation moves; its files do not go along.',
  )
})

test('with the setting off, files stay and the notice says so', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 2, bytes: 3_400_000 }, filesDestination: 'ok' },
    false,
  )

  assert.equal(plan.carry, false)
  assert.equal(plan.withoutFiles, true)
  assert.equal(plan.notice, 'Only the conversation moves; its files do not go along.')
})

test('an outdated destination keeps the conversation moving without its files', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 2, bytes: 3_400_000 }, filesDestination: 'unsupported' },
    true,
  )

  assert.equal(plan.carry, false)
  assert.equal(plan.withoutFiles, true)
  assert.equal(
    plan.notice,
    "Update the Mexerica app on Mac Studio do escritório to move this conversation's files. Only the conversation moves; its files do not go along.",
  )
})

test('with the setting on and a ready destination, the files go with their size and count', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 2, bytes: 3_400_000 }, filesDestination: 'ok' },
    true,
  )

  assert.equal(plan.carry, true)
  assert.equal(plan.withoutFiles, false)
  assert.equal(plan.notice, '2 files (3.4 MB) from this conversation go along.')
})

test('one file reads in the singular', () => {
  const plan = carryFilesPlan(
    { ...base, files: { count: 1, bytes: 1_000_000 }, filesDestination: 'ok' },
    true,
  )

  assert.equal(plan.carry, true)
  assert.equal(plan.notice, '1 file (1 MB) from this conversation goes along.')
})

const atlasError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'server raw text' })}`)

test('the file error codes read as what stayed and what to do, never the raw code', () => {
  const cases: [string, RegExp][] = [
    [
      'conversation_files_over_limit',
      /This conversation's files are over the limit to move\. Only the conversation moves; its files do not go along\.$/,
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

test('the end toast names the computer with a short title and a next step', () => {
  const target = { label: 'Mac Studio do escritório' }

  assert.equal(
    carriedFilesToast({ status: 'importing', count: 2, delivered: 0 }, target),
    undefined,
  )
  assert.deepEqual(carriedFilesToast({ status: 'done', count: 2, delivered: 2 }, target), {
    type: 'success',
    retry: false,
    title: '2 files reached Mac Studio do escritório',
  })
  assert.deepEqual(carriedFilesToast({ status: 'done', count: 1, delivered: 1 }, target), {
    type: 'success',
    retry: false,
    title: '1 file reached Mac Studio do escritório',
  })
  assert.deepEqual(carriedFilesToast({ status: 'partial', count: 2, delivered: 1 }, target), {
    type: 'error',
    retry: true,
    title: 'Only 1 of 2 files reached Mac Studio do escritório',
    description: 'Try again. If it keeps failing, move the conversation again.',
  })
  assert.deepEqual(carriedFilesToast({ status: 'failed', count: 2, delivered: 0 }, target), {
    type: 'error',
    retry: true,
    title: 'The files did not reach Mac Studio do escritório',
    description: 'The conversation already moved. Try again.',
  })
  assert.deepEqual(carriedFilesToast({ status: 'expired', count: 2, delivered: 0 }, target), {
    type: 'error',
    retry: false,
    title: 'The files did not reach Mac Studio do escritório',
    description: 'The conversation already moved, but its files did not go along.',
  })
})
