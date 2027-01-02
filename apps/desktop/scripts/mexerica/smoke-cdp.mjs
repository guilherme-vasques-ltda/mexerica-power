// SPDX-License-Identifier: Apache-2.0
import { execFile, spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdir, mkdtemp, readdir, realpath, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { executable } from './abrir-app.mjs'
import { connectCdp, discoverRenderer, LOOPBACK, remaining } from './smoke-cdp-client.mjs'

const exec = promisify(execFile)
const SIGNALS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }
const ENV_KEYS = new Set([
  'PATH',
  'SYSTEMROOT',
  'WINDIR',
  'SYSTEMDRIVE',
  'COMSPEC',
  'PATHEXT',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMDATA',
  'PROCESSOR_ARCHITECTURE',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XAUTHORITY',
  'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
])
const ISOLATED_ENV = {
  HOME: 'home',
  USERPROFILE: 'home',
  CFFIXED_USER_HOME: 'home',
  APPDATA: 'app-data',
  LOCALAPPDATA: 'local-app-data',
  XDG_CONFIG_HOME: 'config',
  XDG_DATA_HOME: 'data',
  XDG_CACHE_HOME: 'cache',
  XDG_STATE_HOME: 'state',
  TMPDIR: 'tmp',
  TMP: 'tmp',
  TEMP: 'tmp',
}
const EMAIL = 'smoke@example.invalid'
const USER_DATA = '[user-data] using '
const PROFILE_MARKER = '[user-data] smoke isolation active'
const MAIN_ERROR =
  /A JavaScript error occurred in the main process|App threw an error during load|\[unhandledRejection\]|Uncaught Exception:/iu
const PRELOAD_ERROR =
  /Unable to load preload script|Failed to load preload script|\[preload-error\]/iu
const MAIN_PAGE_ERROR = /\[did-fail-load\].*app:\/\/\.\/index\.html(?:[?#\s]|$)/u

class UsageError extends Error {}
class PortConflict extends Error {}
class AppImageFuseError extends Error {}

function inside(root, file) {
  const name = relative(root, file)
  return name && name !== '..' && !name.startsWith(`..${sep}`) && !isAbsolute(name)
}

function onceAsync(fn) {
  let result
  return () => (result ??= Promise.resolve().then(fn))
}

export async function isolatedEnvironment(root, source, platform) {
  const env = Object.fromEntries(
    Object.entries(source).filter(([key]) => ENV_KEYS.has(key.toUpperCase())),
  )
  if (platform === 'linux' && env.DISPLAY && !env.XAUTHORITY) {
    const authority = join(source.HOME || homedir(), '.Xauthority')
    if (await stat(authority, { throwIfNoEntry: false }).catch(() => null))
      env.XAUTHORITY = authority
  }
  for (const [key, directory] of Object.entries(ISOLATED_ENV)) env[key] = join(root, directory)
  env.NUPHOS_E2E = '1'
  env.MEXERICA_SMOKE_HOME = root
  env.ELECTRON_ENABLE_LOGGING = '1'
  if (
    platform === 'darwin' &&
    source.GITHUB_ACTIONS === 'true' &&
    source.RUNNER_ENVIRONMENT === 'github-hosted'
  ) {
    env.HOME = homedir()
    delete env.CFFIXED_USER_HOME
    for (const flag of ['MEXERICA_SKYBERGA_CHROME_PAGES', 'MEXERICA_SKYBERGA_CHROME_WRITE']) {
      if (source[flag] === '1') env[flag] = '1'
    }
  }
  const profile = join(env.APPDATA, 'Mexerica')
  for (const directory of new Set([
    join(root, 'home'),
    ...Object.values(ISOLATED_ENV).map((name) => join(root, name)),
    profile,
    join(root, 'session-data'),
    join(root, 'artifact'),
  ])) {
    await mkdir(directory, { recursive: true, mode: 0o700 })
  }
  return { env, profile }
}

async function checkedFile(file, platform, root, executable = true) {
  const actual = await realpath(file)
  if (root && !inside(root, actual))
    throw new UsageError('Packaged executable or resource escapes its directory')
  if (!(await stat(actual)).isFile()) throw new UsageError('Expected a regular packaged file')
  await access(actual, executable && platform !== 'win32' ? constants.X_OK : constants.R_OK)
  return actual
}

async function runUtility(command, args, { env, signal, deadline, cwd }) {
  const timeout = remaining(deadline)
  signal?.throwIfAborted()
  const utility = isAbsolute(command) ? 'AppImage extraction' : command
  const detaching = command === 'hdiutil' && args[0] === 'detach'
  const child = spawn(command, args, {
    env,
    cwd,
    shell: false,
    stdio: detaching ? ['ignore', 'ignore', 'pipe'] : 'ignore',
    windowsHide: true,
  })
  let stderr = ''
  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4096)
  })
  const stop = () => child.kill('SIGKILL')
  const timer = setTimeout(stop, timeout)
  signal?.addEventListener('abort', stop, { once: true })
  try {
    let failed
    child.once('error', (error) => {
      failed = error
    })
    const code = await new Promise((resolve) => child.once('close', resolve))
    signal?.throwIfAborted()
    remaining(deadline)
    if (failed?.code === 'ENOENT')
      throw new UsageError(`Required system utility unavailable (${utility})`)
    if (code !== 0 || failed) {
      const error = new Error(`Artifact operation failed (${utility})`)
      if (/\b(?:resource|device) busy\b/iu.test(stderr)) {
        throw Object.assign(error, { code: 'EBUSY' })
      }
      throw error
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

export async function prepareTarget(target, context) {
  const { platform, root, extractAppImage, addCleanup, run = runUtility } = context
  context.signal?.throwIfAborted()
  let actual
  try {
    actual = await realpath(resolve(target))
  } catch {
    throw new UsageError('Target does not exist or cannot be resolved')
  }
  const type = extname(actual).toLowerCase()
  const artifact = join(root, 'artifact')
  const prepared = (executable, cleanup = async () => {}) => ({ executable, args: [], cleanup })

  async function macBundle(bundle, container) {
    const canonical = await realpath(bundle)
    if (container && !inside(container, canonical))
      throw new UsageError('App bundle escapes its mount')
    if (!canonical.endsWith('.app') || !(await stat(canonical)).isDirectory())
      throw new UsageError('Expected a macOS app bundle')
    return checkedFile(executable(canonical), platform, canonical)
  }

  try {
    if (platform === 'darwin' && type === '.app') return prepared(await macBundle(actual))
    if (platform === 'darwin' && type === '.dmg') {
      await checkedFile(actual, platform, undefined, false)
      const mount = join(artifact, 'mount')
      await mkdir(mount)
      const device = (await stat(mount)).dev
      let attached = false
      const cleanup = onceAsync(async () => {
        // attach may have mounted the image before an interruption or utility error.
        if (attached || (await stat(mount)).dev !== device) {
          const detach = {
            env: { ...context.env, LC_ALL: 'C' },
            deadline: performance.now() + 5000,
          }
          try {
            await run('hdiutil', ['detach', mount], detach)
          } catch (error) {
            if (error.code !== 'EBUSY') throw error
            await delay(remaining(detach.deadline, 250))
            await run('hdiutil', ['detach', mount], detach)
          }
        }
      })
      addCleanup(cleanup)
      await run(
        'hdiutil',
        ['attach', actual, '-readonly', '-nobrowse', '-mountpoint', mount],
        context,
      )
      attached = true
      return prepared(await macBundle(join(mount, 'Mexerica.app'), mount), cleanup)
    }
    if (platform === 'win32' && type === '.exe') {
      if (basename(actual).toLowerCase() !== 'mexerica.exe') {
        throw new UsageError(
          'Use the installed Mexerica.exe (NSIS installers and uninstallers are incompatible)',
        )
      }
      const install = dirname(actual)
      await checkedFile(join(install, 'resources', 'app.asar'), platform, install, false)
      return prepared(await checkedFile(actual, platform, install))
    }
    if (platform === 'linux' && type === '.appimage') {
      await checkedFile(actual, platform)
      if (!extractAppImage) return prepared(actual)
      await run(actual, ['--appimage-extract'], { ...context, cwd: artifact })
      const extracted = join(artifact, 'squashfs-root')
      const canonical = await realpath(extracted)
      if (!inside(artifact, canonical))
        throw new UsageError('AppImage extraction escapes its directory')
      return prepared(await checkedFile(join(extracted, 'AppRun'), platform, canonical))
    }
    if (platform === 'linux' && type === '.deb') {
      await checkedFile(actual, platform, undefined, false)
      await run('dpkg-deb', ['-x', actual, artifact], context)
      const opt = join(artifact, 'opt')
      const names = (await readdir(opt)).filter(
        (name) => name === 'Mexerica' || name === 'mexerica',
      )
      if (names.length !== 1) {
        throw new UsageError(
          'Expected exactly one packaged mexerica executable in the Debian archive',
        )
      }
      return prepared(await checkedFile(join(opt, names[0], 'mexerica'), platform, artifact))
    }
  } catch (error) {
    if (error instanceof UsageError || context.signal?.aborted) throw error
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) {
      throw new UsageError('Packaged executable or resource is missing or inaccessible')
    }
    throw error
  }
  throw new UsageError('Artifact type is incompatible with the current platform')
}

async function freePort() {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, LOOPBACK, resolve)
  })
  const { port } = server.address()
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return port
}

async function waitFor(predicate, { deadline, signal }) {
  for (;;) {
    signal.throwIfAborted()
    remaining(deadline)
    if (await predicate()) return
    await delay(remaining(deadline, 100), undefined, { signal })
  }
}

async function waitForClose(closed, ms) {
  const timer = new AbortController()
  try {
    return await Promise.race([closed.then(() => true), delay(ms, false, { signal: timer.signal })])
  } finally {
    timer.abort()
  }
}

async function stopProcess(child, closed, { platform, env, kill = process.kill, taskkill = exec }) {
  const { pid } = child
  if (!pid) return
  const exited = () => child.exitCode !== null || child.signalCode !== null
  if (platform === 'win32') {
    const system = Object.entries(env).find(([key]) => key.toUpperCase() === 'SYSTEMROOT')?.[1]
    const command = system ? join(system, 'System32', 'taskkill.exe') : 'taskkill.exe'
    const stop = async (flags) => {
      if (exited()) return true
      try {
        await taskkill(command, ['/PID', String(pid), '/T', ...flags], {
          env,
          shell: false,
          timeout: 3000,
          windowsHide: true,
        })
      } catch {
        if (flags.length && !exited()) throw new Error('Could not terminate the smoke process tree')
        return false
      }
      return true
    }
    if (!(await stop([])) || !(await waitForClose(closed, 3000))) await stop(['/F'])
  } else {
    function signalGroup(signal) {
      try {
        kill(-pid, signal)
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    signalGroup('SIGTERM')
    await waitForClose(closed, 3000)
    // The group can outlive the main Electron process or close all its pipes early.
    signalGroup('SIGKILL')
  }
  if (!(await waitForClose(closed, 3000)))
    throw new Error('Smoke process did not close its streams')
}

function subprocess(
  prepared,
  { env, root, profile, platform, port, signal, start = spawn, kill, taskkill },
) {
  const fail = new AbortController()
  const attemptSignal = AbortSignal.any([signal, fail.signal])
  const child = start(
    prepared.executable,
    [
      ...prepared.args,
      `--remote-debugging-address=${LOOPBACK}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
    ],
    {
      env,
      cwd: root,
      shell: false,
      detached: platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const closed = new Promise((resolve) => child.once('close', resolve))
  let stopping = false
  let confirmedPath = false
  let confirmedIsolation = false
  let listening = false
  let fuseFailure = false

  function inspect(line) {
    if (stopping) return
    if (line.startsWith(USER_DATA)) {
      const reported = line.slice(USER_DATA.length)
      if (!isAbsolute(reported) || relative(profile, reported)) {
        fail.abort(new Error('Electron reported an unexpected userData path'))
      } else confirmedPath = true
    }
    if (line === PROFILE_MARKER) confirmedIsolation = true
    if (line.startsWith(`DevTools listening on ws://${LOOPBACK}:${port}/devtools/browser/`))
      listening = true
    if (/bind\(\) failed.*(?:Address already in use|10048)/iu.test(line))
      fail.abort(new PortConflict('CDP port was already in use'))
    if (/libfuse\.so|cannot mount AppImage|fuse: (?:device not found|failed to open)/iu.test(line))
      fuseFailure = true
    if (
      /No usable sandbox!|SUID sandbox helper binary was found, but is not configured correctly/u.test(
        line,
      )
    ) {
      fail.abort(new UsageError('Chromium sandbox prerequisite is unavailable'))
    }
    if (MAIN_ERROR.test(line))
      fail.abort(new Error('JavaScript error in the Electron main process'))
    if (PRELOAD_ERROR.test(line)) fail.abort(new Error('Electron could not load its preload'))
    if (MAIN_PAGE_ERROR.test(line))
      fail.abort(new Error('Electron could not load the packaged page'))
  }

  for (const stream of [child.stdout, child.stderr]) {
    let buffer = ''
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      const lines = (buffer + chunk).split(/\r?\n/u)
      buffer = lines.pop().slice(-8192)
      for (const line of lines) inspect(line.slice(0, 8192).trim())
    })
    stream.on('end', () => inspect(buffer.trim()))
  }
  child.once('error', (error) =>
    fail.abort(new Error(`Could not start packaged executable (${error.code ?? 'spawn'})`)),
  )
  child.once('exit', (code, signal) => {
    if (stopping) return
    fail.abort(
      fuseFailure
        ? new AppImageFuseError('AppImage could not start with FUSE')
        : new Error(`Packaged process exited unexpectedly (${code ?? signal})`),
    )
  })
  return {
    pid: child.pid,
    signal: attemptSignal,
    profileConfirmed: () => confirmedPath && confirmedIsolation,
    listening: () => listening,
    stop: onceAsync(() => {
      stopping = true
      return stopProcess(child, closed, { platform, env, kill, taskkill })
    }),
  }
}

export function criticalRendererError({ method, params }) {
  if (method === 'Runtime.exceptionThrown') return 'Uncaught renderer exception'
  if (method === 'Runtime.consoleAPICalled' && params?.type === 'error')
    return 'Renderer console.error'
  if (method === 'Log.entryAdded' && params?.entry?.level === 'error') return 'Renderer error log'
  if (method === 'Inspector.targetCrashed') return 'Renderer crashed'
}

function loginState({ focus = false } = {}) {
  if (
    location.protocol !== 'app:' ||
    location.hostname !== '.' ||
    location.pathname !== '/index.html'
  )
    return null
  const root = document.querySelector('#root')
  const surface = root?.querySelector('.login-surface')
  const form = surface?.querySelector('section[data-page-id="1"]:not([inert]) form')
  const email = form?.querySelector('input[type="email"]')
  const submit = form?.querySelector('button[type="submit"]')
  const visible = (element) => {
    if (!element) return false
    const { width, height } = element.getBoundingClientRect()
    return (
      width > 0 &&
      height > 0 &&
      element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    )
  }
  if (
    document.readyState !== 'complete' ||
    !root?.firstElementChild ||
    document.querySelector('.first-launch-intro') ||
    ![surface, form, email, submit].every(visible)
  )
    return null
  if (focus) email.focus()
  return {
    value: email.value,
    disabled: submit.disabled,
    focused: document.activeElement === email,
  }
}

async function preloadIpc() {
  if (
    typeof window.api?.appGetVersion !== 'function' ||
    typeof window.api?.appGetPlatform !== 'function'
  ) {
    return null
  }
  return await Promise.all([window.api.appGetVersion(), window.api.appGetPlatform()])
}

async function exerciseRenderer(client, { platform, deadline, signal, observationMs, stage, log }) {
  const critical = new AbortController()
  const scenario = { deadline, signal: AbortSignal.any([signal, critical.signal]) }
  let reloaded = false
  let contextReset = false
  const unsubscribe = client.onEvent((event) => {
    const failure = criticalRendererError(event)
    if (failure) {
      const error = new Error(failure)
      critical.abort(error)
      client.close(error)
    }
    if (event.method === 'Runtime.executionContextsCleared') contextReset = true
    if (event.method === 'Page.loadEventFired' && contextReset) reloaded = true
  })
  function check() {
    scenario.signal.throwIfAborted()
    client.assertOpen()
  }
  async function send(method, params) {
    check()
    const result = await client.send(method, params)
    check()
    return result
  }
  async function evaluate(fn, args) {
    const result = await send('Runtime.evaluate', {
      expression: `(${fn.toString()})(${JSON.stringify(args ?? {})})`,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails)
      throw new Error('Renderer evaluation raised an exception or rejected an IPC call')
    return result.result?.value
  }
  async function verifyIpc() {
    const result = await evaluate(preloadIpc)
    if (!Array.isArray(result)) throw new Error('Packaged preload API is unavailable')
    const [version, os] = result
    if (
      typeof version !== 'string' ||
      !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u.test(version)
    ) {
      throw new Error('appGetVersion returned an invalid version')
    }
    if (os !== platform) throw new Error('appGetPlatform returned the wrong platform')
  }
  async function expectEmail(value, disabled) {
    await waitFor(async () => {
      const state = await evaluate(loginState)
      return state?.value === value && state.disabled === disabled
    }, scenario)
  }
  try {
    stage('renderer-dom')
    for (const domain of ['Runtime', 'Log', 'Page', 'Inspector']) await send(`${domain}.enable`)
    // A listed target can still be navigating. Reloading it then cancels its initial load.
    await waitFor(() => evaluate(loginState), scenario)
    stage('renderer-reload')
    contextReset = false
    reloaded = false
    await send('Page.reload')
    await waitFor(() => {
      check()
      return reloaded
    }, scenario)
    stage('renderer-dom')
    await waitFor(() => evaluate(loginState), scenario)
    log('React login surface mounted')
    stage('preload-ipc')
    await verifyIpc()
    log('preload IPC healthy')
    stage('email-interaction')
    const state = await evaluate(loginState, { focus: true })
    if (state?.value !== '' || !state.disabled || !state.focused)
      throw new Error('Unexpected initial email form state')
    await send('Input.insertText', { text: EMAIL })
    await expectEmail(EMAIL, false)
    const modifier = platform === 'darwin' ? 4 : 2
    const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: modifier }
    const backspace = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }
    for (const key of [selectAll, backspace]) {
      const commands = platform === 'darwin' && key === selectAll ? ['selectAll'] : undefined
      await send('Input.dispatchKeyEvent', { ...key, commands, type: 'rawKeyDown' })
      await send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' })
    }
    await expectEmail('', true)
    log('email interaction passed')
    stage('stability')
    await delay(remaining(deadline, observationMs), undefined, { signal: scenario.signal })
    remaining(deadline)
    await expectEmail('', true)
    await verifyIpc()
    log('no critical renderer errors')
  } catch (error) {
    throw scenario.signal.reason ?? error
  } finally {
    unsubscribe()
  }
}

async function runAttempt(prepared, options) {
  const { stage, log } = options
  const port = await freePort()
  options.signal.throwIfAborted()
  stage('launch')
  const process = subprocess(prepared, { ...options, port })
  const context = { ...options, port, signal: process.signal }
  let client
  try {
    stage('profile-isolation')
    await waitFor(process.profileConfirmed, context)
    log('isolated profile confirmed')
    stage('renderer-discovery')
    await waitFor(process.listening, context)
    const url = await discoverRenderer(context)
    client = await connectCdp({ ...context, url })
    log('packaged renderer connected')
    await exerciseRenderer(client, context)
  } catch (error) {
    if (
      options.platform === 'darwin' &&
      globalThis.process.env.GITHUB_ACTIONS === 'true' &&
      process.pid
    ) {
      const result = await exec('/usr/bin/sample', [String(process.pid), '1', '10'], {
        timeout: 3000,
        maxBuffer: 4 * 1024 * 1024,
      }).catch(() => null)
      const text = result?.stdout ?? ''
      const groups = {
        loader: /\b(?:dyld|dlopen|ld::)\b/gu,
        signature: /\b(?:Security::|SecStaticCode|AMFI|Gatekeeper)/gu,
        electron: /\b(?:ElectronMain|electron::|content::BrowserMain)\b/gu,
        ipc: /\b(?:IPC::|mojo::|mach_msg)\b/gu,
        eventLoop: /\b(?:CFRunLoopRun|uv_run|MessagePump)\b/gu,
      }
      log(
        result
          ? `main sample: ${Object.entries(groups)
              .map(([name, pattern]) => `${name}=${Array.from(text.matchAll(pattern)).length}`)
              .join(' ')}`
          : 'main sample unavailable',
      )
    }
    throw process.signal.reason ?? error
  } finally {
    const file = globalThis.process.env.MEXERICA_SMOKE_IMAGE
    if (options.platform === 'darwin' && globalThis.process.env.GITHUB_ACTIONS === 'true' && file)
      await exec('/usr/sbin/screencapture', ['-x', file], { timeout: 3000 }).catch(() => {})
    client?.close()
    try {
      await process.stop()
    } catch {
      throw new CleanupError('Could not terminate the smoke process tree')
    }
  }
}

class CleanupError extends Error {}

export async function runSmoke(
  target,
  {
    timeout = 45000,
    environment = process.env,
    platform = process.platform,
    observationMs = 3000,
    log = () => {},
    prepare = prepareTarget,
    remove = rm,
    ...adapters
  } = {},
) {
  const start = performance.now()
  const deadline = start + timeout
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(new Error('Smoke deadline exceeded')), timeout)
  let interrupted
  const listeners = Object.entries(SIGNALS).map(([signal, code]) => {
    const handler = () => {
      interrupted ??= code
      abort.abort(new Error(`Interrupted by ${signal}`))
    }
    process.on(signal, handler)
    return [signal, handler]
  })
  let activeStage = 'prerequisites'
  let failure
  let root
  let cleanupFailure
  const artifactCleanups = new Set()
  const addCleanup = (clean) => artifactCleanups.add(clean)
  const stage = (name) => {
    activeStage = name
  }
  try {
    if (!globalThis.WebSocket)
      throw new UsageError('Native WebSocket required (use Node 24 or compatible Node 22)')
    if (platform === 'linux' && !environment.DISPLAY && !environment.WAYLAND_DISPLAY) {
      throw new UsageError('Linux requires a graphical session or xvfb-run')
    }
    root = await mkdtemp(join(await realpath(tmpdir()), 'mexerica-smoke-'))
    const { env, profile } = await isolatedEnvironment(root, environment, platform)
    const context = {
      ...adapters,
      env,
      profile,
      platform,
      root,
      deadline,
      signal: abort.signal,
      addCleanup,
      observationMs,
      stage,
      log,
    }
    stage('prepare-artifact')
    let prepared = await prepare(target, context)
    addCleanup(prepared.cleanup)
    let retries = 0
    let extracted = false
    for (;;) {
      try {
        await runAttempt(prepared, context)
        break
      } catch (error) {
        if (error instanceof CleanupError) throw error
        if (error instanceof PortConflict && retries++ < 2) {
          abort.signal.throwIfAborted()
          continue
        }
        if (
          !(error instanceof AppImageFuseError) ||
          extracted ||
          extname(prepared.executable).toLowerCase() !== '.appimage'
        )
          throw error
        stage('extract-appimage')
        log('AppImage FUSE unavailable, extracting into the temporary directory')
        extracted = true
        prepared = await prepare(target, { ...context, extractAppImage: true })
        addCleanup(prepared.cleanup)
      }
    }
  } catch (error) {
    failure = error
    if (error instanceof CleanupError) cleanupFailure = error
  } finally {
    clearTimeout(timer)
    try {
      for (const cleanup of [...artifactCleanups].reverse()) await cleanup()
      if (cleanupFailure) throw cleanupFailure
      if (root) await remove(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      log('cleanup complete')
    } catch {
      cleanupFailure ??= new CleanupError(
        'Could not remove the temporary directory or detach the disk image',
      )
    } finally {
      for (const [signal, handler] of listeners) process.off(signal, handler)
    }
  }
  // Do not print subprocess output, raw CDP errors, environment values or filesystem errors.
  const reason = failure?.code ? `Operation failed (${failure.code})` : failure?.message
  return {
    code: interrupted ?? (cleanupFailure ? 1 : failure instanceof UsageError ? 2 : failure ? 1 : 0),
    stage: failure ? activeStage : cleanupFailure ? 'cleanup' : 'complete',
    reason:
      reason ?? cleanupFailure?.message ?? (interrupted ? 'Interrupted during cleanup' : undefined),
    elapsed: Math.round(performance.now() - start),
    cleanup: cleanupFailure
      ? `incomplete (temporary directory retained: ${basename(root ?? '')})`
      : 'complete',
  }
}

function parseArgs([target, option, ...extra]) {
  const match = option?.match(/^--timeout-ms=(\d+)$/u)
  if (!target || target.startsWith('-') || extra.length || (option !== undefined && !match))
    return null
  const timeout = match ? Number(match[1]) : 45000
  return timeout >= 1 && timeout <= 2147483647 ? { target, timeout } : null
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2))
  if (!args) {
    console.error('usage: node scripts/mexerica/smoke-cdp.mjs <target> [--timeout-ms=45000]')
    process.exitCode = 2
  } else {
    const result = await runSmoke(args.target, {
      timeout: args.timeout,
      log: (message) => console.log(`[smoke] ${message}`),
    })
    process.exitCode = result.code
    if (result.code === 0) console.log('PASS packaged desktop smoke')
    else
      console.error(
        `FAIL packaged desktop smoke\nstage: ${result.stage}\nreason: ${result.reason}\nelapsed: ${result.elapsed}ms\ncleanup: ${result.cleanup}`,
      )
  }
}
