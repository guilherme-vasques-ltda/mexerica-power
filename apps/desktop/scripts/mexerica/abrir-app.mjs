// Opens a built Mexerica and fails unless its main process gets as far as taking its
// single-instance lock, which a bundling mistake that throws while loading never does.
// On macOS that error shows only in a dialog, so the lock is the proof on every system.
// Runs in an empty, throwaway home, so it never reads or changes the data of a
// Mexerica already installed. Run it where a dialog on screen bothers nobody.
//   node scripts/mexerica/abrir-app.mjs <Mexerica.app | electron binary> [args...]
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const SECONDS = 20
const SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM']
const BROKEN = /A JavaScript error occurred in the main process|App threw an error during load/u

/** The executable inside a macOS bundle, or the path as given. */
export function executable(target) {
  return target.endsWith('.app') ? join(target, 'Contents/MacOS/Mexerica Teste') : target
}

/** Ends the app and the helper processes it started, which keep writing to `home`. */
function stop(child) {
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    child.kill('SIGKILL')
  }
}

/** Whether the app took its single-instance lock somewhere under `home`. */
function locked(home) {
  return readdirSync(home, { recursive: true }).some((name) =>
    String(name).endsWith('SingletonLock'),
  )
}

/** Starts the app and resolves with what it printed, how it ended and whether it took its lock. */
export function open(target, args = [], seconds = SECONDS) {
  const home = mkdtempSync(join(tmpdir(), 'mexerica-abrir-'))
  const env = {
    ...process.env,
    HOME: home,
    CFFIXED_USER_HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local/share'),
    XDG_CACHE_HOME: join(home, '.cache'),
    ELECTRON_ENABLE_LOGGING: '1',
    ELECTRON_ENABLE_STACK_DUMPING: '1',
  }
  const child = spawn(executable(target), args, {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let output = ''

  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))

  const clean = () => {
    stop(child)
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
  // The app runs in its own process group, so an interrupt reaches only this script.
  const interrupted = (signal) => {
    clean()
    process.exit(128 + { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 }[signal])
  }

  for (const signal of SIGNALS) process.once(signal, interrupted)

  return new Promise((resolve) => {
    let lock = false
    let finished = false
    const done = (exit) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      clearInterval(poll)
      lock ||= locked(home)
      clean()
      for (const signal of SIGNALS) process.off(signal, interrupted)
      resolve({ output, exit, locked: lock })
    }
    const timer = setTimeout(() => done(null), seconds * 1000)
    const poll = setInterval(() => {
      lock ||= locked(home)
    }, 500)

    child.on('exit', (code, signal) => done(code ?? signal))
    child.on('error', (err) => {
      output += String(err)
      done('spawn-error')
    })
  })
}

/** Why a run counts as broken, or null when the app stayed up and took its lock. */
export function verdict({ output, exit, locked }) {
  const error = output.split('\n').find((line) => BROKEN.test(line))

  if (error) return `main process error: ${error.trim()}`
  if (exit !== null) return `it quit while starting (exit ${exit})`
  if (!locked) return 'its main process never took its single-instance lock'

  return null
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [target, ...args] = process.argv.slice(2)

  if (!target || !existsSync(executable(target))) {
    console.error(
      'usage: node scripts/mexerica/abrir-app.mjs <Mexerica.app | electron binary> [args...]',
    )
    process.exit(2)
  }
  const result = await open(target, args)
  const broken = verdict(result)

  if (broken) {
    console.error(`FAILED: ${broken}\n${result.output.slice(-4000)}`)
    process.exit(1)
  }
  console.log(
    `ok: the app took its lock and stayed open for ${SECONDS} s with no main-process error`,
  )
}
