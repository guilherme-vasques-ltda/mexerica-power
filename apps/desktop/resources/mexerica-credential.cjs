#!/usr/bin/env node
// MEP-1564: asks Mexerica to call a destination the person authorized, with a credential the
// person saved. This file never receives or prints a key: it only knows the way to the counter
// (MEXERICA_CREDENTIAL_SOCKET) and the pass for this agent (MEXERICA_CREDENTIAL_KEY).
'use strict'
const fs = require('node:fs')
const net = require('node:net')

const USAGE = [
  'Usage:',
  '  mexerica-credential list',
  '  mexerica-credential call NAME METHOD PATH [--data @file|-] [--header Name:Value]...',
].join('\n')
const MAX_ANSWER = 2_000_000

function parseCall(args) {
  const [name, method, path, ...rest] = args
  const headers = {}
  let data

  if (!name || !method || !path) throw new Error('Missing arguments.')
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index]
    const next = rest[index + 1]

    if (flag === '--data' && next !== undefined) {
      data = next
      index += 1
    } else if (flag === '--header' && next !== undefined) {
      const at = next.indexOf(':')

      if (at < 1) throw new Error('A header is Name:Value.')
      headers[next.slice(0, at).trim()] = next.slice(at + 1).trim()
      index += 1
    } else throw new Error('Unknown option.')
  }

  return { name, method, path, headers, data }
}

function readData(data, stdin) {
  if (data === undefined) return Promise.resolve(undefined)
  if (data === '-') {
    return new Promise((resolve, reject) => {
      const chunks = []

      stdin.on('data', (chunk) => chunks.push(chunk))
      stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      stdin.on('error', reject)
    })
  }
  if (!data.startsWith('@')) return Promise.resolve(data)

  return Promise.resolve(fs.readFileSync(data.slice(1), 'utf8'))
}

function ask(env, request) {
  const socketPath = env.MEXERICA_CREDENTIAL_SOCKET
  const key = env.MEXERICA_CREDENTIAL_KEY

  if (!socketPath || !key) return Promise.reject(new Error('Credentials are not available here.'))

  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath)
    let answer = ''

    socket.on('connect', () => socket.write(`${JSON.stringify({ key, ...request })}\n`))
    socket.on('data', (chunk) => {
      answer += chunk.toString('utf8')
      if (answer.length > MAX_ANSWER) socket.destroy()
    })
    socket.on('error', () => reject(new Error('Credentials are not available here.')))
    socket.on('close', () => {
      try {
        resolve(JSON.parse(answer))
      } catch {
        reject(new Error('Credentials are not available here.'))
      }
    })
  })
}

async function main(argv, env, io) {
  const [command, ...args] = argv

  try {
    if (command === 'list') {
      const answer = await ask(env, { op: 'list' })

      if (!answer.ok) throw new Error('The request was refused.')
      io.stdout(`${JSON.stringify(answer.credentials, null, 2)}\n`)

      return 0
    }
    if (command === 'call') {
      const call = parseCall(args)
      const body = await readData(call.data, io.stdin)
      const answer = await ask(env, {
        op: 'call',
        name: call.name,
        method: call.method,
        path: call.path,
        headers: call.headers,
        ...(body === undefined ? {} : { body }),
      })

      if (!answer.ok) throw new Error(`The request was refused (${String(answer.error)}).`)
      io.stderr(`HTTP ${String(answer.status)}\n`)
      io.stdout(answer.body)

      return answer.status >= 200 && answer.status < 300 ? 0 : 1
    }
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : 'The request failed.'}\n`)

    return 2
  }
  io.stderr(`${USAGE}\n`)

  return 2
}

module.exports = { main, parseCall }

if (require.main === module) {
  void main(process.argv.slice(2), process.env, {
    stdin: process.stdin,
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  }).then((code) => {
    process.exitCode = code
  })
}
