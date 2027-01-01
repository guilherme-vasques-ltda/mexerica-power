#!/usr/bin/env node
// The local runtime's openab must carry the ACP gateway (cargo feature `acp`, part of
// `unified`): without it openab exits at once with "no adapter configured" and no agent starts.
//
//   node scripts/mexerica/openab-acp.mjs <openab binary>
//
// checks a binary built for this computer by starting it the way the runtime does and waiting for
// the gateway to listen. `hasAcpGateway` is the check that also works for another platform's
// binary: the gateway's names only end up in a build that has it.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Names only a build with the ACP gateway carries; a default-features build has none of them. */
export const ACP_GATEWAY_MARKERS = ['OPENAB_ACP_ENABLED', 'acp_server']

export function hasAcpGateway(bytes) {
  return ACP_GATEWAY_MARKERS.every((marker) => bytes.includes(marker))
}

/** The `openab` inside a local runtime archive. */
export function openabInArchive(archive) {
  return execFileSync('tar', ['-xzOf', archive, './openab'], { maxBuffer: 512 * 1024 * 1024 })
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()

    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()

      server.close(() => resolve(port))
    })
  })
}

function connects(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port })

    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/**
 * Starts `binary` as the runtime does (ACP on, gateway on loopback) and resolves once the gateway
 * listens. Rejects with openab's output when it exits first or does not listen in time.
 */
export async function smokeOpenab(binary, { timeoutMs = 20_000 } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'openab-smoke-'))
  const port = await freePort()
  const config = join(home, 'config.toml')

  writeFileSync(config, `[agent]\ncommand = "/bin/true"\nworking_dir = ${JSON.stringify(home)}\n`)
  const child = spawn(binary, ['run', '-c', config], {
    env: {
      PATH: process.env.PATH ?? '',
      HOME: home,
      RUST_LOG: 'info',
      GATEWAY_LISTEN: `127.0.0.1:${String(port)}`,
      GATEWAY_ALLOWED_USERS: 'acp_client',
      OPENAB_ACP_ENABLED: 'true',
      OPENAB_ACP_AUTH_KEY: 'smoke-test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let exited = null

  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  child.once('exit', (code, signal) => (exited = signal ?? code))
  try {
    for (const deadline = Date.now() + timeoutMs; Date.now() < deadline;) {
      if (exited !== null)
        throw new Error(
          `openab exited (${String(exited)}) without the ACP gateway:\n${output.slice(-2000)}`,
        )
      if (await connects(port)) return
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error(
      `openab did not listen on its ACP gateway within ${String(timeoutMs)} ms:\n${output.slice(-2000)}`,
    )
  } finally {
    child.kill('SIGKILL')
    rmSync(home, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const binary = process.argv[2]

  if (!binary) {
    console.error('usage: openab-acp.mjs <openab binary>')
    process.exit(2)
  }
  smokeOpenab(binary).then(
    () => console.log(`${binary}: ACP gateway listening`),
    (error) => {
      console.error(String(error.message))
      process.exit(1)
    },
  )
}
