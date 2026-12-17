import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { finished } from 'node:stream/promises'
import { before, test } from 'node:test'

import { terminalPackage } from '../../../electron/main/mexerica/engine/terminal-inventory.ts'

import { prepareTerminal } from './terminal-prepare.mjs'

const refused = { type: 'refused' }
const request = (shell, command, timeout) => ({
  type: 'plan',
  shell,
  command,
  ...(timeout === undefined ? {} : { timeout }),
})
const executed = (output, exitCode = 0, truncated = false) => ({
  type: 'executed',
  output,
  exitCode,
  truncated,
})
let distribution
let artifact
let cwd
let temp

before(async () => {
  temp = await mkdtemp(path.join(tmpdir(), 'mexerica-terminal-test-'))
  cwd = path.join(temp, 'project')
  await mkdir(path.join(cwd, '.pi', 'extensions'), { recursive: true })
  await writeFile(path.join(cwd, '.pi', 'settings.json'), 'invalid json')
  await writeFile(path.join(cwd, '.pi', 'extensions', 'canary.ts'), 'throw new Error("canary")')
  await writeFile(path.join(cwd, '.mcp.json'), 'invalid json')
  await writeFile(path.join(cwd, 'AGENTS.md'), 'canary')
  distribution = process.env.MEXERICA_TEST_TERMINAL_RESOURCES ?? path.join(temp, 'dist')
  if (!process.env.MEXERICA_TEST_TERMINAL_RESOURCES) await prepareTerminal(distribution)
  artifact = await readFile(path.join(distribution, terminalPackage.file))
})

test.after(async () => {
  if (temp) await rm(temp, { recursive: true, force: true })
})

function run(
  input,
  { result, args = ['--permission'], env = { PI_OFFLINE: '1' }, extra, disconnectAfterPlan } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...args, '--input-type=module', '-'], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    })
    const deadline = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Terminal worker did not finish before test deadline'))
    }, 3000)
    const messages = []
    const output = []
    const send = (message) => child.send(message, (error) => error && reject(error))
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.stdout.on('data', (bytes) => output.push(bytes))
    child.stderr.on('data', (bytes) => output.push(bytes))
    child.on('message', (message) => {
      messages.push(message)
      if (message.type !== 'authorize-and-execute' || messages.length !== 1) return
      if (disconnectAfterPlan) child.disconnect()
      else if (result) send(result)
    })
    const exit = new Promise((done) => child.once('exit', (code, signal) => done({ code, signal })))
    Promise.all([exit, finished(child.stdout), finished(child.stderr)])
      .then(([{ code, signal }]) => {
        assert.equal(signal, null)
        assert.equal(code, 0)
        assert.equal(Buffer.concat(output).toString(), '')
        resolve(messages)
      })
      .catch(reject)
      .finally(() => clearTimeout(deadline))
    send(input)
    if (extra) send(extra)
    child.stdin.end(artifact)
  })
}

test('published terminal bundle and notices match the pinned inventory', async () => {
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
  const notices = await readFile(path.join(distribution, terminalPackage.notices))
  assert.equal(sha256(artifact), terminalPackage.sha256)
  assert.equal(sha256(notices), terminalPackage.noticesSha256)
  assert.match(notices.toString(), /@earendil-works\/pi-coding-agent 1\.8\.0/u)
  assert.match(notices.toString(), /typebox 1\.3\.27/u)
  assert.doesNotMatch(
    artifact.toString(),
    /inspect PI_|node:fs|child_process|ensureTool|findGitBashOfGitOnPath|DefaultResourceLoader/u,
  )
  if (!process.env.MEXERICA_TEST_TERMINAL_RESOURCES)
    assert.deepEqual(
      (await readdir(distribution)).sort(),
      [terminalPackage.file, terminalPackage.notices].sort(),
    )
})

test('the isolated worker refuses any mismatch between script bytes, digest and approved plan', async () => {
  const source = '#!/bin/bash\ngit diff --cached\n'
  const scriptHash = createHash('sha256').update(source).digest('hex')
  const approved = { ...request('bash', 'git diff --cached', 3), source, scriptHash }
  const result = executed('')
  const [first] = await run(approved, { result })
  assert.deepEqual(first, {
    type: 'authorize-and-execute',
    shell: 'bash',
    command: 'git diff --cached',
    timeout: 3,
    scriptHash,
  })
  for (const change of [
    { source: source + 'echo changed' },
    { scriptHash: '0'.repeat(64) },
    { command: 'git diff' },
    { shell: 'powershell' },
    { timeout: -1 },
  ])
    assert.deepEqual(await run({ ...approved, ...change }, { result }), [refused])
})

test('real Pi factories request execution exactly once and format host output without running either shell', async () => {
  const bash = 'printf test > terminal-canary\n '
  const powershell = "Set-Content terminal-canary 'test'\r\n"
  assert.deepEqual(await run(request('bash', bash, 3), { result: executed('olá\n') }), [
    { type: 'authorize-and-execute', shell: 'bash', command: bash, timeout: 3 },
    { type: 'result', text: 'olá\n', exitCode: 0, truncated: false },
  ])
  assert.deepEqual(await run(request('powershell', powershell), { result: executed('erro', 7) }), [
    { type: 'authorize-and-execute', shell: 'powershell', command: powershell },
    { type: 'result', text: 'erro\n\nCommand exited with code 7', exitCode: 7, truncated: false },
  ])
  assert.deepEqual((await readdir(cwd)).sort(), ['.mcp.json', '.pi', 'AGENTS.md'])
})

test('1000 UTF-16 code units pass verbatim; overlong or malformed plans never reach the host', async () => {
  const full = '🍊'.repeat(500)
  assert.deepEqual(await run(request('bash', full), { result: executed('') }), [
    { type: 'authorize-and-execute', shell: 'bash', command: full },
    { type: 'result', text: '(no output)', exitCode: 0, truncated: false },
  ])
  await Promise.all(
    [
      request('bash', full + 'x'),
      request('powershell', 'x'.repeat(1001)),
      request('bash', ' '),
      request('bash', '\uD800'),
      request('bash', 'a\0b'),
      request('zsh', 'x'),
      request('bash', 'x', 0),
      request('bash', 'x', null),
      request('bash', 'x', 2147484),
      { ...request('bash', 'x'), cwd: '/other' },
      { ...request('bash', 'x'), env: {} },
    ].map(async (invalid) => assert.deepEqual(await run(invalid), [refused])),
  )
})

test('refuses without permission mode, with any grants, or with a dirty or non-offline environment', async () => {
  const input = request('bash', 'git status')
  assert.deepEqual(await run(input, { args: [] }), [refused])
  assert.deepEqual(await run(input, { args: ['--permission', '--allow-fs-read=/dev/null'] }), [
    refused,
  ])
  assert.deepEqual(await run(input, { env: {} }), [refused])
  assert.deepEqual(await run(input, { env: { PI_OFFLINE: '1', PATH: cwd, PI_CANARY: '1' } }), [
    refused,
  ])
})

test('host refusal, malformed and duplicate messages do not retry or yield a successful result', async () => {
  const input = request('powershell', 'git status')
  const authorization = {
    type: 'authorize-and-execute',
    shell: 'powershell',
    command: 'git status',
  }
  for (const result of [
    refused,
    executed('a'.repeat(128 * 1024 + 1)),
    executed('\uD800'),
    executed('x', null),
    executed('x', 1.5),
    { ...executed('x'), full_output_path: 'ignored' },
  ]) {
    assert.deepEqual(await run(input, { result }), [authorization, refused])
  }
  assert.deepEqual(await run(input, { extra: input }), [authorization, refused])
  assert.deepEqual(await run(input, { disconnectAfterPlan: true }), [authorization])
})

test('Pi truncates output in memory by lines and bytes, without exposing temp paths', async () => {
  const input = request('bash', 'x')
  const cases = ['HEAD\n' + 'line\n'.repeat(2000) + 'fim', 'HEAD' + 'é'.repeat(25600) + 'fim']
  for (const output of cases) {
    const messages = await run(input, { result: executed(output) })
    assert.equal(messages.length, 2)
    const result = messages[1]
    assert.equal(result.type, 'result')
    assert.equal(result.exitCode, 0)
    assert.equal(result.truncated, true)
    assert.match(result.text, /fim\n\n\[Showing/u)
    assert.doesNotMatch(result.text, /HEAD|Full output:/u)
    assert.ok(Buffer.byteLength(result.text) < 52 * 1024)
  }
  const [, result] = await run(input, { result: executed('tail', 0, true) })
  assert.deepEqual(result, { type: 'result', text: 'tail', exitCode: 0, truncated: true })
})
