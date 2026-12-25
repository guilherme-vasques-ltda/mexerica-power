#!/usr/bin/env node
// Serves a folder as download.mexerica.app/desktop/stable on this computer only, so an
// installed Desktop can be updated by its real updater before the public feeds change:
//
//   node scripts/mexerica/feed-local.mjs <folder> <port> <key.pem> <cert.pem> <log>
//
// The folder holds the feed, its .sig and the installers the feed names. The app is opened
// with --host-resolver-rules pointing the download site here, on a disposable computer or
// profile that trusts the throwaway certificate: the installed app refuses
// --ignore-certificate-errors. It still checks the feed's release signature and the
// installer's sha512, so nothing unsigned can be installed this way.
import { appendFileSync, createReadStream, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PREFIX = '/desktop/stable/'

/** The bytes a single Range header asks for, or null to send the whole file. */
export function byteRange(header, size) {
  const match = /^bytes=(\d+)-(\d*)$/u.exec(header ?? '')

  if (!match) return null
  const start = Number(match[1])
  const end = Math.min(match[2] ? Number(match[2]) : size - 1, size - 1)

  return start <= end ? { start, end } : null
}

/** Answers GET for the files directly in `folder`; anything else is a 404. */
export function feedHandler(folder, log = () => {}) {
  return (request, response) => {
    const { pathname } = new URL(request.url, 'https://localhost')
    const name = pathname.startsWith(PREFIX) ? pathname.slice(PREFIX.length) : ''
    const found = request.method === 'GET' && readdirSync(folder).includes(name)

    log(`${found ? 200 : 404} ${request.method} ${pathname}`)
    if (!found) {
      response.writeHead(404).end()

      return
    }
    const path = join(folder, name)
    const { size } = statSync(path)
    const range = byteRange(request.headers.range, size)
    const { start, end } = range ?? { start: 0, end: size - 1 }

    response.writeHead(range ? 206 : 200, {
      'accept-ranges': 'bytes',
      'content-length': end - start + 1,
      ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }),
    })
    createReadStream(path, { start, end }).pipe(response)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, port, key, cert, logFile] = process.argv.slice(2)

  if (!logFile) {
    console.error('usage: feed-local.mjs <folder> <port> <key.pem> <cert.pem> <log>')
    process.exit(2)
  }
  const log = (line) => appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`)

  createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    feedHandler(folder, log),
  ).listen(Number(port), '127.0.0.1', () => log('listening'))
}
