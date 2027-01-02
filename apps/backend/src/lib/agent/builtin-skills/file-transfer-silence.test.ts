// transfer-push.sh and transfer-pull.sh when one request is never answered, by the backend or by
// file storage. The real scripts and the real curl run against a local server; only the waits the
// scripts ask for are shortened, by a curl wrapper first in PATH.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

import { getBuiltinSkillsDirectory } from '@/lib/agent/skill-store/inject'

const scripts = join(getBuiltinSkillsDirectory(), 'file-transfer/scripts')
const realCurl = Bun.which('curl') ?? 'curl'
const shortWaits = `#!/usr/bin/env bash
args=()
for arg in "$@"; do
  case "$prev" in
    --max-time | --speed-time | --connect-timeout) args+=(1) ;;
    *) args+=("$arg") ;;
  esac
  prev=$arg
done
exec "${realCurl}" "\${args[@]}"
`

/** Runs a script against a server that leaves the first request matching `silent` unanswered. */
async function run(script: string, silent: RegExp) {
  const dir = mkdtempSync(join(tmpdir(), 'mexerica-transfer-'))
  const requests: string[] = []
  const server = Bun.serve({
    port: 0,
    idleTimeout: 60,
    fetch: async (request) => {
      const { pathname, origin } = new URL(request.url)
      const line = `${request.method} ${pathname.split('/').at(-1) ?? ''}`

      requests.push(line)
      if (silent.test(line) && requests.filter((each) => each === line).length === 1)
        return new Promise<Response>(() => undefined)
      await request.arrayBuffer()
      if (line === 'GET object') return new Response('hello')
      if (line === 'POST file-transfers')
        return Response.json({
          groupId: 'group',
          files: [{ relPath: 'note.txt', uploadUrl: `${origin}/object` }],
        })

      return Response.json({
        status: 'ready',
        files: [
          { id: 'f1', relPath: 'note.txt', status: 'ready', downloadUrl: `${origin}/object` },
        ],
      })
    },
  })

  try {
    mkdirSync(join(dir, 'bin'))
    writeFileSync(join(dir, 'bin/curl'), shortWaits)
    chmodSync(join(dir, 'bin/curl'), 0o755)
    writeFileSync(join(dir, 'note.txt'), 'hello')
    const args =
      script === 'transfer-push.sh' ? [join(dir, 'note.txt')] : ['group', join(dir, 'out')]
    const child = Bun.spawn(['bash', join(scripts, script), 'team', ...args], {
      env: {
        PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`,
        NUPHOS_TOKEN: 'fixture',
        NUPHOS_SESSION_ID: 'session',
        NUPHOS_BACKEND_URL: `http://127.0.0.1:${String(server.port)}`,
      },
      stdout: 'ignore',
      stderr: 'ignore',
      // A script that waits for good is stopped, and fails the test by its exit code.
      timeout: 12_000,
    })
    const code = await child.exited

    const pulled = join(dir, 'out/note.txt')

    return { code, requests, pulled: existsSync(pulled) ? readFileSync(pulled, 'utf8') : null }
  } finally {
    await server.stop(true)
    rmSync(dir, { recursive: true, force: true })
  }
}

const count = (requests: string[], line: string) => requests.filter((each) => each === line).length

test.each(['PUT object', 'POST finalize'])(
  'a push is delivered when one %s goes unanswered',
  async (line) => {
    const { code, requests } = await run('transfer-push.sh', new RegExp(`^${line}$`, 'u'))

    expect(code).toBe(0)
    expect(count(requests, line)).toBe(2)
  },
  15_000,
)

test.each(['GET download', 'GET object'])(
  'a pull is delivered when one %s goes unanswered',
  async (line) => {
    const { code, requests, pulled } = await run('transfer-pull.sh', new RegExp(`^${line}$`, 'u'))

    expect(code).toBe(0)
    expect(pulled).toBe('hello')
    expect(count(requests, line)).toBe(2)
  },
  15_000,
)

test('a push whose create goes unanswered ends with an error and is not sent again', async () => {
  const { code, requests } = await run('transfer-push.sh', /^POST file-transfers$/u)

  // curl's own code for a request that timed out.
  expect(code).toBe(28)
  expect(requests).toEqual(['POST file-transfers'])
}, 15_000)
