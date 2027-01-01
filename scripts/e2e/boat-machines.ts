// Mexerica: the simulated Boat of run-pi-cloud.ts, whose machines run the real host on this computer.
import { mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { fakeBoatApi } from '../../apps/backend/src/mexerica/box-drivers/boat/fake-api.ts'

import { artifacts, signalGroup, spawn, withoutAgentClis } from './processes.ts'
import { RUNTIME_DIR } from './run-pi-common.ts'
import { DESKTOP_DIR } from './second-computer.ts'

import type { ChildProcess } from 'node:child_process'

export const KEY = 'boat_e2e'

/** The provider: each machine is a home here, and its host the one a real machine runs. */
const hosts = new Map<string, ChildProcess>()
const homeOf = (machineId: string) => join(artifacts, 'cloud', machineId)

export const halt = (machineId: string) => {
  const host = hosts.get(machineId)

  if (host) signalGroup(host, 'SIGKILL')
  hosts.delete(machineId)
}
export const boat = fakeBoatApi(KEY, (env, machineId) => {
  const home = homeOf(machineId)
  const agentHome = join(home, '.nuphos-agent')

  halt(machineId)
  mkdirSync(agentHome, { recursive: true })
  hosts.set(
    machineId,
    spawn(`cloud-${machineId}`, ['node', join(DESKTOP_DIR, 'build', 'e2e-host.mjs')], {
      env: {
        ...env,
        HOME: home,
        PATH: `${join(home, '.local', 'bin')}:${withoutAgentClis(process.env.PATH ?? '')}`,
        NUPHOS_AGENT_HOME: agentHome,
        NUPHOS_LOCAL_RUNTIME_DIR: RUNTIME_DIR,
      },
    }),
  )
})

/** Starts it on a free port and answers its address. */
export async function serveBoat(): Promise<string> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []

    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const path = request.url ?? '/'
      const body = Buffer.concat(chunks).toString()

      void boat
        .fetch(`https://boat.dev${path}`, {
          method: request.method,
          headers: request.headers as Record<string, string>,
          ...(body ? { body } : {}),
        })
        .then(async (answer) => {
          const [, , , , id = '', action] = path.split('?')[0]!.split('/')

          // Stopped, its programs are gone and its disk stays; deleted, both are gone.
          if (action === 'stop') halt(id)
          if (request.method === 'DELETE' && answer.ok) {
            halt(id)
            rmSync(homeOf(id), { recursive: true, force: true })
          }
          response.writeHead(answer.status, { 'content-type': 'application/json' })
          response.end(await answer.text())
        })
        .catch(() => response.destroy())
    })
  })

  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
  server.unref()

  return `http://127.0.0.1:${String((server.address() as { port: number }).port)}`
}
