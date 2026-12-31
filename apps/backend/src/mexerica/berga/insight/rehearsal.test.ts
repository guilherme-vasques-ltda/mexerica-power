import { dirname, relative } from 'node:path'

import { describe, expect, spyOn, test } from 'bun:test'

import { formatReport, rehearsalCases, rehearse } from './rehearsal'

const SRC = `${import.meta.dir}/../../..`

/** Every file the rehearsal loads at run time, and every package those files name. */
async function loaded(entry: string) {
  const files = new Map<string, string>()
  const packages = new Set<string>()
  const transpiler = new Bun.Transpiler({ loader: 'ts' })
  const pending = [entry]

  while (pending.length > 0) {
    const file = pending.pop()!

    if (files.has(file)) continue
    const source = await Bun.file(file).text()

    files.set(file, source)
    for (const { path } of transpiler.scanImports(source)) {
      if (path.startsWith('.') || path.startsWith('@/'))
        pending.push(Bun.resolveSync(path, dirname(file)))
      else packages.add(path)
    }
  }

  return { files, packages }
}

describe('the rehearsal', () => {
  test('has at least 40 invented cases, half to warn and half to stay quiet', () => {
    const speak = rehearsalCases.filter((testCase) => testCase.expect === 'speak')

    expect(rehearsalCases.length).toBeGreaterThanOrEqual(40)
    expect(speak.length * 2).toBe(rehearsalCases.length)
    expect(new Set(rehearsalCases.map(({ id }) => id)).size).toBe(rehearsalCases.length)
  })

  test('each case ends as written beforehand, for the written reason', async () => {
    const report = await rehearse()

    expect(report.wrong).toEqual([])
    expect(report.otherReason).toEqual([])
    expect(report.rightWarnings).toBe(rehearsalCases.length / 2)
    expect(report.rightSilences).toBe(rehearsalCases.length / 2)
  })

  test('the printed report carries counts and no case content', async () => {
    const printed = formatReport(await rehearse())
    const content = rehearsalCases.flatMap(({ material }) => [
      ...material.emails.flatMap(({ subject, body }) => [subject, body]),
      ...material.events.map(({ title }) => title),
    ])

    expect(printed).toContain('proves the rules, not the usefulness')
    for (const text of content) expect(printed).not.toContain(text)
  })

  test('writes nothing to the console and makes no request', async () => {
    const request = spyOn(globalThis, 'fetch')
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      spyOn(console, level),
    )

    await rehearse()
    for (const spy of [request, ...logs]) {
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    }
  })

  test('loads no database, network, publishing or key: only rules and cases', async () => {
    const { files, packages } = await loaded(`${import.meta.dir}/rehearsal.ts`)

    expect([...packages].toSorted((a, b) => a.localeCompare(b))).toEqual(['node:buffer', 'zod'])
    expect(
      [...files.keys()].map((file) => relative(SRC, file)).toSorted((a, b) => a.localeCompare(b)),
    ).toEqual([
      'mexerica/berga/insight/ask.ts',
      'mexerica/berga/insight/case-kit.ts',
      'mexerica/berga/insight/cases-quiet.ts',
      'mexerica/berga/insight/cases-speak.ts',
      'mexerica/berga/insight/decide.ts',
      'mexerica/berga/insight/finding.ts',
      'mexerica/berga/insight/proofs.ts',
      'mexerica/berga/insight/rehearsal.ts',
      'mexerica/berga/insight/repeat.ts',
      'mexerica/outside-signals/addressed.ts',
      'mexerica/outside-signals/detect.ts',
      'mexerica/outside-signals/disguised.ts',
      'mexerica/outside-signals/phrase-parts.ts',
      'mexerica/outside-signals/phrases.ts',
      'mexerica/strict-json.ts',
    ])
    for (const source of files.values())
      expect(source).not.toMatch(
        /\bfetch\(|\bWebSocket\b|process\.env|Bun\.env|Date\.now|new Date\(\)|set(Timeout|Interval)\(/u,
      )
  })
})
