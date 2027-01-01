// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The window in front, at once, from a helper that stays on. Every rule checked before a write asks
// again, a dozen times for one step, and starting the helper each time takes ten times longer.
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads'

import type { WindowAddress } from './safety-gate.ts'

/** Talks to the helper while the process that asks waits for it. */
const ASKER = `
const { workerData: { executable, args, port, signal } } = require('node:worker_threads')
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const turn = new Int32Array(signal)
let child
const tell = (line) => { port.postMessage(line); Atomics.add(turn, 0, 1); Atomics.notify(turn, 0) }
function start() {
  const own = spawn(executable, args, { stdio: ['pipe', 'pipe', 'ignore'] })
  const stop = () => { if (child === own) child = undefined; own.kill() }
  for (const from of [own, own.stdin, own.stdout]) from.once('error', stop)
  own.once('exit', stop)
  createInterface({ input: own.stdout }).on('line', tell)
  return own
}
port.on('message', (asked) => {
  if (asked === null) {
    if (!child) return port.close()
    child.once('exit', () => port.close())
    return child.kill('SIGKILL')
  }
  child ??= start()
  child.stdin.write(asked + '\\n')
})
`

/** A line cut in half, when the helper ends while it writes, is no answer. */
function answerIn(line: unknown) {
  try {
    const said = JSON.parse(line as string) as { at: number; surface: unknown } | null

    return typeof said === 'object' ? said : null
  } catch {
    return null
  }
}

/** Questions in a row without an answer before no more are asked: each one is a wait for nothing. */
const GIVES_UP = 3

/** Null is no answer in time: the caller starts a helper of its own, as before. */
export function surfaceNow(executable: string, args: string[], limitMs = 250) {
  let missed = 0
  let worker: Worker | undefined
  let port: MessageChannel['port1'] | undefined
  let serial = 0
  const signal = new SharedArrayBuffer(4)
  const turn = new Int32Array(signal)

  /** The one that started the helper also sees it end: without that, the system keeps a dead one. */
  function close() {
    worker = undefined
    port?.postMessage(null)
    port = undefined
  }

  function start() {
    const channel = new MessageChannel()

    worker = new Worker(ASKER, {
      eval: true,
      workerData: { executable, args, port: channel.port2, signal },
      transferList: [channel.port2],
    })
    worker.unref()
    worker.once('error', close)
    channel.port1.unref()
    port = channel.port1
  }

  function miss() {
    missed++
    close()

    return null
  }

  function ask(target?: WindowAddress): unknown {
    if (missed >= GIVES_UP) return null
    if (!worker) start()
    const id = ++serial
    const until = performance.now() + limitMs

    port!.postMessage(target ? `${id} ${target.appPid} ${target.windowId}` : `${id}`)
    for (;;) {
      const before = Atomics.load(turn, 0)

      for (let got = receiveMessageOnPort(port!); got; got = receiveMessageOnPort(port!)) {
        const said = answerIn(got.message)

        if (!said) return miss()
        if (said.at !== id) continue
        missed = 0

        return said.surface
      }
      const left = until - performance.now()

      if (left <= 0) return miss()
      Atomics.wait(turn, 0, before, left)
    }
  }

  return { ask, close }
}
