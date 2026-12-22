// What one mail server can make this one hold in memory: a local server that never stops talking.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import tls from 'node:tls'

import { sealFor } from './accounts'
import { createImapPool } from './imap-pool'
import { HOST, PASSWORD, USER, certificate } from './test-servers'

import type { ImapRow } from './accounts'
import type { MailDial } from './network'
import type { AddressInfo, Server, Socket } from 'node:net'

const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const savedKey = process.env[KEY]
const MB = 1024 * 1024
/** The server gives up by itself here, so a missing limit fails the test instead of the machine. */
const STOP = 160 * MB
const scope = { teamId: 'team', userId: 'ana' }
const pair = certificate()

type Talk = { at: 'greeting' | 'LIST'; first: string; again: string }

let server: Server | undefined
let sent = 0

beforeAll(() => {
  process.env[KEY] = 'a'.repeat(64)
})
afterAll(() => {
  if (savedKey === undefined) delete process.env[KEY]
  else process.env[KEY] = savedKey
})

function flood(socket: Socket, { first, again }: Talk) {
  const piece = Buffer.from(again.repeat(Math.ceil((64 * 1024) / again.length)))
  const more = () => {
    while (!socket.destroyed && sent < STOP) {
      sent += piece.length
      if (!socket.write(piece)) return
    }
    if (sent >= STOP) socket.destroy()
  }

  socket.on('drain', more)
  socket.write(first)
  more()
}

async function start(talk: Talk): Promise<MailDial> {
  sent = 0
  server = tls.createServer(pair, (socket) => {
    socket.on('error', () => {})
    if (talk.at === 'greeting') {
      flood(socket, talk)

      return
    }
    socket.write('* OK ready\r\n')
    socket.on('data', (chunk) => {
      for (const line of chunk.toString('latin1').split('\r\n').filter(Boolean)) {
        const [tag = '', command = ''] = line.split(' ')

        if (command === 'CAPABILITY') socket.write('* CAPABILITY IMAP4rev1\r\n')
        // The first list, right after the sign-in, asks only for the separator.
        if (command === 'LIST' && line.endsWith('""'))
          socket.write('* LIST (\\Noselect) "/" ""\r\n')
        else if (command === 'LIST') {
          flood(socket, talk)

          return
        }
        socket.write(`${tag} OK done\r\n`)
      }
    })
  })
  await new Promise<void>((resolve) => {
    server!.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo

  return async () => ({
    address: '127.0.0.1',
    port,
    secure: true,
    tls: { servername: HOST, ca: pair.cert },
  })
}

const row = (): ImapRow => ({
  _id: 'account',
  teamId: scope.teamId,
  ownerUserId: scope.userId,
  provider: 'imap',
  address: USER,
  username: USER,
  displayName: '',
  color: 'blue',
  status: 'connected',
  revision: 1,
  createdAt: new Date(),
  imap: { host: HOST, port: 993, security: 'tls' },
  smtp: { host: HOST, port: 465, security: 'tls' },
  secret: sealFor(scope, 'account', PASSWORD),
})

const TALKS: [string, Talk, number][] = [
  ['a first line that never ends', { at: 'greeting', first: '* OK ', again: 'a' }, 24],
  [
    'one huge piece before the sign-in',
    { at: 'greeting', first: '* OK {1000000000}\r\n', again: 'a' },
    24,
  ],
  [
    'many short answers before the sign-in',
    { at: 'greeting', first: '', again: '* OK still here\r\n' },
    24,
  ],
  [
    'an endless list of folders',
    { at: 'LIST', first: '', again: '* LIST (\\HasNoChildren) "/" "folder"\r\n' },
    24,
  ],
  ['a folder name that never ends', { at: 'LIST', first: '* LIST () "/" "', again: 'a' }, 24],
]

for (const [name, talk, most] of TALKS)
  test(`${name} is cut short`, async () => {
    const pool = createImapPool(await start(talk))

    try {
      const code = await pool
        .use(row(), new AbortController().signal, (client) => client.list())
        .then(
          () => 'ok',
          (error: { code?: string }) => error.code,
        )

      expect(code).toBe('mail_unreachable')
      expect(sent / MB).toBeLessThan(most)
    } finally {
      pool.drop('account')
      server?.close()
    }
  }, 60_000)
