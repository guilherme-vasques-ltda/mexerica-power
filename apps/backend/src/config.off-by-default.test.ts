// Mexerica: a feature that ships switched off says why, and until when that is decided, unless it stays
// off for good. The list is config/off-by-default.json. A day that passed is told, never a failure.
// This test only reads the code and the list; it switches nothing.
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import list from './config/off-by-default.json'

type Entry = {
  reason: string
  decideBy: string
}

type OffList = {
  /** Off by default, each with its reason and the day to decide: ship it on, or remove it. */
  flags: Record<string, Entry>
  /** Decided to stay off by default, each with its reason. No day. */
  kept: Record<string, string>
  /** Lists of teams or people that leave the feature open to everyone while empty, so not off. */
  openWhenEmpty: string[]
  /** Off since before this test, with no reason or date written. Only shrinks. */
  before: string[]
}

// A list of who may use a feature starts empty, which is off unless "openWhenEmpty" says otherwise.
const WHO_LIST = /_(?:TEAMS|PILOT|USERS|ACCOUNTS)$/u
const LIST_READ = /\boptional(?:List)?\(\s*['"]([A-Z][A-Z0-9_]+)['"]/gu

const LIST = 'apps/backend/src/config/off-by-default.json'
const WARN_DAYS = 14
const DAY = 86_400_000

const COMMENT_LINE = /^\s*(?:\/\/|\/?\*)/u

// A fallback other than a plain `true` counts as off, as in `bool('A', bool('B', false))`.
const OFF_READS = [
  /\bbool\(\s*['"]([A-Z][A-Z0-9_]+)['"]\s*,(?!\s*true\b)/gu,
  /\boptional\(\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\)\s*===?\s*['"](?:true|1|on|yes)['"]/gu,
  /\boptional\(\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\)\s*\?\?\s*['"]off['"]/gu,
  /\bprocess\.env(?:\.|\[\s*['"])([A-Z][A-Z0-9_]+)(?:['"]\s*\])?\s*===?\s*['"](?:true|1|on|yes)['"]/gu,
]

function offFlags(source: string): string[] {
  const code = source
    .split('\n')
    .filter((line) => !COMMENT_LINE.test(line))
    .join('\n')

  const keys = (read: RegExp) => [...code.matchAll(read)].map((match) => match[1]!)
  const found = [...OFF_READS.flatMap(keys), ...keys(LIST_READ).filter((key) => WHO_LIST.test(key))]

  return [...new Set(found)].sort((a, b) => a.localeCompare(b))
}

function isDay(value: string): boolean {
  const time = Date.parse(value)

  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

const daysLeft = ({ decideBy }: Entry, today: string) =>
  Math.round((Date.parse(decideBy) - Date.parse(today)) / DAY)

function problems(off: string[], { flags, kept, openWhenEmpty, before }: OffList): string[] {
  const known = new Set([...Object.keys(flags), ...Object.keys(kept), ...openWhenEmpty, ...before])
  const inCode = new Set(off)

  const unlisted = off
    .filter((flag) => !known.has(flag))
    .map(
      (flag) =>
        `${flag} ships switched off and nobody wrote why. Ship it on, or add it to "flags" in ${LIST} with a reason and the day by which someone decides (decideBy, YYYY-MM-DD).${WHO_LIST.test(flag) ? ' If everyone has the feature while this list is empty, add it to "openWhenEmpty" instead.' : ''}`,
    )

  const gone = [...known]
    .filter((flag) => !inCode.has(flag))
    .map((flag) => `${flag} no longer ships switched off. Delete its entry from ${LIST}.`)

  const entries = Object.entries(flags).flatMap(([flag, entry]) => {
    if (!entry.reason.trim())
      return [`${flag} has no reason in ${LIST}. Say in one sentence why it ships switched off.`]
    if (!isDay(entry.decideBy)) {
      return [`${flag} has no valid decideBy in ${LIST}. Write a day as YYYY-MM-DD.`]
    }

    return []
  })

  const reasonless = Object.entries(kept)
    .filter(([, reason]) => !reason.trim())
    .map(([flag]) => `${flag} has no reason in ${LIST}. Say in one sentence why it stays off.`)

  return [...unlisted, ...gone, ...entries, ...reasonless]
}

function due({ flags }: OffList, today: string): string[] {
  return Object.entries(flags)
    .filter(([, entry]) => daysLeft(entry, today) <= WARN_DAYS)
    .map(([flag, entry]) =>
      daysLeft(entry, today) < 0
        ? `${flag}: was to be decided by ${entry.decideBy}. Ask the maintainer.`
        : `${flag}: decide by ${entry.decideBy}.`,
    )
}

function backendSource(): string {
  return readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))
    .join('\n')
}

function desktopOffFlags(): string[] {
  const code = readFileSync(
    join(
      import.meta.dir,
      '../../desktop/electron/main/mexerica/skyberga/corner-browser/send/availability.ts',
    ),
    'utf8',
  )

  return [...code.matchAll(/^export const ([A-Z][A-Z0-9_]+) = false$/gmu)].map((match) => match[1]!)
}

test('every feature that ships switched off has a reason and a day to decide', () => {
  const today = new Date().toISOString().slice(0, 10)
  const waiting = due(list, today)

  if (waiting.length > 0) {
    const notice = ['Features switched off and waiting for a decision:', ...waiting].join('\n- ')

    console.warn(notice)
    // The unit test step hides the output of what passes, so the notice also goes on the run's page.
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${notice}\n`)
    }
  }
  const found = problems([...offFlags(backendSource()), ...desktopOffFlags()], list)

  expect(found, found.join('\n')).toEqual([])
  // It reads every source file, which takes longer than the default 5 s on a busy machine.
}, 30_000)

describe('the check itself', () => {
  const entry = { reason: 'Waits for a test.', decideBy: '2027-01-31' }
  const listed = {
    flags: { A_FLAG: entry },
    kept: { KEPT_FLAG: 'An option for own servers.' },
    openWhenEmpty: ['OPEN_TEAMS'],
    before: ['OLD_FLAG'],
  }
  const off = ['A_FLAG', 'KEPT_FLAG', 'OLD_FLAG', 'OPEN_TEAMS']

  test('passes with every flag listed', () => {
    expect(problems(off, listed)).toEqual([])
  })

  test('refuses a new flag nobody explained', () => {
    const [message, ...rest] = problems([...off, 'NEW_FLAG'], listed)

    expect(rest).toEqual([])
    expect(message).toContain('NEW_FLAG ships switched off and nobody wrote why')
  })

  test('refuses a new pilot by list nobody explained', () => {
    const pilot = offFlags("teams: optionalList('NEW_THING_TEAMS'), hosts: optionalList('HOSTS')")
    const [message, ...rest] = problems([...off, ...pilot], listed)

    expect(rest).toEqual([])
    expect(message).toContain('NEW_THING_TEAMS ships switched off and nobody wrote why')
    expect(message).toContain('openWhenEmpty')
  })

  test('refuses an empty reason and an impossible day', () => {
    const withEntry = (change: Partial<Entry>) => ({
      ...listed,
      flags: { A_FLAG: { ...entry, ...change } },
    })

    expect(problems(off, withEntry({ reason: ' ' }))[0]).toContain('has no reason')
    expect(problems(off, withEntry({ decideBy: '2027-02-31' }))[0]).toContain('no valid decideBy')
    expect(problems(off, { ...listed, kept: { KEPT_FLAG: ' ' } })[0]).toContain('has no reason')
  })

  test('refuses an entry whose flag is gone or ships on', () => {
    expect(problems(['A_FLAG', 'KEPT_FLAG', 'OPEN_TEAMS'], listed)[0]).toContain('Delete its entry')
  })

  test('tells from 14 days before, and on after the day passed', () => {
    expect(due(listed, '2027-01-16')).toEqual([])
    expect(due(listed, '2027-01-17')).toEqual(['A_FLAG: decide by 2027-01-31.'])
    expect(due(listed, '2027-03-01')).toEqual([
      'A_FLAG: was to be decided by 2027-01-31. Ask the maintainer.',
    ])
  })

  test('sees the ways the code reads a flag that starts off', () => {
    const source = [
      "a: bool('ONE', false),",
      "b: bool(\n  'TWO',\n  bool('THREE', false),\n),",
      "c: optional('FOUR') === 'true',",
      "d: process.env.FIVE === '1' || process.env['SIX'] === 'true',",
      "e: bool('SHIPS_ON', true), f: optional('A_VALUE'),",
      "// bool('IN_A_COMMENT', false)",
    ].join('\n')

    expect(offFlags(source)).toEqual(['FIVE', 'FOUR', 'ONE', 'SIX', 'THREE', 'TWO'])
  })
})
