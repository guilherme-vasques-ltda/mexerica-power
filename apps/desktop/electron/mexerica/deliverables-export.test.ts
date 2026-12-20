import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { zipSync } from 'fflate'

import type { IpcMainInvokeEvent } from 'electron'

const MB = 1024 * 1024

test('the ZIP save channel lets only the dialog pick the path and checks the bytes in main', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'deliverables-zip-'))
  const asked: { defaultPath?: string; filters?: unknown }[] = []
  let answer: { canceled: boolean; filePath?: string } = { canceled: true }

  t.after(() => rm(dir, { recursive: true, force: true }))
  t.mock.module('electron', {
    namedExports: {
      BrowserWindow: { fromWebContents: () => null },
      dialog: {
        showSaveDialog: async (options: { defaultPath?: string; filters?: unknown }) => {
          asked.push(options)

          return answer
        },
      },
    },
  })
  const { deliverablesExportChannels, suggestedZipName } = await import('./deliverables-export.ts')
  const save = (name: unknown, bytes: unknown) =>
    deliverablesExportChannels['mexerica:saveDeliverablesZip'](
      {} as IpcMainInvokeEvent,
      name,
      bytes,
    )
  const zip = zipSync({ 'a.md': new TextEncoder().encode('# A') })

  const refused: [string, unknown][] = [
    ['string', 'PK\u0003\u0004'],
    ['ArrayBuffer', zip.buffer],
    ['number array', Array.from(zip)],
    ['typed array of another kind', new Uint16Array(zip.length)],
    ['empty', new Uint8Array()],
    ['not a ZIP', new TextEncoder().encode('#!/bin/sh\nrm -rf ~')],
    ['over 50 MB', Object.assign(new Uint8Array(50 * MB + 1), { 0: 0x50, 1: 0x4b, 2: 3, 3: 4 })],
  ]

  for (const [label, bytes] of refused)
    await assert.rejects(save('Loja.zip', bytes), /Invalid ZIP/u, label)
  assert.equal(asked.length, 0)

  assert.deepEqual(await save('Loja.zip', zip), { saved: false })
  assert.equal(asked.at(-1)?.defaultPath, 'Loja.zip')
  assert.deepEqual(asked.at(-1)?.filters, [{ name: 'ZIP', extensions: ['zip'] }])

  const target = join(dir, 'chosen.zip')

  answer = { canceled: false, filePath: target }
  assert.deepEqual(await save('/etc/../../root/.ssh/authorized_keys', zip), {
    saved: true,
    path: target,
  })
  assert.equal(asked.at(-1)?.defaultPath, 'etc....root.sshauthorized_keys.zip')
  assert.deepEqual(new Uint8Array(await readFile(target)), zip)

  const names: [unknown, string][] = [
    ['C:\\Windows\\win.ini', 'CWindowswin.ini.zip'],
    ['CON', '_CON.zip'],
    ['Entregáveis. . ', 'Entregáveis.zip'],
    ['a\u202Ecod.exe', 'acod.exe.zip'],
    ['', 'deliverables.zip'],
    [null, 'deliverables.zip'],
    [{ toString: () => '../x' }, 'deliverables.zip'],
    ['😀'.repeat(200), `${'😀'.repeat(62)}.zip`],
  ]

  for (const [raw, expected] of names) assert.equal(suggestedZipName(raw), expected, String(raw))
})
