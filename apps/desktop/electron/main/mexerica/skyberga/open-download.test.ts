// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { downloadOpener, readDownload } from './open-download.ts'

function rig(t: { after: (done: () => void) => void }, answer = '') {
  const folder = mkdtempSync(join(tmpdir(), 'downloads-'))
  const opened: string[] = []
  const open = downloadOpener({
    app: { getPath: () => folder },
    shell: {
      openPath: async (path) => {
        opened.push(path)

        return answer
      },
    },
  })

  t.after(() => rmSync(folder, { recursive: true, force: true }))

  return {
    folder,
    opened,
    save: (name: string, text = 'a,b\n', hoursAgo = 0) => {
      const path = join(folder, name)
      const at = Date.now() / 1000 - hoursAgo * 3600

      writeFileSync(path, text)
      utimesSync(path, at, at)

      return path
    },
    open: (name: string, path: string | null = null, bytes = 4) =>
      open({ name, bytes, path }, new AbortController().signal),
  }
}

test('opens the file Chrome says it saved, or the newest copy with its name and size', async (t) => {
  const { save, open, opened } = rig(t)
  const old = save('report.csv', 'a,b\n', 2)
  const newest = save('report (1).csv')

  save('report (2).csv', 'another size')
  save('report (final).csv')
  assert.equal(await open('report.csv'), 'opened')
  assert.equal(await open('report.csv', old), 'opened')
  assert.deepEqual(opened, [newest, old])
})

test('never opens a program, a link, a folder, an old file or one that changed', async (t) => {
  const { folder, save, open, opened } = rig(t)

  for (const name of ['setup.dmg', 'run.command', 'page.html', 'report.pdf.exe', 'macro.xlsm'])
    assert.equal(await open(name, save(name)), 'not_allowed')
  symlinkSync(save('real.pdf'), join(folder, 'link.pdf'))
  mkdirSync(join(folder, 'folder.pdf'))
  save('old.pdf', 'a,b\n', 25)
  for (const name of ['link.pdf', 'folder.pdf', 'old.pdf', 'missing.pdf'])
    assert.equal(await open(name), 'not_found')
  assert.equal(await open('real.pdf', null, 5), 'not_found')
  assert.deepEqual(opened, [])
})

test('says when no app opens it, and does nothing once the session ended', async (t) => {
  const { save, open } = rig(t, 'no app')

  save('report.pdf')
  assert.equal(await open('report.pdf'), 'failed')
  const ended = rig(t)

  ended.save('report.pdf')
  const run = downloadOpener({
    app: { getPath: () => ended.folder },
    shell: { openPath: async () => assert.fail('opened after the end') },
  })

  assert.equal(await run({ name: 'report.pdf', bytes: 4, path: null }, AbortSignal.abort()), null)
})

test('reads only a plain file name and a whole path', () => {
  const file = { name: 'a.pdf', bytes: 1, path: null }

  assert.deepEqual(readDownload(file), file)
  for (const wrong of [
    { name: '../a.pdf' },
    { name: 'x\\a.pdf' },
    { name: '' },
    { bytes: -1 },
    { path: 'a.pdf' },
    { extra: 1 },
  ])
    assert.equal(readDownload({ ...file, ...wrong }), null)
})
