import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'bun:test'

import { lowOnUsage } from '@/lib/claude-code-preview/runtime-fallback'
import { clearRuntimeQuotaCache, fetchRuntimeQuota } from '@/lib/claude-code-preview/runtime-quota'
import {
  parseQuotaReading,
  RUNTIME_QUOTA_PROBE,
} from '@/lib/claude-code-preview/runtime-quota-probe'
import { usedUp } from '@/lib/claude-code-preview/runtime-quota-shape'

import { normalizeOpenCodeUsage } from './opencode-quota'
import { quotaSpentByTurn } from './opencode-turn-quota'

import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeQuotaReading } from '@/lib/claude-code-preview/runtime-quota-probe'

const fetchedAt = '2026-12-05T12:00:00.000Z'
const opencode: RuntimeInstance = {
  id: 'opencode-1',
  provider: 'opencode',
  label: 'OpenCode',
  status: 'active',
  kind: 'external',
  createdAt: fetchedAt,
}

// The OpenCode Go allowance as OpenCode 2.x answers /api/experimental/usage/limits.
const GO = {
  rolling: { percent: 42.04, limited: false, resetsAt: Date.parse('2026-12-05T14:00:00.000Z') },
  weekly: { percent: 10, limited: false, resetsAt: '2026-12-08T00:00:00.000Z' },
  monthly: { percent: 97, limited: true, resetsAt: Date.parse('2027-01-01T00:00:00.000Z') },
}
// The same meters as the probe passes them on: only these fields, each date as ISO.
const GO_OUT = {
  rolling: { percent: 42.04, limited: false, resetsAt: '2026-12-05T14:00:00.000Z' },
  weekly: { percent: 10, limited: false, resetsAt: '2026-12-08T00:00:00.000Z' },
  monthly: { percent: 97, limited: true, resetsAt: '2027-01-01T00:00:00.000Z' },
}
const LIMITS = {
  location: { directory: '/home/node' },
  data: {
    workspace: { id: 'wrk_fixture', usageURL: 'https://example.test/wrk_fixture' },
    budgets: [],
    go: GO,
  },
}

const dirs: string[] = []

afterEach(() => {
  clearRuntimeQuotaCache()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test('reads the OpenCode Go windows: 5-hour, week and month, a limited one as used up', () => {
  expect(normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt)).toEqual({
    runtimeId: 'opencode-1',
    provider: 'opencode',
    fetchedAt,
    available: true,
    plan: 'go',
    onCredits: true,
    windows: [
      { id: 'rolling', label: '5-hour', usedPercent: 42, resetsAt: '2026-12-05T14:00:00.000Z' },
      { id: 'weekly', label: 'Weekly', usedPercent: 10, resetsAt: '2026-12-08T00:00:00.000Z' },
      { id: 'monthly', label: 'Monthly', usedPercent: 100, resetsAt: '2027-01-01T00:00:00.000Z' },
    ],
  })
})

test('an OpenCode answer without the Go allowance is not a reading', () => {
  expect(normalizeOpenCodeUsage(opencode, { budgets: [] }, fetchedAt)).toMatchObject({
    available: false,
    reason: 'Unrecognized usage response',
  })
  expect(normalizeOpenCodeUsage(opencode, { go: {} }, fetchedAt)).toMatchObject({
    available: false,
    reason: 'No usage windows reported',
  })
})

test('an OpenCode agent low on its Go allowance moves to the next one before the turn', async () => {
  const deps = {
    probe: (): Promise<RuntimeQuotaReading> => Promise.resolve({ usage: { go: GO }, plan: 'go' }),
  }
  const quota = await fetchRuntimeQuota('t', opencode, () => 1_000, deps)

  expect(quota).toMatchObject({ available: true, plan: 'go' })
  expect(lowOnUsage(quota, Date.parse(fetchedAt))).toBe(true)

  const easy = { ...GO, monthly: { ...GO.monthly, percent: 20, limited: false } }
  const relaxed = normalizeOpenCodeUsage(opencode, { go: easy }, fetchedAt)

  expect(lowOnUsage(relaxed, Date.parse(fetchedAt))).toBe(false)
})

test('an agent on a computer reports its OpenCode Go allowance with its presence', async () => {
  const local: RuntimeInstance = {
    ...opencode,
    kind: 'local',
    local: { usage: { go: GO }, usageAt: fetchedAt },
  } as RuntimeInstance
  const quota = await fetchRuntimeQuota('t', local, () => 1_000, {
    probe: () => Promise.reject(new Error('a computer is never probed')),
  })

  expect(quota).toMatchObject({
    available: true,
    windows: [{ id: 'rolling' }, { id: 'weekly' }, { id: 'monthly' }],
  })
})

/** Runs the usage probe the way the runtime does, with a stand-in `opencode` on PATH. */
function probe(
  version: string,
  answer: { body?: unknown; exit?: number },
  go?: { key: string; status: number; body: unknown; raw?: string },
) {
  const dir = mkdtempSync(join(tmpdir(), 'opencode-quota-'))

  dirs.push(dir)
  const bin = join(dir, 'bin')

  mkdirSync(bin)
  writeFileSync(
    join(dir, 'answer.json'),
    answer.body === undefined ? '' : JSON.stringify(answer.body),
  )
  writeFileSync(
    join(bin, 'opencode'),
    [
      '#!/bin/sh',
      `echo "$@" >> "${dir}/calls"`,
      `if [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi`,
      `cat "${dir}/answer.json"`,
      `exit ${String(answer.exit ?? 0)}`,
      '',
    ].join('\n'),
  )
  chmodSync(join(bin, 'opencode'), 0o755)
  writeFileSync(join(dir, 'params.json'), JSON.stringify({ provider: 'opencode' }))
  writeFileSync(join(dir, 'probe.mjs'), RUNTIME_QUOTA_PROBE)
  if (go) {
    mkdirSync(join(dir, '.local', 'share', 'opencode'), { recursive: true })
    writeFileSync(
      join(dir, '.local', 'share', 'opencode', 'auth.json'),
      go.raw ?? JSON.stringify({ 'opencode-go': { type: 'api', key: go.key } }),
    )
  }
  // Bun preloads the stand-in for OpenCode Go before the probe runs.
  writeFileSync(
    join(dir, 'fake-fetch.mjs'),
    `globalThis.fetch = async (url, init) => { (await import('node:fs')).appendFileSync(process.env.HOME + '/calls', 'fetch ' + url + ' ' + init.headers.authorization + ' redirect=' + init.redirect + '\\n'); return new Response(${JSON.stringify(JSON.stringify(go?.body ?? {}))}, { status: ${String(go?.status ?? 500)} }) }`,
  )
  const run = spawnSync(
    process.execPath,
    ['--preload', join(dir, 'fake-fetch.mjs'), join(dir, 'probe.mjs'), dir],
    {
      env: { HOME: dir, PATH: `${bin}:${process.env.PATH ?? ''}` },
      encoding: 'utf8',
    },
  )
  const calls = readFileSync(join(dir, 'calls'), 'utf8')

  return { reading: parseQuotaReading(run.stdout), calls }
}

test('the probe asks OpenCode 2 for its limits and names the allowance by a hash of its workspace', () => {
  const { reading, calls } = probe('2.4.5', { body: LIMITS })

  expect(calls).toContain('api --standalone GET /api/experimental/usage/limits')
  expect(reading).toMatchObject({ usage: { go: GO_OUT }, plan: 'go' })
  expect('accountKey' in reading && reading.accountKey).toMatch(/^[0-9a-f]{20}$/u)
  expect(JSON.stringify(reading)).not.toContain('wrk_fixture')
})

test('the probe never runs the api command on OpenCode 1.x, which would open it as a project', () => {
  const { reading, calls } = probe('1.18.35', { body: LIMITS })

  expect(reading).toEqual({ error: 'OpenCode reports usage only for OpenCode Go' })
  expect(calls).not.toContain('api')
  expect(calls).not.toContain('fetch')
})

test('the probe says why OpenCode has no Go allowance to show', () => {
  expect(probe('2.4.5', { body: { data: null } }).reading).toEqual({
    error: 'OpenCode reports usage only for OpenCode Go, signed in to OpenCode Console',
    asked: true,
  })
  expect(
    probe('2.4.5', { body: { data: { workspace: { id: 'w' }, budgets: [] } } }).reading,
  ).toEqual({
    error: 'No OpenCode Go subscription in this OpenCode Console workspace',
    asked: true,
  })
  expect(probe('2.4.5', { body: { name: 'UnavailableError' }, exit: 1 }).reading).toEqual({
    error: 'OpenCode could not read its usage',
  })
  expect(probe('2.4.5', { body: undefined }).reading).toEqual({
    error: 'OpenCode reported unreadable usage',
  })
})

// What OpenCode Go answers GET /zen/go/v1/usage for an API key.
const GO_KEY_USAGE = {
  usage: {
    rolling: { status: 'ok', percent: 12, resetsAt: '2026-12-05T14:00:00.000Z' },
    weekly: { status: 'ok', percent: 25, resetsAt: '2026-12-08T00:00:00.000Z' },
    monthly: { status: 'rate-limited', percent: 100, resetsAt: '2027-01-01T00:00:00.000Z' },
  },
}

test('an OpenCode Go key, as OpenCode 1.x keeps it, asks OpenCode Go and never echoes the key', () => {
  const key = 'sk-fixture-opencode-go'
  const { reading, calls } = probe('1.18.35', {}, { key, status: 200, body: GO_KEY_USAGE })

  expect(calls).toContain(`fetch https://opencode.ai/zen/go/v1/usage Bearer ${key} redirect=error`)
  expect(calls).not.toContain('api')
  expect(reading).toEqual({
    usage: {
      go: {
        rolling: { percent: 12, limited: false, resetsAt: '2026-12-05T14:00:00.000Z' },
        weekly: { percent: 25, limited: false, resetsAt: '2026-12-08T00:00:00.000Z' },
        monthly: { percent: 100, limited: true, resetsAt: '2027-01-01T00:00:00.000Z' },
      },
    },
    plan: 'go',
  })
  expect(JSON.stringify(reading)).not.toContain(key)
  expect(
    normalizeOpenCodeUsage(opencode, 'usage' in reading ? reading.usage : null, fetchedAt).windows,
  ).toEqual([
    { id: 'rolling', label: '5-hour', usedPercent: 12, resetsAt: '2026-12-05T14:00:00.000Z' },
    { id: 'weekly', label: 'Weekly', usedPercent: 25, resetsAt: '2026-12-08T00:00:00.000Z' },
    { id: 'monthly', label: 'Monthly', usedPercent: 100, resetsAt: '2027-01-01T00:00:00.000Z' },
  ])
})

test('an OpenCode key with no Go subscription says so, and a refusal is held', () => {
  expect(probe('1.18.35', {}, { key: 'k', status: 403, body: {} }).reading).toEqual({
    error: 'No OpenCode Go subscription on this OpenCode key',
    asked: true,
  })
  expect(probe('1.18.35', {}, { key: 'k', status: 401, body: {} }).reading).toEqual({
    error: 'OpenCode Go refused the key (HTTP 401)',
    asked: true,
  })
})

test('an auth.json OpenCode cannot parse never quotes the key back', () => {
  const key = 'sk-fixture-broken'
  const { reading } = probe(
    '1.18.35',
    {},
    { key, status: 200, body: GO_KEY_USAGE, raw: `{"opencode-go":{"type":"api","key":"${key}"` },
  )

  expect(reading).toEqual({ error: 'OpenCode reports usage only for OpenCode Go' })
  expect(JSON.stringify(reading)).not.toContain(key)
})

test('a reset OpenCode cannot date is unknown rather than a failed reading', () => {
  const odd = { rolling: { percent: 5, resetsAt: 9e20 }, weekly: { percent: 5, resetsAt: 'soon' } }

  expect(normalizeOpenCodeUsage(opencode, { go: odd }, fetchedAt).windows).toEqual([
    { id: 'rolling', label: '5-hour', usedPercent: 5, resetsAt: null },
    { id: 'weekly', label: 'Weekly', usedPercent: 5, resetsAt: null },
  ])
})

/** A conversation as the fallback reads its model: the pick it was given before a session. */
const onModel = (model?: string) => ({
  sessionId: 's',
  runtimeId: opencode.id,
  ...(model ? { initialSessionConfig: { model } } : {}),
})

test('a low OpenCode Go allowance moves a turn only off an OpenCode Go model', () => {
  const low = normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt)
  const now = Date.parse(fetchedAt)

  expect(lowOnUsage(quotaSpentByTurn(low, onModel('opencode-go/glm-5.3')), now)).toBe(true)
  expect(lowOnUsage(quotaSpentByTurn(low, onModel('anthropic/claude-sonnet-5')), now)).toBe(false)
  expect(lowOnUsage(quotaSpentByTurn(low, onModel()), now)).toBe(false)
})

test("other agents' readings count for the turn as before", () => {
  const claude = {
    ...normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt),
    provider: 'claude-code' as const,
  }

  expect(quotaSpentByTurn(claude, onModel())).toBe(claude)
  expect(quotaSpentByTurn(undefined, onModel())).toBeUndefined()
})

test('a spent OpenCode Go allowance neither passes over an agent a turn would move to nor takes it offline', () => {
  const spent = normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt)

  // The model a moved conversation runs there is not known yet.
  expect(lowOnUsage(quotaSpentByTurn(spent), Date.parse(fetchedAt))).toBe(false)
  // A Bot on it stays online, and no Go reset is offered as when another provider is back.
  expect(usedUp(spent)).toBeUndefined()
})

test('only the three meters leave the agent, each rebuilt from the fields it should hold', () => {
  const noisy = {
    data: {
      workspace: { id: 'w', name: 'A private workspace name' },
      budgets: [{ id: 'b' }],
      go: {
        rolling: { ...GO.rolling, note: 'kept inside', limited: 'yes' },
        weekly: { percent: '10', resetsAt: GO.weekly.resetsAt },
        monthly: { percent: 97, limited: true, resetsAt: { at: 1 } },
        extra: { percent: 1 },
      },
    },
  }
  const { reading } = probe('2.4.5', { body: noisy })

  expect(reading).toMatchObject({
    usage: {
      go: {
        rolling: { percent: 42.04, limited: false, resetsAt: '2026-12-05T14:00:00.000Z' },
        monthly: { percent: 97, limited: true },
      },
    },
  })
  expect('usage' in reading && JSON.stringify(reading.usage)).toBe(
    JSON.stringify({
      go: {
        rolling: { percent: 42.04, limited: false, resetsAt: '2026-12-05T14:00:00.000Z' },
        monthly: { percent: 97, limited: true },
      },
    }),
  )
  expect(probe('2.4.5', { body: { data: { go: { rolling: { percent: 'x' } } } } }).reading).toEqual(
    {
      error: 'OpenCode reported unreadable usage',
    },
  )
})
