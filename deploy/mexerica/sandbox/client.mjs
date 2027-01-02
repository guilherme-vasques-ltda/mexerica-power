// Runs as mexerica-agent. Only the separate service account can reach Docker.
import { connect } from 'node:net'
import { readFileSync } from 'node:fs'

const receipt = 'mexerica-sandbox-v1'
const [, , action, limit] = process.argv
const message =
  action === 'probe'
    ? { action }
    : {
        action,
        timeoutMs: Number(limit),
        script: readFileSync(0, 'utf8'),
      }
const socket = connect('/run/mexerica-sandbox/run.sock')
let reply = ''

process.exitCode = 1
socket.setTimeout(25_000, () => socket.destroy())
socket.on('error', () => socket.destroy())
socket.on('connect', () => socket.write(JSON.stringify(message) + '\n'))
socket.setEncoding('utf8')
socket.on('data', (chunk) => {
  reply += chunk
  if (reply.length > 7 * 1024 * 1024) socket.destroy()
})
socket.on('end', () => {
  try {
    const answer = JSON.parse(reply)

    if (answer.status === 'ready' && action === 'probe') {
      process.stdout.write(receipt)
      process.exitCode = 0
    } else if (answer.status === 'timeout') {
      process.stderr.write(receipt + ' timeout')
    } else if (answer.status === 'result' && action === 'run') {
      process.stderr.write(receipt + ' result\n' + answer.stderr)
      process.stdout.write(answer.stdout)
      process.exitCode = answer.exitCode
    }
  } catch {
    // Fail closed on a lost connection or incomplete reply.
  }
})
