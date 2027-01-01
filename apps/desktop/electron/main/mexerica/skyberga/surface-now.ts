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
port.on('message', (asked) => { child ??= start(); child.stdin.write(asked + '\\n') })
process.on('exit', () => child?.kill())
`

/** Null is no answer in time: the caller starts a helper of its own, as before. */
export function surfaceNow(executable: string, args: string[], limitMs = 250) {
  let worker: Worker | undefined
  let port: MessageChannel['port1'] | undefined
  let serial = 0
  const signal = new SharedArrayBuffer(4)
  const turn = new Int32Array(signal)

  function close() {
    const old = worker

    worker = undefined
    port?.close()
    port = undefined
    void old?.terminate()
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

  function ask(target?: WindowAddress): unknown {
    if (!worker) start()
    const id = ++serial
    const until = performance.now() + limitMs

    port!.postMessage(target ? `${id} ${target.appPid} ${target.windowId}` : `${id}`)
    for (;;) {
      const before = Atomics.load(turn, 0)

      for (let got = receiveMessageOnPort(port!); got; got = receiveMessageOnPort(port!)) {
        const { at, surface } = JSON.parse(got.message as string) as {
          at: number
          surface: unknown
        }

        if (at === id) return surface
      }
      const left = until - performance.now()

      if (left <= 0) {
        close()

        return null
      }
      Atomics.wait(turn, 0, before, left)
    }
  }

  return { ask, close }
}
