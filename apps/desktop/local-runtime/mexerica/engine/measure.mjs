import assert from 'node:assert/strict'
import { ChildProcess, execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { performance } from 'node:perf_hooks'

let measuring = false

function unit(name) {
  const value = Number(execFileSync('getconf', [name], { encoding: 'utf8' }))

  assert.ok(Number.isSafeInteger(value) && value > 0, 'Unknown kernel accounting unit')

  return value
}

// Linux stat field 3 follows the final parenthesis of the potentially space-containing name.
function readWorker(worker) {
  const line = readFileSync(`${worker.proc}/stat`, 'utf8')
  const fields = line
    .slice(line.lastIndexOf(')') + 2)
    .trim()
    .split(/\s+/u)
  const [parent, user, system, started, pages] = [4, 14, 15, 22, 24].map((n) =>
    Number(fields[n - 3]),
  )

  assert.ok([user, system, started, pages].every((n) => Number.isSafeInteger(n) && n >= 0))
  worker.started ??= started
  assert.ok(parent === process.pid && started === worker.started && user + system >= worker.ticks)
  worker.ticks = user + system
  if (worker.ready) assert.ok(pages > 0)

  return pages
}

function verifyHome(options, root, executable) {
  const home = realpathSync(options.cwd)

  assert.ok(realpathSync(options.file) === executable, 'Unexpected worker program')
  assert.ok(home.startsWith(root + sep), 'Worker outside the benchmark directory')

  return home
}

// Use only in a dedicated Node process. The host, provider and getconf are outside worker totals.
// RSS can count shared pages more than once. Sampling can miss peaks between reads.
// CPU is quantized in kernel ticks and ends at done, before the host terminates the child.
export async function measure(root, count, operation) {
  assert.ok(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))
  assert.ok(count === 1 || count === 5, 'Expected one or five workers')
  assert.ok(!measuring, 'Run benchmark groups one at a time')
  const ticksPerSecond = unit('CLK_TCK')
  const pageKiB = unit('PAGESIZE') / 1024
  const laboratory = realpathSync(root)
  const executable = realpathSync(process.execPath)
  const original = ChildProcess.prototype.spawn
  const workers = []
  let failed = false
  let together = false
  let samples = 0
  let peakPages = 0
  let readyMs = 0
  let start

  function sample() {
    let pages = 0
    let live = 0

    for (const worker of workers) {
      if (worker.done) continue
      const rss = readWorker(worker)

      if (rss > 0) live++
      pages += rss
    }
    if (!live) return
    if (live === count) together = true
    peakPages = Math.max(peakPages, pages)
    samples++
  }

  // Never throw from an IPC callback or timer. Reject the measurement after the host cleans up.
  function observe(callback) {
    if (failed) return
    try {
      callback()
    } catch {
      failed = true
    }
  }

  function spawn(options) {
    let home

    observe(() => {
      assert.ok(workers.length < count)
      home = verifyHome(options, laboratory, executable)
    })
    if (!home) throw new Error('Unexpected benchmark worker')
    const result = original.call(this, options)
    const worker = { child: this, proc: `/proc/${this.pid}`, ticks: 0, ready: false, done: false }

    worker.message = (event) => {
      if (event?.kind !== 'ready' && event?.kind !== 'done') return
      observe(() => {
        if (event.kind === 'ready') {
          readyMs = performance.now() - start
          assert.ok(!worker.ready)
          assert.ok(
            realpathSync(event.executable) === executable && realpathSync(event.home) === home,
          )
          assert.ok(realpathSync(`${worker.proc}/exe`) === executable)
          assert.ok(realpathSync(`${worker.proc}/cwd`) === home)
          worker.ready = true
          sample()
        } else {
          assert.ok(worker.ready && !worker.done)
          sample()
          worker.tokens = event.tokens
          worker.done = true
        }
      })
    }
    workers.push(worker)
    this.on('message', worker.message)

    return result
  }

  measuring = true
  const timer = setInterval(() => observe(sample), 10)

  try {
    ChildProcess.prototype.spawn = spawn
    start = performance.now()
    await operation()
    const elapsedMs = performance.now() - start

    assert.ok(!failed && together && samples >= 2, 'Incomplete simultaneous worker samples')
    assert.ok(
      workers.length === count && workers.every((w) => w.ready && w.done && w.ticks > 0),
      'Expected a complete turn with measurable CPU for each worker',
    )
    const ticks = workers.reduce((sum, worker) => sum + worker.ticks, 0)

    return {
      readyMs,
      elapsedMs,
      workerCpuMs: (ticks * 1000) / ticksPerSecond,
      peakRssKiB: peakPages * pageKiB,
      samples,
      workerTokens: workers.map((worker) => worker.tokens),
      launches: workers.length,
    }
  } finally {
    clearInterval(timer)
    ChildProcess.prototype.spawn = original
    measuring = false
    for (const worker of workers) worker.child.off('message', worker.message)
  }
}
