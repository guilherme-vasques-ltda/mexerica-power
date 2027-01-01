// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One check at a time on each machine: many checkouts share it, and each check takes gigabytes.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

function alive(pid) {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function take(file) {
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' })

    return true
  } catch (error) {
    if (error.code !== 'EEXIST') throw error

    return false
  }
}

function dropIfAbandoned(file) {
  try {
    const pid = Number(readFileSync(file, 'utf8'))

    if (pid > 0 && !alive(pid)) rmSync(file, { force: true })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

/** Waits for the turn and returns how to give it back, or null when the wait ran out. */
export async function takeTurn(file, { waitMs, stepMs = 1000, onWait = () => {} }) {
  const until = Date.now() + waitMs
  let told = false

  while (!take(file)) {
    dropIfAbandoned(file)
    if (Date.now() >= until) return null
    if (!told) onWait()
    told = true
    await sleep(stepMs)
  }

  return () => rmSync(file, { force: true })
}
