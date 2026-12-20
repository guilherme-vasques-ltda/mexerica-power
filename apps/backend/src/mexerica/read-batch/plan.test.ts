import { expect, test } from 'bun:test'

import { parseReadPlan, projectResourceCount } from './plan'

test('admits only the named read and a bounded provider selection', () => {
  const read = { tool: 'list_session_resources', provider: 'linear' } as const

  expect(parseReadPlan({ queries: [read] })).toEqual([read])
  for (const queries of [
    [],
    [read, read],
    [{ ...read, sessionId: 'another-session' }],
    [{ ...read, tool: 'unlink_session_resource' }],
    [{ ...read, provider: 'other' }],
    Array.from({ length: 31 }, () => read),
  ])
    expect(parseReadPlan({ queries })).toBeUndefined()
  expect(parseReadPlan({ queries: [read], script: 'fixture' })).toBeUndefined()
})

test('projects only a count and drops all text, IDs, errors and references', () => {
  const fixture = '[vault:FIXTURE]'
  const content = [{ type: 'text' as const, text: fixture }]
  const result = {
    content,
    structuredContent: {
      resources: [
        { provider: 'linear', title: fixture, id: 'fixture-resource' },
        { provider: 'github', title: fixture },
        { provider: 'linear', title: fixture },
      ],
    },
  }

  expect(projectResourceCount(result, 'linear')).toBe(2)
  expect(projectResourceCount({ ...result, isError: true }, 'linear')).toBeUndefined()
  expect(projectResourceCount({ content }, 'linear')).toBeUndefined()
  expect(
    projectResourceCount(
      { content, structuredContent: { resources: Array(1001).fill({ provider: 'linear' }) } },
      'linear',
    ),
  ).toBeUndefined()
})
