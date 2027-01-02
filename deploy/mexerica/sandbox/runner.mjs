// The agent never supplies a Docker option, image or filesystem path.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export const label = 'app.mexerica.sandbox=disposable-v1'
const outputLimit = 512 * 1024
const maxScript = 48 * 1024
const unavailable = { status: 'unavailable' }

export function validImage(image) {
  return typeof image === 'string' && /^sha256:[a-f0-9]{64}$/u.test(image)
}

function flags(image, name) {
  return [
    'create',
    '--name',
    name,
    '--label',
    label,
    '--pull=never',
    '--interactive',
    '--network=none',
    '--no-healthcheck',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=65534:65534',
    '--read-only',
    '--workdir=/tmp',
    '--env=HOME=/tmp',
    '--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777',
    '--memory=256m',
    '--memory-swap=256m',
    '--cpus=0.5',
    '--pids-limit=64',
    '--ulimit=nofile=128:128',
    '--ulimit=core=0:0',
    '--log-driver=none',
    '--entrypoint=/bin/sh',
    image,
    '-s',
  ]
}

export function docker(args, { stdin, signal, timeout = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/docker', args, {
      env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent' },
      stdio: 'pipe',
      signal,
      timeout,
      killSignal: 'SIGKILL',
    })
    const out = []
    const err = []
    let size = 0

    function collect(chunks, chunk) {
      size += chunk.length
      if (size <= outputLimit) chunks.push(chunk)
      else child.kill('SIGKILL')
    }

    child.stdout.on('data', (chunk) => collect(out, chunk))
    child.stderr.on('data', (chunk) => collect(err, chunk))
    child.stdin.on('error', () => child.kill('SIGKILL'))
    child.stdin.end(stdin)
    child.on('error', reject)
    child.on('close', (exitCode) => {
      if (size > outputLimit || exitCode === null) {
        reject(new Error('Sandbox command incomplete'))
        return
      }
      resolve({
        exitCode,
        stdout: Buffer.concat(out).toString(),
        stderr: Buffer.concat(err).toString(),
      })
    })
  })
}

export function parseRequest(line) {
  const request = JSON.parse(line)
  if (!request || typeof request !== 'object') return null
  const { action, script, timeoutMs } = request

  if (action === 'probe' && Object.keys(request).length === 1) return { action }
  if (
    action !== 'run' ||
    Object.keys(request).length !== 3 ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 20_000 ||
    typeof script !== 'string' ||
    !script ||
    script.length > 65536
  )
    return null
  const stdin = Buffer.from(script, 'base64')

  if (stdin.length > maxScript || stdin.toString('base64') !== script || stdin.includes(0))
    return null
  return { action, stdin, timeoutMs }
}

/** Every VM has its own service. Even a crash between creation and start leaves only
 * labelled, disposable containers, reclaimed on service restart. */
export async function cleanStale(invoke = docker) {
  const result = await invoke(['ps', '-aq', '--no-trunc', '--filter', 'label=' + label])
  if (result.exitCode !== 0) throw new Error('Could not list sandbox containers')
  for (const id of result.stdout.trim().split('\n').filter(Boolean)) {
    if (!/^[a-f0-9]{64}$/u.test(id)) throw new Error('Unknown sandbox id')
    const removed = await invoke(['rm', '-f', id])

    if (removed.exitCode !== 0) throw new Error('Could not remove stale sandbox')
  }
}

export async function verifyImage(image, invoke = docker) {
  if (!validImage(image)) throw new Error('Use a local image ID')
  const info = await invoke(['image', 'inspect', '--format', '{{json .Config.Volumes}}', image])

  if (info.exitCode !== 0 || !['null', '{}'].includes(info.stdout.trim()))
    throw new Error('Use a local image without declared volumes')
}

export async function execute(image, request, disconnect, invoke = docker) {
  if (!validImage(image) || request.action !== 'run' || disconnect.aborted) return unavailable
  const name = 'mexerica-task-' + randomUUID()
  const deadline = AbortSignal.timeout(request.timeoutMs)
  const signal = AbortSignal.any([disconnect, deadline])
  const stopped = () => (deadline.aborted ? { status: 'timeout' } : unavailable)

  let created = false
  try {
    // Let create finish even on early disconnect, so deletion cannot race a late creation.
    const creation = await invoke(flags(image, name))

    created = creation.exitCode === 0

    if (signal.aborted) return stopped()
    if (!created) return unavailable
    const result = await invoke(['start', '--attach', '--interactive', name], {
      stdin: request.stdin,
      timeout: request.timeoutMs + 500,
      signal,
    })

    if (signal.aborted) return stopped()
    // A failed CLI invocation is not a guest exit. Never forward daemon diagnostics.
    if (result.exitCode !== 0) {
      const state = await invoke([
        'inspect',
        '--format',
        '{{.State.Status}} {{.State.ExitCode}}',
        name,
      ])
      if (state.exitCode !== 0 || state.stdout.trim() !== 'exited ' + result.exitCode)
        return unavailable
    }
    return { status: 'result', ...result }
  } catch {
    return stopped()
  } finally {
    const removal = await invoke(['rm', '-f', name]).catch(() => null)

    if (created && removal?.exitCode !== 0) throw new Error('Container cleanup failed')
  }
}
