// What every bench that swaps the server does (MEP-2656).
import { randomInt } from 'node:crypto'

import { signalGroup, until } from './processes.ts'

import type { Stack } from './stack.ts'
import type { ChildProcess } from 'node:child_process'

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** Waits up to `ms`: people do not act all at once. */
export const linger = (ms: number) => sleep(randomInt(ms))

/** Starts the next server behind the proxy and waits until it takes requests. */
export async function nextServer(stack: Stack, dir?: string) {
  const { child, url } = stack.startBehindProxy(dir)

  await until('the next server', async () => (await fetch(`${url}/health/ready`)).ok, 120_000)

  return child
}

/** Asks a server to leave; settles once it is gone. */
export function retire(server: ChildProcess) {
  const exited = new Promise<void>((done) => server.once('exit', () => done()))

  signalGroup(server, 'SIGTERM')

  return exited
}
