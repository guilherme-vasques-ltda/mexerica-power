import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'bun:test'

import { buildGateChildEnv } from '@/config/mexerica-scheduled-gate'

import { getActiveGateCount } from './concurrency'
import { runExecGate } from './exec-runner'
import { runHttpGate } from './http-runner'
import { MAX_GATE_OUTPUT_BYTES } from './types'

import type { ExecGate } from './types'

const tempDir = mkdtempSync(join(tmpdir(), 'mexerica-gate-test-'))
const cleanups: (() => void)[] = [() => rmSync(tempDir, { recursive: true, force: true })]
const ALLOWLIST = [process.execPath]

afterAll(() => {
  for (const fn of cleanups) fn()
})

function makeExecGate(args: string[], timeoutMs?: number): ExecGate {
  return {
    kind: 'exec',
    command: process.execPath,
    args,
    ...(timeoutMs ? { timeoutMs } : {}),
    ownerConsent: { approvedBy: 'owner-1', approvedAt: new Date() },
  }
}

describe('buildGateChildEnv', () => {
  test('only allows safe keys and strips backend secrets', () => {
    const env = buildGateChildEnv({
      PATH: '/usr/bin:/bin',
      HOME: tempDir,
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      TZ: 'UTC',
      TMPDIR: tempDir,
      LINEAR_API_KEY: 'secret-linear',
      OPENAI_API_KEY: 'secret-openai',
      ANTHROPIC_API_KEY: 'secret-anthropic',
      MONGODB_URI: 'mongodb://secret',
      REDIS_URL: 'redis://secret',
      AWS_SECRET_ACCESS_KEY: 'secret-aws',
      GITHUB_TOKEN: 'ghp_secret',
    })

    expect(env).toEqual({
      PATH: '/usr/bin:/bin',
      HOME: tempDir,
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      TZ: 'UTC',
      TMPDIR: tempDir,
    })
  })
})

describe('runExecGate', () => {
  test('passes on exit code 0 and skips on non-zero exit code', async () => {
    const passResult = await runExecGate(makeExecGate(['-e', 'process.exit(0)']), {
      maxConcurrent: 4,
      allowlist: ALLOWLIST,
    })

    expect(passResult.decision).toBe('pass')
    expect(passResult.exitCode).toBe(0)

    const skipResult = await runExecGate(makeExecGate(['-e', 'process.exit(3)']), {
      maxConcurrent: 4,
      allowlist: ALLOWLIST,
    })

    expect(skipResult.decision).toBe('skip')
    expect(skipResult.reason).toBe('non_zero_exit')
    expect(skipResult.errored).toBeUndefined()
    expect(skipResult.exitCode).toBe(3)
  })

  test('fails closed when command is not in operator allowlist', async () => {
    const result = await runExecGate(makeExecGate(['-e', 'process.exit(0)']), {
      maxConcurrent: 4,
      allowlist: [],
    })

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('command_not_allowlisted')
    expect(result.errored).toBe(true)
  })

  test('does not leak sensitive process.env secrets to child process', async () => {
    const saved = {
      LINEAR_API_KEY: process.env.LINEAR_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      MONGODB_URI: process.env.MONGODB_URI,
    }

    process.env.LINEAR_API_KEY = 'leaked-linear'
    process.env.OPENAI_API_KEY = 'leaked-openai'
    process.env.MONGODB_URI = 'mongodb://leaked'

    try {
      const script = [
        'const leaked = ["LINEAR_API_KEY", "OPENAI_API_KEY", "MONGODB_URI"].some((k) => Boolean(process.env[k]));',
        'process.exit(leaked ? 1 : 0);',
      ].join(' ')
      const result = await runExecGate(makeExecGate(['-e', script]), {
        maxConcurrent: 4,
        allowlist: ALLOWLIST,
      })

      expect(result.decision).toBe('pass')
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  test('rejects forbidden shell binaries at runtime', async () => {
    const result = await runExecGate(
      {
        kind: 'exec',
        command: '/bin/sh',
        args: ['-c', 'exit 0'],
        ownerConsent: { approvedBy: 'owner-1', approvedAt: new Date() },
      },
      { maxConcurrent: 4, allowlist: ['/bin/sh'] },
    )

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('invalid_command')
    expect(result.errored).toBe(true)
  })

  test('kills child process tree on timeout even with grandchild holding stdout open', async () => {
    const script = [
      'const { spawn } = require("node:child_process");',
      'spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "inherit" });',
      'setTimeout(() => {}, 30000);',
    ].join(' ')
    const result = await runExecGate(makeExecGate(['-e', script], 1_000), {
      maxConcurrent: 4,
      allowlist: ALLOWLIST,
    })

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('timeout')
    expect(result.errored).toBe(true)
    expect(getActiveGateCount()).toBe(0)
  })

  test('truncates combined output over 16 KB without crashing', async () => {
    const scriptPath = join(tempDir, 'noisy.js')

    writeFileSync(
      scriptPath,
      'process.stdout.write("a".repeat(20000)); process.stderr.write("b".repeat(20000));\n',
    )
    chmodSync(scriptPath, 0o755)
    const result = await runExecGate(makeExecGate([scriptPath]), {
      maxConcurrent: 4,
      allowlist: ALLOWLIST,
    })

    expect(result.decision).toBe('pass')
    expect(result.outputBytes).toBe(MAX_GATE_OUTPUT_BYTES)
    expect(result.truncated).toBe(true)
  })

  test('fails closed when concurrency limit is reached', async () => {
    const slow = runExecGate(makeExecGate(['-e', 'setTimeout(() => process.exit(0), 250)']), {
      maxConcurrent: 1,
      allowlist: ALLOWLIST,
    })
    const blocked = await runExecGate(makeExecGate(['-e', 'process.exit(0)']), {
      maxConcurrent: 1,
      allowlist: ALLOWLIST,
    })

    expect(blocked.decision).toBe('skip')
    expect(blocked.reason).toBe('concurrency_limit')
    expect(blocked.errored).toBe(true)
    expect((await slow).decision).toBe('pass')
  })
})

describe('runHttpGate', () => {
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url)

      if (url.pathname === '/ok') return new Response('status: changed', { status: 200 })
      if (url.pathname === '/big') return new Response('x'.repeat(24_000), { status: 200 })
      if (url.pathname === '/redirect')
        return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/ok' } })
      if (url.pathname === '/slow') {
        return new Promise((resolve) =>
          setTimeout(() => resolve(new Response('late', { status: 200 })), 2_500),
        )
      }

      return new Response('nope', { status: 204 })
    },
  })

  cleanups.push(() => {
    void server.stop(true)
  })
  const baseUrl = `http://127.0.0.1:${String(server.port)}`

  test('blocks private literal hosts and DNS names resolving to private IPs', async () => {
    const literal = await runHttpGate(
      { kind: 'http', url: 'https://127.0.0.1/ok' },
      { maxConcurrent: 4 },
    )

    expect(literal.decision).toBe('skip')
    expect(literal.reason).toBe('blocked_private_host')
    expect(literal.errored).toBe(true)

    const dnsRebind = await runHttpGate(
      { kind: 'http', url: 'https://127.0.0.1.nip.io/ok' },
      { maxConcurrent: 4, dnsLookup: async () => ['127.0.0.1'] },
    )

    expect(dnsRebind.decision).toBe('skip')
    expect(dnsRebind.reason).toBe('blocked_private_host')
    expect(dnsRebind.errored).toBe(true)

    const v6Nat64 = await runHttpGate(
      { kind: 'http', url: 'https://internal.example.com/ok' },
      { maxConcurrent: 4, dnsLookup: async () => ['64:ff9b::10.0.0.1'] },
    )

    expect(v6Nat64.decision).toBe('skip')
    expect(v6Nat64.reason).toBe('blocked_private_host')
  })

  test('matches status and optional body substring', async () => {
    const pass = await runHttpGate(
      { kind: 'http', url: `${baseUrl}/ok`, expectStatus: 200, expectBodyContains: 'changed' },
      { maxConcurrent: 4, allowPrivateHttpHosts: true },
    )

    expect(pass.decision).toBe('pass')

    const bodyMiss = await runHttpGate(
      { kind: 'http', url: `${baseUrl}/ok`, expectStatus: 200, expectBodyContains: 'missing' },
      { maxConcurrent: 4, allowPrivateHttpHosts: true },
    )

    expect(bodyMiss.decision).toBe('skip')
    expect(bodyMiss.reason).toBe('body_mismatch')
    expect(bodyMiss.errored).toBeUndefined()

    const statusMiss = await runHttpGate(
      { kind: 'http', url: `${baseUrl}/other`, expectStatus: 200 },
      { maxConcurrent: 4, allowPrivateHttpHosts: true },
    )

    expect(statusMiss.decision).toBe('skip')
    expect(statusMiss.reason).toBe('status_mismatch')
    expect(statusMiss.errored).toBeUndefined()
  })

  test('does not follow redirects and caps body at 16 KB', async () => {
    const redirect = await runHttpGate(
      { kind: 'http', url: `${baseUrl}/redirect`, expectStatus: 200 },
      { maxConcurrent: 4, allowPrivateHttpHosts: true },
    )

    expect(redirect.decision).toBe('skip')
    expect(redirect.statusCode).toBe(302)

    const big = await runHttpGate(
      { kind: 'http', url: `${baseUrl}/big`, expectStatus: 200, expectBodyContains: 'x' },
      { maxConcurrent: 4, allowPrivateHttpHosts: true },
    )

    expect(big.decision).toBe('pass')
    expect(big.outputBytes).toBe(MAX_GATE_OUTPUT_BYTES)
    expect(big.truncated).toBe(true)
  })

  test('skips on timeout with errored flag', async () => {
    const result = await runHttpGate(
      { kind: 'http', url: `${baseUrl}/slow`, timeoutMs: 1_000 },
      { maxConcurrent: 4, allowPrivateHttpHosts: true },
    )

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('timeout')
    expect(result.errored).toBe(true)
  })
})
