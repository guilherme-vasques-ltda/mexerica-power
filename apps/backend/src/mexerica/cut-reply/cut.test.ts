import { expect, test } from 'bun:test'

import { OpenAbRpcError } from '@/lib/claude-code-preview/acp-refusal-notice'
import { classifyTurn } from '@/lib/push/turn-outcome'

import { cutReplyNotice, handedOnCut, isClaudeCut, isCodexCut, withoutCutLine } from './cut'

// Both lines are what the agents pinned in our image really sent when the model always cut.
const CLAUDE_LINE =
  "API Error: Claude's response exceeded the 128000 output token maximum. To configure this behavior, set the CLAUDE_CODE_MAX_OUTPUT_TOKENS environment variable."
const CODEX_LINE = 'Incomplete response returned, reason: max_output_tokens'

const refused = (message: string) =>
  new OpenAbRpcError(`**Internal Error** (code: -32603)\n${message}`, -32603, {
    code: -32603,
    message,
  })

test('Claude Code says a reply was cut with an error, and only that error is one', () => {
  expect(isClaudeCut(refused(`Internal error: ${CLAUDE_LINE}`))).toBe(true)
  expect(isClaudeCut(refused('Internal error: API Error: 429 rate limited'))).toBe(false)
  expect(isClaudeCut(refused('Internal error: Prompt is too long'))).toBe(false)
  expect(isClaudeCut(new Error(CLAUDE_LINE))).toBe(false)
})

test('Codex says it with a line of its own, never prose that quotes it', () => {
  expect(isCodexCut(`${CODEX_LINE}\n\n`)).toBe(true)
  expect(isCodexCut(`The log says: ${CODEX_LINE}`)).toBe(false)
  expect(isCodexCut('Incomplete response returned, reason: content_filter\n\n')).toBe(false)
  expect(isCodexCut('')).toBe(false)
})

test("the agent's English line leaves the answer, and nothing else does", () => {
  const text = (value: string) => ({ type: 'text' as const, text: value })
  const tool = { type: 'tool-Bash', toolCallId: 't', state: 'output-available' } as never

  expect(withoutCutLine([text(`Part four.${CLAUDE_LINE}`)])).toEqual([text('Part four.')])
  expect(withoutCutLine([text('Partial.'), text(`${CODEX_LINE}\n\n`)])).toEqual([text('Partial.')])
  expect(withoutCutLine([text(`Done.\n\n${CODEX_LINE}`), tool])).toEqual([text('Done.'), tool])
  const whole = [text(`${CODEX_LINE} is the line it wrote.\n`)]

  expect(withoutCutLine(whole)).toBe(whole)
  expect(withoutCutLine([tool])).toEqual([tool])
})

test('a turn a restart handed on is cut when its agent said so, by reason or by its line', () => {
  const said = (text: string) => [{ type: 'text' as const, text }]
  const failed = { error: { message: 'Internal error' } }
  const ended = { result: { stopReason: 'end_turn' } }

  expect(handedOnCut(said('Half'), { stopReason: 'max_tokens' })).toBe(true)
  expect(handedOnCut(said(`Half.${CLAUDE_LINE}`), failed)).toBe(true)
  expect(handedOnCut(said(`Half.\n${CODEX_LINE}\n\n`), ended)).toBe(true)
  expect(handedOnCut(said('Half.'), failed)).toBe(false)
  expect(handedOnCut(said('Whole.'), ended)).toBe(false)
  expect(handedOnCut(said(`The line reads ${CLAUDE_LINE}`), ended)).toBe(false)
  expect(handedOnCut(said(`The log says: ${CODEX_LINE}`), ended)).toBe(false)
  expect(handedOnCut([], ended)).toBe(false)
})

test('the notice carries its code and what Continue sends, in the conversation language', async () => {
  const notice = await cutReplyNotice('s1', 'not-an-account', 'pt-BR')

  expect(notice).toMatchObject({
    type: 'turn-interrupted',
    id: 's1:reply-cut',
    reason: 'error',
    code: 'reply_cut',
    message: 'A resposta foi cortada porque chegou ao limite de tamanho.',
  })
  expect(notice.continueWith).toStartWith('Continue a sua última resposta')
  expect(notice).not.toHaveProperty('cause')
})

test('a push for a cut reply says it was cut, not that it finished', async () => {
  const frame = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
  const frames = [
    frame({ type: 'text-delta', delta: 'Partial.' }),
    frame(await cutReplyNotice('s1', 'not-an-account', 'en')),
    frame({ type: 'atlas-turn-complete' }),
  ]

  expect(classifyTurn({ frames, aborted: false })).toEqual({
    kind: 'failed',
    cause: 'The agent reached its output limit before finishing.',
  })
})
