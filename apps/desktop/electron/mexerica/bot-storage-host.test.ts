import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { connectLocalStream } from '../main/local-runtime/tunnel-streams.ts'

import { BotStorageDeviceStream } from './bot-storage-device.ts'
import { botStorageHost } from './bot-storage-host.ts'

import type { LocalRuntimeTunnelStatus } from '../main/local-runtime/tunnel-protocol.ts'
import type { SocketLike, TunnelClientDeps } from '../main/local-runtime/tunnel-streams.ts'

const KEY = 'mexerica/v1/team-1/bot/space-1/file-1'
const posix = { skip: process.platform === 'win32' }
const base = { agents: {} } as unknown as LocalRuntimeTunnelStatus

function root() {
  return path.join(
    fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'bot-storage-host-'))),
    'storage',
  )
}

async function run(stream: SocketLike, messages: object[]) {
  const answers: Record<string, unknown>[] = []

  await new Promise<void>((resolve) => {
    stream.addEventListener('message', ({ data }) => {
      answers.push(JSON.parse(String(data)) as Record<string, unknown>)
    })
    stream.addEventListener('close', () => resolve())
    stream.addEventListener('open', () => {
      for (const message of messages) stream.send(JSON.stringify(message))
    })
  })

  return answers
}

test('announces the storage stream and keeps the rest of the status', () => {
  const host = botStorageHost(() => ({ ...base, autoInstall: true }) as LocalRuntimeTunnelStatus)

  assert.deepEqual(host.status(), {
    ...base,
    autoInstall: true,
    botStorageDevice: true,
    botStorageDocuments: true,
  })
})

test('the tunnel serves the storage stream from the host under its root', posix, async () => {
  const at = root()
  const host = botStorageHost(() => base, at)
  const deps = { connectStorage: host.connectStorage } as unknown as TunnelClientDeps
  const connect = () => connectLocalStream(deps, 'storage') as SocketLike
  const data = Buffer.from('hello').toString('base64')

  assert.ok(connect() instanceof BotStorageDeviceStream)
  assert.deepEqual(
    await run(connect(), [
      { op: 'write', key: KEY, size: 5 },
      { op: 'piece', data },
      { op: 'end' },
    ]),
    [{ ok: true, size: 5 }],
  )
  assert.equal(fs.readFileSync(path.join(at, 'space-1', 'file-1'), 'utf8'), 'hello')
  assert.deepEqual(await run(connect(), [{ op: 'read', key: KEY, max: 10 }]), [
    { size: 5 },
    { data },
    { end: true },
  ])
})
