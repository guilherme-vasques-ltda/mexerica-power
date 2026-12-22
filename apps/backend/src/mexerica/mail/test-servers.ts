// Local mail servers for the tests: TLS with a throwaway certificate, one fictional mailbox, no network.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import tls from 'node:tls'

import { SMTPServer } from 'smtp-server'

import type { MailDial } from './network'
import type { TestMailbox } from './test-mailbox'
import type { AddressInfo, Server, Socket } from 'node:net'

export const HOST = 'mail.example.com'
export const USER = 'ana@example.com'
export const PASSWORD = ['fictional', 'secret'].join('-')

export function certificate(host = HOST) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mail-cert-'))
  const [key, cert] = [path.join(dir, 'key.pem'), path.join(dir, 'cert.pem')]
  const made = Bun.spawnSync(
    [
      ['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2'],
      ['-keyout', key, '-out', cert, '-subj', `/CN=${host}`],
      ['-addext', `subjectAltName=DNS:${host}`],
    ].flat(),
  )

  try {
    if (!made.success) throw new Error('openssl could not make the test certificate')

    return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const listen = (server: Server | SMTPServer) =>
  new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const inner = server instanceof SMTPServer ? server.server : server

      resolve((inner.address() as AddressInfo).port)
    })
  })

/** Enough IMAP to sign in and stay connected. `silent` accepts the connection and never answers. */
async function startImap(
  pair: { key: string; cert: string },
  password: () => string,
  mailbox?: TestMailbox,
) {
  const sockets = new Set<Socket>()
  const seen: string[] = []
  const state = { silent: false }
  const server = tls.createServer(pair, (socket) => {
    let pending = ''
    let asked = false

    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
    if (state.silent) return
    socket.write('* OK ready\r\n')
    socket.on('data', (chunk) => {
      pending += chunk.toString('latin1')
      for (let end = pending.indexOf('\r\n'); end >= 0; end = pending.indexOf('\r\n')) {
        const [tag = '', name = '', ...rest] = pending.slice(0, end).split(' ')
        const command = name.toUpperCase()

        const size = Number(/\{(\d+)\}$/u.exec(pending.slice(0, end))?.[1] ?? 0)

        // A command that carries a message: ask for it, then wait until it is all here.
        if (size && !asked) {
          asked = true
          socket.write('+ go\r\n')
        }
        if (size && pending.length < end + 2 + size + 2) break
        if (size) mailbox?.keep(rest.join(' '), pending.slice(end + 2, end + 2 + size))
        asked = false
        pending = pending.slice(end + 2 + (size ? size + 2 : 0))
        seen.push(command)
        if (command === 'CAPABILITY')
          socket.write(`* CAPABILITY ${mailbox?.capabilities ?? 'IMAP4rev1'}\r\n`)
        if (mailbox && command !== 'LOGIN') {
          const answer = mailbox.answer(command, rest.join(' '))

          if (answer !== undefined) {
            socket.write(Buffer.from(`${answer}${tag} OK done\r\n`, 'latin1'))
            continue
          }
          if (command === 'SELECT' || command === 'EXAMINE') {
            socket.write(`${tag} NO [NONEXISTENT] no\r\n`)
            continue
          }
        }
        if (command === 'LIST' || command === 'LSUB')
          socket.write(`* ${command} (\\HasNoChildren) "/" INBOX\r\n`)
        if (command === 'LOGIN' && !rest.join(' ').includes(password())) {
          socket.write(`${tag} NO [AUTHENTICATIONFAILED] no\r\n`)
          continue
        }
        socket.write(`${tag} OK done\r\n`)
        if (command === 'LOGOUT') socket.end()
      }
    })
  })
  const port = await listen(server)

  return {
    port,
    seen,
    state,
    open: () => sockets.size,
    close: () => {
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}

export async function startMailServers(mailbox?: TestMailbox) {
  const pair = certificate()
  const account = { password: PASSWORD }
  const signIns: string[] = []
  const received: { to: string[]; raw: string }[] = []
  /** What the sending server does with the next messages; `taken` runs once it has one whole. */
  const sending = {
    mode: 'accept' as 'accept' | 'refuse' | 'hang up' | 'stay silent' | 'never sign in',
    taken: async () => {},
  }
  const imap = await startImap(pair, () => account.password, mailbox)
  const smtp = new SMTPServer({
    ...pair,
    secure: true,
    authMethods: ['PLAIN'],
    onAuth: (auth, _session, done) => {
      signIns.push(auth.username ?? '')
      if (sending.mode === 'never sign in') return
      if (auth.username === USER && auth.password === account.password) done(null, { user: USER })
      else done(new Error('no'))
    },
    onData: (stream, session, done) => {
      const chunks: Buffer[] = []

      stream.on('data', (chunk: Buffer) => chunks.push(chunk))
      stream.on('end', () => {
        if (sending.mode === 'refuse') {
          done(new Error('no'))

          return
        }
        received.push({
          to: session.envelope.rcptTo.map(({ address }) => address),
          raw: Buffer.concat(chunks).toString('utf8'),
        })
        void sending.taken().then(() => {
          if (sending.mode === 'hang up')
            for (const { _socket: socket } of smtp.connections as unknown as Set<{
              _socket: Socket
            }>)
              socket.destroy()
          if (sending.mode === 'accept') done()
        })
      })
    },
  })

  smtp.on('error', () => {})
  const smtpPort = await listen(smtp)
  const dialed: string[] = []
  const dial: MailDial = async (endpoint) => {
    dialed.push(`${endpoint.host}:${endpoint.port}`)

    return {
      address: '127.0.0.1',
      port: endpoint.port === 993 ? imap.port : smtpPort,
      secure: true,
      tls: { servername: endpoint.host, ca: pair.cert },
    }
  }

  return {
    pair,
    account,
    imap,
    signIns,
    received,
    sending,
    dialed,
    dial,
    close: () => {
      imap.close()
      smtp.close()
    },
  }
}

/** A plain server that records what a client says before any encryption. */
export async function startPlain(greeting: string, reply: (line: string) => string) {
  const said: string[] = []
  const server = net.createServer((socket) => {
    socket.on('error', () => {})
    socket.write(greeting)
    socket.on('data', (chunk) => {
      const line = chunk.toString('latin1')

      said.push(line)
      socket.write(reply(line))
    })
  })

  return { said, port: await listen(server), close: () => server.close() }
}
