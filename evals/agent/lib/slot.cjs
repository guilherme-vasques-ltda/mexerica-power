#!/usr/bin/env node
// Stands in for tsc and eslint inside a sandbox: across all parallel runs they queue for memory,
// because each one takes 3 to 5 GB. The real binary sits next to it as <name>.real.
const { spawnSync } = require('node:child_process')
const { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const GB = 2 ** 30
const LEFT_FOR_THE_REST = 3.5 * GB
// A container's own limit counts, not only the memory of the machine.
const memory = Math.min(os.totalmem(), process.constrainedMemory() || Infinity)
const budget = Number(process.env.AGENT_EVAL_HEAVY_GB || 0) * GB || memory - LEFT_FOR_THE_REST
const queue = process.env.AGENT_EVAL_LOCKS || '/var/tmp/agent-eval-queue'
const real = [`${process.argv[1]}.real`, ...process.argv.slice(2)]
// config.json warms this file up; resuming from it gives the same errors sooner.
const warmed = path.join(path.dirname(process.argv[1]), '../.tmp/eval.tsbuildinfo')

if (
  path.basename(process.argv[1]) === 'tsc' &&
  existsSync(warmed) &&
  !real.includes('--tsBuildInfoFile')
) {
  real.push('--incremental', '--tsBuildInfoFile', warmed)
}

/** Peak memory seen for each tool on this repository, in GB. */
function peak() {
  const backend = process.argv[1].includes('/apps/backend/')

  if (path.basename(process.argv[1]) === 'tsc') return backend ? 5.4 : 2.8

  return backend ? 3.6 : 3
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

/** Tickets of one kind whose process still lives, oldest first; the rest are cleared away. */
function tickets(kind) {
  const names = readdirSync(queue).filter((name) => name.endsWith(`.${kind}`))
  const dead = names.filter((name) => !alive(Number(name.split('.')[1])))

  for (const name of dead) rmSync(path.join(queue, name), { force: true })

  return names.filter((name) => !dead.includes(name)).sort()
}

mkdirSync(queue, { recursive: true })
const mine = `${Date.now()}.${process.pid}.${peak() * 10}`
const reserved = (names) =>
  names.reduce((sum, name) => sum + (Number(name.split('.')[2]) / 10) * GB, 0)

writeFileSync(path.join(queue, `${mine}.wait`), '')

// First come, first served: only the oldest waiting ticket may start, once its memory fits the budget.
for (;;) {
  const running = tickets('run')
  const next = tickets('wait')[0] === `${mine}.wait`

  if (next && (running.length === 0 || reserved(running) + peak() * GB <= budget)) break
  spawnSync('sleep', ['1'])
}
renameSync(path.join(queue, `${mine}.wait`), path.join(queue, `${mine}.run`))
const { status, signal } = spawnSync(real[0], real.slice(1), { stdio: 'inherit' })

rmSync(path.join(queue, `${mine}.run`), { force: true })
process.exit(status ?? (signal ? 137 : 1))
