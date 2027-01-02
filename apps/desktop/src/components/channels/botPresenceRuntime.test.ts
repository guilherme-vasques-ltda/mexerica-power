// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'node:test'

import { failedReplyNotice } from './botPresenceRuntime.ts'

const noop = () => null

// #7045: a Bot's own chat said nothing when its reply failed; only the sidebar's mark did.
const failed = (message: string | undefined, extra: object = {}) => ({
  schemaVersion: 2,
  state: 'idle' as const,
  phase: 'failed',
  label: 'Request failed',
  lastOutcome: { result: null, error: message === undefined ? null : { message } },
  ...extra,
})

const said = (message?: string) => failedReplyNotice(failed(message), false)?.text

test("a Bot's own chat names why its last reply failed, never in the provider's words", () => {
  const cases: [string | undefined, string][] = [
    // DeepSeek Harness with no API key for the provider route it was set to use.
    [
      '**Internal Error** (code: -32603)\nInternal error: turn failed: llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY through the credentials service (the web Models page writes it), or export DEEPSEEK_API_KEY in the launching environment',
      'The provider rejected the access key or the sign-in',
    ],
    [
      'API Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 210000 tokens > 200000 maximum"}}',
      'The conversation is too long for the model',
    ],
    ['Conversation history too large to compact', 'The conversation is too long for the model'],
    [
      'Session too large to compact - context exceeds model limit even after stripping media',
      'The conversation is too long for the model',
    ],
    [
      'Internal error\n> Error running remote compact task: Quota exceeded. Check your plan and billing details.',
      'Usage limit reached',
    ],
    ['API Error: Unable to connect to API (ECONNRESET)', 'Couldn’t reach the model provider'],
    [
      'Internal error: turn failed: DeepSeek Messages transport failed',
      'Couldn’t reach the model provider',
    ],
    [
      'Internal error: ConnectionRefused: Unable to connect. Is the computer able to access the url?',
      'Couldn’t reach the model provider',
    ],
    ['Internal error: Credit balance is too low', 'Usage limit reached'],
    ['Tool wrote: Credit balance is too low', 'Something went wrong'],
    [
      'litellm.BadRequestError: Invalid model name passed in model=gpt-9 at https://llm.internal/v1',
      'The model isn’t available',
    ],
    ['spawn /usr/local/bin/claude ENOENT', 'The AI couldn’t start'],
    [
      '**Agent Output**\nError: Standalone server exited before reporting readiness\n    at <anonymous> (B:/~BUN/root/chunk-6ba1690c.js:2:1020)',
      'The AI couldn’t start',
    ],
    [
      'OpenCode could not start. Send your message again. If it keeps failing, update OpenCode on the computer or choose another AI for the Bot.',
      'The AI couldn’t start',
    ],
    ["Internal error: You've hit your 5-hour limit · resets 3pm", 'Usage limit reached'],
    [
      'Internal error: API Error: 400 You have reached your specified workspace API usage limits.',
      'Usage limit reached',
    ],
    ['Your API project has reached its spend limit.', 'Usage limit reached'],
    ['Insufficient Balance', 'Usage limit reached'],
    [
      'Internal error\n> Your workspace is out of credits. Request sample-id.',
      'Usage limit reached',
    ],
    [
      'The model provider refused the request: Free usage exceeded, subscribe to Go',
      'Usage limit reached',
    ],
    ['This request requires more credits, or fewer max_tokens.', 'Usage limit reached'],
    [
      "Internal error: Prompt tokens limit exceeded: 42000 > 12000. To increase, visit https://openrouter.ai/workspaces/example-workspace/keys/0123456789abcdef and adjust the key's total limit",
      'Usage limit reached',
    ],
    [
      'Internal error: The model provider refused the request: Prompt tokens limit exceeded: 42000 > 12000.',
      'Usage limit reached',
    ],
    ['Tool says: Free usage exceeded', 'Something went wrong'],
    [
      'Internal error: turn failed: Insufficient Balance (request_id: sample-request)',
      'Usage limit reached',
    ],
    ['Found a report about Insufficient Balance', 'Something went wrong'],
    ['Tool wrote: Insufficient Balance', 'Something went wrong'],
    ['turn failed: Insufficient Balance Check Failed', 'Something went wrong'],
    [
      '**Internal Error** (code: -32603) Internal error > unexpected status 401 Unauthorized: Incorrect API key provided: sk-inval***-key., url: https://api.openai.com/v1/responses',
      'The provider rejected the access key or the sign-in',
    ],
    ['Authentication required', 'The provider rejected the access key or the sign-in'],
    [
      '**Internal Error** (code: -32603)\nInternal error: This model is not available in your country\n> {"errorName":"APIError","service":"session"}',
      'The model isn’t available',
    ],
    // Claude Code signed in with a Claude subscription it can no longer use.
    [
      '**Internal Error** (code: -32603)\nInternal error: Claude Code can\'t use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)\n> {"errorKind":"oauth_org_not_allowed"}',
      'The provider rejected the access key or the sign-in',
    ],
    // Anything else is not guessed at, and its text stays out of the chat.
    ['upstream request req_123 failed at https://proxy.internal', 'Something went wrong'],
    ['model gpt-x: tool use not supported', 'Something went wrong'],
    [undefined, 'Something went wrong'],
  ]

  for (const [message, reason] of cases)
    assert.equal(said(message), `Couldn’t reply: ${reason}`, message)
  assert.equal(failedReplyNotice(failed('x'), false)?.kind, 'failed')
})

test("the Bot's owner can switch its runtime from the notice, unless the chat is too long", () => {
  let opened = 0
  const notice = failedReplyNotice(failed('Authentication required'), true, () => opened++)

  assert.equal(notice?.action?.label, 'Switch AI')
  notice?.action?.run()
  assert.equal(opened, 1)
  assert.equal(failedReplyNotice(failed('Authentication required'), false, noop)?.action, null)
  assert.equal(failedReplyNotice(failed('prompt is too long'), true, noop)?.action, null)
})

test('a resting, working or unreachable Bot gets no failure notice', () => {
  assert.equal(failedReplyNotice(undefined, true), undefined)
  assert.equal(failedReplyNotice(failed('x', { phase: 'idle' }), true), undefined)
  assert.equal(
    failedReplyNotice(failed('x', { state: 'active', phase: 'thinking' }), true),
    undefined,
  )
  assert.equal(failedReplyNotice(failed('x', { state: 'disconnected' }), true), undefined)
  assert.equal(failedReplyNotice(failed('x', { state: 'unsupported' }), true), undefined)
})
