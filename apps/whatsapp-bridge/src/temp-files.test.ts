// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'bun:test'

import { dropLeftFiles, useOwnTempDir } from './temp-files'

const before = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP }

afterEach(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

test('the library writes to our own folder, and only files left behind are removed', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'wa-temp-')), 'tmp')

  await useOwnTempDir(dir)
  expect(tmpdir()).toBe(dir)
  const old = Date.now() / 1000 - 11 * 60

  writeFileSync(join(dir, 'left'), 'x')
  utimesSync(join(dir, 'left'), old, old)
  writeFileSync(join(dir, 'sending'), 'x')
  await dropLeftFiles(dir)
  expect(readdirSync(dir)).toEqual(['sending'])
  await dropLeftFiles(join(dir, 'missing'))
})
