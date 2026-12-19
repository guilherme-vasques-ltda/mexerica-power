import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'bun:test'

import { buildGateChildEnv } from '@/config/mexerica-scheduled-gate'

import { getActiveGateCount } from './concurrency'
import { runExecGate } from './exec-runner'
import { runHttpGate } from './http-runner'
import { MAX_GATE_OUTPUT_BYTES } from './types'

import type { ExecGate, HttpGate } from './types'
import type { HostLookup, pinnedRequest } from '@/lib/net/safe-outbound'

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
  const PUBLIC_IP = '93.184.215.14'

  type RequestInput = Parameters<typeof pinnedRequest>[0]

  function lookupOf(...answers: string[][]) {
    const calls: string[] = []
    const lookup: HostLookup = (hostname) => {
      calls.push(hostname)
      const addresses = answers[Math.min(calls.length - 1, answers.length - 1)] ?? []

      return Promise.resolve(
        addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
      )
    }

    return { lookup, calls }
  }

  function requestReturning(make: (input: RequestInput) => Response | Promise<Response>) {
    const calls: RequestInput[] = []
    const request = (input: RequestInput) => {
      calls.push(input)

      return Promise.resolve(make(input))
    }

    return { request, calls }
  }

  test('blocks private literal hosts and names resolving to private addresses without a request', async () => {
    const { request, calls } = requestReturning(() => new Response('ok'))

    const literal = await runHttpGate(
      { kind: 'http', url: 'https://127.0.0.1/ok' },
      { maxConcurrent: 4, request },
    )

    expect(literal.decision).toBe('skip')
    expect(literal.reason).toBe('blocked_private_host')
    expect(literal.errored).toBe(true)

    for (const answer of [['127.0.0.1'], [PUBLIC_IP, '10.0.0.1'], ['64:ff9b::10.0.0.1']]) {
      const result = await runHttpGate(
        { kind: 'http', url: 'https://gate.example.com/ok' },
        { maxConcurrent: 4, lookup: lookupOf(answer).lookup, request },
      )

      expect(result.decision).toBe('skip')
      expect(result.reason).toBe('blocked_private_host')
    }
    expect(calls).toHaveLength(0)
  })

  test('refuses plain http and embedded credentials without a lookup', async () => {
    const { lookup, calls: lookups } = lookupOf([PUBLIC_IP])
    const { request, calls } = requestReturning(() => new Response('ok'))

    for (const url of ['http://gate.example.com/ok', 'https://u:p@gate.example.com/ok']) {
      const result = await runHttpGate({ kind: 'http', url }, { maxConcurrent: 4, lookup, request })

      expect(result.reason).toBe('invalid_url')
    }
    expect(lookups).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('resolves once and pins the connection to the checked address (DNS rebinding)', async () => {
    const { lookup, calls: lookups } = lookupOf([PUBLIC_IP], ['127.0.0.1'])
    const { request, calls } = requestReturning(() => new Response('status: changed'))

    const result = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/ok', expectBodyContains: 'changed' },
      { maxConcurrent: 4, lookup, request },
    )

    expect(result.decision).toBe('pass')
    expect(lookups).toEqual(['gate.example.com'])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.target.address).toBe(PUBLIC_IP)
    expect(calls[0]?.target.hostname).toBe('gate.example.com')
    expect(calls[0]?.url.hostname).toBe('gate.example.com')
    expect(calls[0]?.headers.get('authorization')).toBeNull()
  })

  test('never sends headers a legacy stored gate still carries', async () => {
    const { request, calls } = requestReturning(() => new Response('ok'))
    const legacy = {
      kind: 'http',
      url: 'https://gate.example.com/ok',
      headers: { Authorization: 'Bearer ficticio' },
    } as HttpGate

    await runHttpGate(legacy, { maxConcurrent: 4, lookup: lookupOf([PUBLIC_IP]).lookup, request })

    expect(calls).toHaveLength(1)
    expect(calls[0]?.headers.get('authorization')).toBeNull()
    expect(JSON.stringify([...(calls[0]?.headers.entries() ?? [])])).not.toContain('ficticio')
  })

  test('matches status and optional body substring', async () => {
    const lookup = lookupOf([PUBLIC_IP]).lookup
    const { request } = requestReturning((input) =>
      input.url.pathname === '/ok'
        ? new Response('status: changed', { status: 200 })
        : new Response(null, { status: 204 }),
    )
    const opts = { maxConcurrent: 4, lookup, request }

    const pass = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/ok', expectBodyContains: 'changed' },
      opts,
    )

    expect(pass.decision).toBe('pass')

    const bodyMiss = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/ok', expectBodyContains: 'missing' },
      opts,
    )

    expect(bodyMiss.decision).toBe('skip')
    expect(bodyMiss.reason).toBe('body_mismatch')
    expect(bodyMiss.errored).toBeUndefined()

    const statusMiss = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/other', expectStatus: 200 },
      opts,
    )

    expect(statusMiss.decision).toBe('skip')
    expect(statusMiss.reason).toBe('status_mismatch')
    expect(statusMiss.errored).toBeUndefined()
  })

  test('does not follow redirects and caps body at 16 KB', async () => {
    const lookup = lookupOf([PUBLIC_IP]).lookup
    const redirectRequest = requestReturning(
      () => new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1/ok' } }),
    )

    const redirect = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/redirect' },
      { maxConcurrent: 4, lookup, request: redirectRequest.request },
    )

    expect(redirect.decision).toBe('skip')
    expect(redirect.statusCode).toBe(302)
    expect(redirectRequest.calls).toHaveLength(1)

    const big = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/big', expectBodyContains: 'x' },
      {
        maxConcurrent: 4,
        lookup,
        request: requestReturning(() => new Response('x'.repeat(24_000))).request,
      },
    )

    expect(big.decision).toBe('pass')
    expect(big.outputBytes).toBe(MAX_GATE_OUTPUT_BYTES)
    expect(big.truncated).toBe(true)
  })

  test('skips on timeout with errored flag', async () => {
    const slow = ((input: RequestInput) =>
      new Promise<Response>((_resolve, reject) => {
        input.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true,
        })
      })) as typeof pinnedRequest

    const result = await runHttpGate(
      { kind: 'http', url: 'https://gate.example.com/slow', timeoutMs: 1_000 },
      { maxConcurrent: 4, lookup: lookupOf([PUBLIC_IP]).lookup, request: slow },
    )

    expect(result.decision).toBe('skip')
    expect(result.reason).toBe('timeout')
    expect(result.errored).toBe(true)
  })
})
