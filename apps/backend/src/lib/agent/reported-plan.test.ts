import { describe, expect, test } from 'bun:test'

import { compactTranscriptLine } from './db/transcript-read'
import { isReportedPlanPart, reportedPlanText } from './reported-plan'

const reported = {
  type: 'tool-TodoWrite',
  toolCallId: 'acp-plan-0001',
  state: 'output-available',
  input: {
    todos: [
      { content: 'Ler o contrato', status: 'completed' },
      { content: 'Escrever o resumo', status: 'pending' },
    ],
  },
}
const legitimate = { ...reported, toolCallId: 'toolu-01' }

describe('reported plan', () => {
  test('only the checklist the agent reported is told apart, never a call the runtime ran', () => {
    expect(isReportedPlanPart(reported)).toBe(true)
    expect(isReportedPlanPart(legitimate)).toBe(false)
    expect(isReportedPlanPart({ type: 'text', toolCallId: 'acp-plan-1' })).toBe(false)
    expect(isReportedPlanPart(null)).toBe(false)
  })

  test('is told to the reader as a plan, with its steps, and not as a tool', () => {
    expect(reportedPlanText(reported)).toBe(
      '[reported plan, not a tool run: Ler o contrato (completed); Escrever o resumo (pending)]',
    )
    expect(reportedPlanText({ ...reported, input: undefined })).toBe(
      '[reported plan, not a tool run]',
    )
    expect(
      reportedPlanText({ ...reported, input: { todos: [{ content: 'x'.repeat(3000) }] } }),
    ).toBe('[reported plan, not a tool run]')
  })

  test('read_conversation marks it as a plan, while the legitimate TodoWrite stays a tool', () => {
    const line = (part: unknown, includeToolDetails = false) =>
      compactTranscriptLine({ index: 1, role: 'assistant', parts: [part] }, { includeToolDetails })

    expect(line(reported)).toBe(`#1 assistant: ${reportedPlanText(reported)}`)
    expect(line(reported, true)).not.toContain('[tool:')
    expect(line(legitimate)).toBe('#1 assistant: [tool: TodoWrite]')
    expect(line(legitimate, true)).toContain('[tool: TodoWrite]\n  input: {"todos"')
  })
})
