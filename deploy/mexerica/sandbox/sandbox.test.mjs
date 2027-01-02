import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { broker } from './broker.mjs'
import { cleanStale, execute, label, parseRequest, verifyImage } from './runner.mjs'

const image = 'sha256:' + '1'.repeat(64)
const command = 'echo "$HOME"; echo /var/run/docker.sock'
const request = { action: 'run', script: Buffer.from(command).toString('base64'), timeoutMs: 500 }
const task = parseRequest(JSON.stringify(request))
const ok = { exitCode: 0, stdout: '', stderr: '' }
const inspect = { ...ok, stdout: 'null\n' }

test('strict protocol accepts only bounded scripts, never Docker settings', () => {
  assert.equal(task.stdin.toString(), command)
  for (const patch of [
    { image },
    { args: ['--privileged'] },
    { environment: {} },
    { mount: '/tmp' },
    { script: '!' },
    { script: 'AA==' },
    { script: 'A'.repeat(65_540) },
    { timeoutMs: 0 },
    { timeoutMs: 20_001 },
    { timeoutMs: '20' },
    { action: 'exec' },
  ])
    assert.equal(parseRequest(JSON.stringify({ ...request, ...patch })), null)
  assert.equal(parseRequest('{"action":"probe","script":"oops"}'), null)
})

test('rejects mutable image tags and images with volumes', async () => {
  await assert.rejects(verifyImage('latest', async () => inspect))
  await assert.rejects(verifyImage(image, async () => ({ ...ok, stdout: '{"/data":{}}' })))
  await assert.rejects(verifyImage(image, async () => ({ ...inspect, exitCode: 1 })))
  await verifyImage(image, async () => inspect)
})

test('one disposable container gets a script only through stdin, with no host mounts', async () => {
  const calls = []
  const answer = await execute(image, task, new AbortController().signal, async (args, options) => {
    calls.push({ args, options })
    if (args[0] === 'inspect') return { ...ok, stdout: 'exited 9' }
    return args[0] === 'start' ? { exitCode: 9, stdout: 'yes', stderr: 'warning' } : ok
  })
  const [create, start, state, remove] = calls
  const name = create.args[2]

  assert.equal(calls.length, 4)
  assert.equal(state.args[0], 'inspect')
  assert.deepEqual(answer, { status: 'result', exitCode: 9, stdout: 'yes', stderr: 'warning' })
  assert.match(name, /^mexerica-task-/u)
  assert.deepEqual(create.args.slice(-3), ['--entrypoint=/bin/sh', image, '-s'])
  for (const required of [
    '--network=none',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=65534:65534',
    '--read-only',
    '--memory=256m',
    '--memory-swap=256m',
    '--cpus=0.5',
    '--pids-limit=64',
    '--pull=never',
    '--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777',
    '--log-driver=none',
    label,
  ])
    assert.ok(create.args.includes(required))
  assert.doesNotMatch(create.args.join(' '), /docker\.sock|--mount|--volume|--privileged|--device/u)
  assert.equal(start.options.stdin.toString(), command)
  assert.deepEqual(start.args, ['start', '--attach', '--interactive', name])
  assert.deepEqual(remove.args, ['rm', '-f', name])
})

test('daemon errors are never returned as guest output', async () => {
  const answer = await execute(image, task, new AbortController().signal, async ([cmd]) => {
    if (cmd === 'start') return { ...ok, exitCode: 1, stderr: 'daemon details' }
    if (cmd === 'inspect') return { ...ok, stdout: 'created 0' }
    return ok
  })
  assert.deepEqual(answer, { status: 'unavailable' })
})

test('client and broker exchange bounded input and preserve exit code and output', async (t) => {
  const dir = await mkdtemp('/tmp/mep-client-')
  const path = join(dir, 'test.sock')
  const client = join(dir, 'client.mjs')
  const source = await readFile(new URL('./client.mjs', import.meta.url), 'utf8')
  await writeFile(client, source.replace('/run/mexerica-sandbox/run.sock', path))
  const server = broker(image, async ([cmd], options) => {
    if (cmd === 'image') return inspect
    if (cmd === 'start') return { exitCode: 7, stdout: options.stdin.toString(), stderr: 'error' }
    if (cmd === 'inspect') return { ...ok, stdout: 'exited 7' }
    return ok
  })
  server.listen(path)
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const call = (action) =>
    new Promise((resolve) => {
      const proc = execFile(process.execPath, [client, action, '500'], (error, stdout, stderr) =>
        resolve({ exitCode: error?.code ?? 0, stdout, stderr }),
      )
      proc.stdin.end(action === 'run' ? request.script : '')
    })
  assert.deepEqual(await call('probe'), { ...ok, stdout: 'mexerica-sandbox-v1' })
  assert.deepEqual(await call('run'), {
    stdout: command,
    exitCode: 7,
    stderr: 'mexerica-sandbox-v1 result\nerror',
  })
})

test('cancellation while creating never starts a late container', async () => {
  const calls = []
  const cancel = new AbortController()
  const answer = await execute(image, task, cancel.signal, async ([cmd]) => {
    calls.push(cmd)
    cancel.abort()
    return ok
  })

  assert.deepEqual(calls, ['create', 'rm'])
  assert.equal(answer.status, 'unavailable')
})

test('deadline removes the container and never replays the command', async () => {
  const calls = []
  const answer = await execute(
    image,
    { ...task, timeoutMs: 5 },
    new AbortController().signal,
    async ([cmd], options) => {
      calls.push(cmd)
      if (cmd === 'start') await delay(100, undefined, { signal: options.signal })
      return ok
    },
  )

  assert.deepEqual(calls, ['create', 'start', 'rm'])
  assert.equal(answer.status, 'timeout')
})

test('rejects a failed cleanup and reaps only labelled containers on startup', async () => {
  await assert.rejects(
    execute(image, task, new AbortController().signal, async ([cmd]) => ({
      ...ok,
      exitCode: cmd === 'rm' ? 1 : 0,
    })),
  )
  const id = 'c'.repeat(64)
  const calls = []
  await cleanStale(async (args) => {
    calls.push(args)
    return { ...ok, stdout: id }
  })
  assert.deepEqual(calls, [
    ['ps', '-aq', '--no-trunc', '--filter', 'label=' + label],
    ['rm', '-f', id],
  ])
})

test('real private socket serves a probe, rejects extra fields, and stops on disconnect', async (t) => {
  const dir = await mkdtemp('/tmp/mep-nested-')
  const path = join(dir, 'service.sock')
  const calls = []
  const started = Promise.withResolvers()
  const removed = Promise.withResolvers()
  const server = broker(image, async ([cmd], options) => {
    calls.push(cmd)
    if (cmd === 'image') return inspect
    if (cmd === 'start') {
      started.resolve()
      await delay(1000, undefined, { signal: options.signal })
    }
    if (cmd === 'rm') removed.resolve()
    return ok
  })

  server.listen(path)
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  async function ask(message) {
    const client = connect(path)
    client.write(JSON.stringify(message) + '\n')
    let result = ''
    for await (const chunk of client) result += chunk.toString()
    return result
  }

  assert.deepEqual(JSON.parse(await ask({ action: 'probe' })), { status: 'ready' })
  assert.equal(await ask({ ...request, mount: '/' }), '')
  const client = connect(path)
  client.write(JSON.stringify(request) + '\n')
  await started.promise
  client.destroy()
  await removed.promise
  assert.deepEqual(calls, ['image', 'create', 'start', 'rm'])
})

test(
  'real Docker denies writes outside tmpfs, leaves no running tasks and limits time',
  { skip: !process.env.MEXERICA_TEST_SANDBOX_IMAGE },
  async () => {
    const local = process.env.MEXERICA_TEST_SANDBOX_IMAGE
    await verifyImage(local)
    const run = (script, timeoutMs = 10_000) =>
      execute(
        local,
        { action: 'run', stdin: Buffer.from(script), timeoutMs },
        new AbortController().signal,
      )
    const answer = await run(
      'set -e; test "$(id -u)" = 65534; test ! -S /var/run/docker.sock; test ! -e /home/mexerica-agent; echo ok > /tmp/check; cat /tmp/check',
    )
    assert.equal(answer.exitCode, 0)
    assert.equal(answer.stdout, 'ok\n')
    assert.equal((await run('test ! -e /tmp/check')).exitCode, 0)
    assert.equal((await run('sleep 5', 1000)).status, 'timeout')
  },
)
