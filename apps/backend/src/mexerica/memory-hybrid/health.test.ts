import { expect, spyOn, test } from 'bun:test'

import { noteSemanticFallback } from './health'

test('fallbacks are counted and logged at most once per window, without content', () => {
  const lines: string[] = []
  const spy = spyOn(console, 'warn').mockImplementation((line: string) => {
    lines.push(line)
  })

  try {
    const start = Date.now() + 3_600_000

    noteSemanticFallback(start)
    noteSemanticFallback(start + 1000)
    noteSemanticFallback(start + 2000)
    expect(lines).toHaveLength(1)
    noteSemanticFallback(start + 600_000)
    expect(lines).toHaveLength(2)
    const row = JSON.parse(lines[1]!) as Record<string, unknown>

    expect(row).toMatchObject({ event: 'memory.semantic_fallback', fallbacks: 3 })
    expect(new Set(Object.keys(row))).toEqual(
      new Set(['event', 'fallbacks', 'level', 'total', 'ts']),
    )
  } finally {
    spy.mockRestore()
  }
})
