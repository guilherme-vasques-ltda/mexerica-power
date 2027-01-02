// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { CodexTurnFailedError } from './codex-turn-failure'
import {
  acpErrorCode,
  claudeNotice,
  isRuntimeAuthRequired,
  settlePendingCall,
  turnFailureCause,
  OpenAbRpcError,
  runtimeUsageExhaustedMessage,
} from './openab-acp-errors'
import { outOfUsageUntilReset, resentAfter } from './runtime-refusal'

describe('outOfUsageUntilReset', () => {
  const wrapped = (notice: string) =>
    new OpenAbRpcError(`**Internal Error** (code: -32603)\nInternal error: ${notice}`, -32603)

  test('provider credit refusals do not wait for a reset or expose provider details', () => {
    const codex = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error\n> Your workspace is out of credits. Request sample-id.',
      -32603,
      { code: -32603, message: 'Internal error' },
    )
    const cases = [
      [codex, 'Your workspace is out of credits'],
      [
        wrapped('The model provider refused the request: Free usage exceeded, subscribe to Go'),
        'The model provider refused the request: Free usage exceeded',
      ],
      [
        wrapped('This request requires more credits, or fewer max_tokens. Request sample-id.'),
        'This request requires more credits',
      ],
    ] as const

    for (const [error, message] of cases) {
      expect(turnFailureCause(error)).toBe('usage_limit')
      expect(runtimeUsageExhaustedMessage(error)).toBe(message)
      expect(outOfUsageUntilReset(error)).toBe(false)
    }
    expect(turnFailureCause(wrapped('Tool says: Free usage exceeded'))).toBe('other')
  })

  test('an OpenRouter prompt-token limit refusal is out of usage without exposing its key management URL', () => {
    const raw =
      "Prompt tokens limit exceeded: 42000 > 12000. To increase, visit https://openrouter.ai/workspaces/example-workspace/keys/0123456789abcdef and adjust the key's total limit"

    for (const notice of [raw, `The model provider refused the request: ${raw}`]) {
      const refused = wrapped(notice)
      const shown = runtimeUsageExhaustedMessage(refused)

      expect(turnFailureCause(refused)).toBe('usage_limit')
      expect(outOfUsageUntilReset(refused)).toBe(false)
      expect(shown).toContain('no usage left')
      expect(shown).toContain('switch to another agent')
      expect(shown).not.toContain('example-workspace')
      expect(shown).not.toContain('0123456789abcdef')
      expect(shown).not.toContain('/workspaces/')
      expect(shown).not.toContain("adjust the key's total limit")
    }
  })

  test('a credit refusal keeps its short credit prefix even with an OpenRouter management link', () => {
    const refused = wrapped(
      'This request requires more credits, or fewer max_tokens. Visit https://openrouter.ai/workspaces/example-workspace/keys/0123456789abcdef',
    )
    const shown = runtimeUsageExhaustedMessage(refused)

    expect(turnFailureCause(refused)).toBe('usage_limit')
    expect(outOfUsageUntilReset(refused)).toBe(false)
    expect(shown).toBe('This request requires more credits')
    expect(shown).not.toContain('wait for its allowance')
    expect(shown).not.toContain('example-workspace')
    expect(shown).not.toContain('0123456789abcdef')
  })

  test('a spent OpenRouter key notice carrying a workspace URL falls back to the plain out-of-usage sentence', () => {
    const refused = wrapped(
      'Key limit exceeded (total limit). Visit https://openrouter.ai/workspaces/example-workspace/keys/0123456789abcdef to increase.',
    )
    const shown = runtimeUsageExhaustedMessage(refused)

    expect(turnFailureCause(refused)).toBe('usage_limit')
    expect(shown).toContain('no usage left')
    expect(shown).not.toContain('example-workspace')
    expect(shown).not.toContain('0123456789abcdef')
    // A total limit never resets, so nobody is told to wait for it.
    expect(shown).not.toContain('reset')
  })

  test('an Anthropic API account out of credit is out of usage with no reset', () => {
    const error = wrapped('Credit balance is too low')

    expect(turnFailureCause(error)).toBe('usage_limit')
    expect(runtimeUsageExhaustedMessage(error)).toBe('Credit balance is too low')
    expect(outOfUsageUntilReset(error)).toBe(false)
  })

  test('a provider key past its total limit has no reset to wait for; a periodic one does', () => {
    for (const lead of ['', 'The model provider refused the request: '])
      for (const spent of [
        (limit: string) => `Key limit exceeded (${limit} limit): $1.01 of $1.00`,
        (limit: string) =>
          `Prompt tokens limit exceeded: 42000 > 12000. To increase, visit https://openrouter.ai/keys and adjust the key's ${limit} limit`,
      ]) {
        const refused = (limit: string) => wrapped(`${lead}${spent(limit)}`)

        expect(turnFailureCause(refused('total'))).toBe('usage_limit')
        expect(outOfUsageUntilReset(refused('total'))).toBe(false)
        for (const period of ['daily', 'weekly', 'monthly'])
          expect(outOfUsageUntilReset(refused(period))).toBe(true)
      }
  })

  test('Codex out of API quota is out of usage with no reset, compacting or not', () => {
    for (const lead of ['', 'Error running remote compact task: ']) {
      const refused = new OpenAbRpcError(
        `**Internal Error** (code: -32603)\nInternal error\n> ${lead}Quota exceeded. Check your plan and billing details.`,
        -32603,
        { code: -32603, message: 'Internal error' },
      )

      expect(turnFailureCause(refused)).toBe('usage_limit')
      expect(runtimeUsageExhaustedMessage(refused)).toBe(
        'Quota exceeded. Check your plan and billing details',
      )
      expect(outOfUsageUntilReset(refused)).toBe(false)
    }
  })

  test('an Anthropic API spend limit is out of usage until it resets', () => {
    for (const scope of ['', 'workspace ']) {
      const notice = `API Error: 400 You have reached your specified ${scope}API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.`

      expect(turnFailureCause(wrapped(notice))).toBe('usage_limit')
      expect(runtimeUsageExhaustedMessage(wrapped(notice))).toBe(notice)
      expect(outOfUsageUntilReset(wrapped(notice))).toBe(true)
    }
  })

  test('Codex at an API spend limit is out of usage until the reset, compacting or not', () => {
    for (const lead of ['', 'Error running remote compact task: '])
      for (const scope of ['key', 'project', 'organization']) {
        const notice = `Your API ${scope} has reached its spend limit.`
        // codex-acp streams it as text and answers `end_turn`.
        const failed = new CodexTurnFailedError(`${lead}${notice}\n\n`)

        expect(turnFailureCause(failed)).toBe('usage_limit')
        expect(runtimeUsageExhaustedMessage(failed)).toBe(notice)
        expect(outOfUsageUntilReset(failed)).toBe(true)
      }
  })

  test('a Codex turn that ran a tool before its spend limit is not sent again', () => {
    const notice = 'Your API key has reached its spend limit.'
    const waits = { waitsOutUsage: true }
    const made = { text: `${notice}\n\n`, reasoning: '', tools: 0 }

    expect(resentAfter(new CodexTurnFailedError(notice), waits, made)).toBe(true)
    const acted = new CodexTurnFailedError(notice)

    expect(resentAfter(acted, waits, { ...made, tools: 1 })).toBe(false)
    // The queue above the turn reads only its error.
    expect(outOfUsageUntilReset(acted)).toBe(false)
  })

  test('nor is any other agent’s turn that a limit cut after it answered or ran a tool', () => {
    const limit = () =>
      wrapped(
        'API Error: 400 You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.',
      )
    const waits = { waitsOutUsage: true }
    const nothing = { text: '', reasoning: '', tools: 0 }

    expect(resentAfter(limit(), waits, nothing)).toBe(true)
    for (const made of [
      { ...nothing, tools: 1 },
      { ...nothing, text: 'I sent the first of the two emails.' },
    ]) {
      const cut = limit()

      expect(resentAfter(cut, waits, made)).toBe(false)
      expect(outOfUsageUntilReset(cut)).toBe(false)
    }
  })

  test('a limit with no reset has none when Codex streams it as text either', () => {
    for (const notice of [
      'Quota exceeded. Check your plan and billing details.',
      'Key limit exceeded (total limit): $1.01 of $1.00',
    ]) {
      const failed = new CodexTurnFailedError(notice)

      expect(turnFailureCause(failed)).toBe('usage_limit')
      expect(outOfUsageUntilReset(failed)).toBe(false)
    }
  })

  test('DeepSeek balance needs a top-up, not a wait, and exposes no request details', () => {
    for (const notice of [
      'Insufficient Balance',
      'turn failed: Insufficient Balance (request_id: sample-request)',
    ]) {
      const error = wrapped(notice)

      expect(turnFailureCause(error)).toBe('usage_limit')
      expect(runtimeUsageExhaustedMessage(error)).toBe('Insufficient Balance')
      expect(outOfUsageUntilReset(error)).toBe(false)
    }
    for (const notice of [
      'Found a report about Insufficient Balance',
      'turn failed: Insufficient Balance Check Failed',
    ]) {
      expect(turnFailureCause(wrapped(notice))).toBe('other')
    }
  })

  test('a usage limit passes with its reset; an account held for verification does not', () => {
    expect(outOfUsageUntilReset(wrapped("You've hit your weekly limit · resets 4pm (UTC)"))).toBe(
      true,
    )
    expect(
      outOfUsageUntilReset(
        wrapped(
          "API Error: Your account can't receive replies from Claude right now. You can find the next step in the Anthropic Verification Portal: https://portal.anthropic.com/verify",
        ),
      ),
    ).toBe(false)
  })

  test('a usage limit that stopped automatic compaction is out of usage until the reset', () => {
    const error = new OpenAbRpcError(
      `**Internal Error** (code: -32603)\nInternal error: Prompt is too long · automatic compaction failed: You've hit your weekly limit · resets Nov 25, 3am (UTC)\n> {"errorKind":"invalid_request"}`,
      -32603,
    )

    expect(outOfUsageUntilReset(error)).toBe(true)
    expect(turnFailureCause(error)).toBe('usage_limit')
    expect(runtimeUsageExhaustedMessage(error)).toBe(
      "You've hit your weekly limit · resets Nov 25, 3am (UTC)",
    )
  })
})

describe('turnFailureCause', () => {
  const wrapped = (notice: string) =>
    new OpenAbRpcError(`**Internal Error** (code: -32603)\nInternal error: ${notice}`, -32603)

  test('DeepSeek Harness with no API key for its provider route needs the agent signed in again', () => {
    const refused = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error: turn failed: llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY through the credentials service (the web Models page writes it), or export DEEPSEEK_API_KEY in the launching environment',
      -32603,
    )

    expect(turnFailureCause(refused)).toBe('auth')
    expect(isRuntimeAuthRequired(refused)).toBe(true)
  })

  test('names the agent’s own reason a turn could not run', () => {
    expect(turnFailureCause(wrapped("You've hit your weekly limit · resets 4pm (UTC)"))).toBe(
      'usage_limit',
    )
    expect(turnFailureCause(wrapped('Failed to authenticate: OAuth session expired'))).toBe('auth')
    expect(turnFailureCause(new AppError(409, 'runtime_login_required', 'Signed out'))).toBe('auth')
    expect(turnFailureCause(new AppError(503, 'claude_code_runtime_offline', 'Offline'))).toBe(
      'offline',
    )
    expect(turnFailureCause(new AppError(409, 'runtime_disabled', 'Retired'))).toBe('offline')
    // Removed, or its computer no longer shared: only moving the conversation helps.
    expect(turnFailureCause(new AppError(404, 'runtime_not_found', 'Gone'))).toBe('offline')
    expect(turnFailureCause(new AppError(409, 'conversation_busy', 'Busy'))).toBe('other')
  })

  test('a Codex usage limit, on a > detail line, is the agent out of usage', () => {
    // Runtime v0.1.50+ relays the adapter's bare message; the notice is only in the display text.
    const relayed = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error\n> You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at 5:12 PM.',
      -32603,
      {
        code: -32603,
        message: 'Internal error',
      },
    )
    // Older runtimes send the display wrapper alone.
    const wrappedOnly = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error\n> You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at 5:12 PM.',
      -32603,
    )

    expect(turnFailureCause(relayed)).toBe('usage_limit')
    expect(turnFailureCause(wrappedOnly)).toBe('usage_limit')
    expect(turnFailureCause(new Error('internal detail'))).toBe('other')
  })

  test('a Codex usage limit hit while compacting is the agent out of usage', () => {
    // As production logged it from codex-acp 1.1.4.
    const compacting = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error\n> Error running remote compact task: You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Nov 27th, 2026 3:22 AM.',
      -32603,
      { code: -32603, message: 'Internal error' },
    )

    expect(turnFailureCause(compacting)).toBe('usage_limit')
    expect(claudeNotice(compacting)).toStartWith('You’ve hit your usage limit.')
  })

  test('a provider’s 401 for the API key behind Codex is a sign-in to repair', () => {
    // As production logged it (#3926), with a stand-in key.
    const rejected = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error\n> unexpected status 401 Unauthorized: Incorrect API key provided: sk-e2e****0000. You can find your API key at https://platform.openai.com/account/api-keys., url: https://api.openai.com/v1/responses, auth error: 401, auth error code: invalid_api_key',
      -32603,
      { code: -32603, message: 'Internal error' },
    )

    expect(turnFailureCause(rejected)).toBe('auth')
    expect(isRuntimeAuthRequired(rejected)).toBe(true)
  })

  test('an account Anthropic holds for verification is refused like one out of usage', () => {
    // The refusal production logged (#3926), with a stand-in org id.
    const notice =
      "API Error: Your account can't receive replies from Claude right now. You can find the next step in the Anthropic Verification Portal: https://portal.anthropic.com/verify?org=00000000-0000-4000-8000-000000000000"
    const refused = new OpenAbRpcError(
      `**Internal Error** (code: -32603)\nInternal error: ${notice}\n> {"errorKind":"verification_required"}`,
      -32603,
    )

    expect(turnFailureCause(refused)).toBe('usage_limit')
    expect(runtimeUsageExhaustedMessage(refused)).toBe(notice)
    expect(isRuntimeAuthRequired(refused)).toBe(false)
  })

  test('a model the subscription only serves with usage credits is the agent out of usage', () => {
    // Claude Code 2.1.330's two wordings for one refusal, as the runtime relays them.
    for (const notice of [
      "You're out of usage credits. Switch to another model, or manage usage credits at https://claude.ai/settings/usage?from=cc_cli_limit_message, to continue.",
      'Fable 5.2 requires usage credits. Switch to another model, or manage usage credits at https://claude.ai/settings/usage?from=cc_cli_limit_message, to continue.',
    ]) {
      const refused = new OpenAbRpcError(
        `**Internal Error** (code: -32603)\nInternal error: ${notice}\n> {"errorKind":"rate_limit"}`,
        -32603,
        { code: -32603, message: `Internal error: ${notice}` },
      )

      expect(turnFailureCause(refused)).toBe('usage_limit')
      expect(runtimeUsageExhaustedMessage(refused)).toBe(notice)
    }
  })

  test('OpenCode’s free usage limit, as the runtime relays it, is the agent out of usage', () => {
    const notice =
      'The model provider refused the request: Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go'
    const refused = wrapped(notice)

    expect(turnFailureCause(refused)).toBe('usage_limit')
    expect(runtimeUsageExhaustedMessage(refused)).toBe(notice)
    // Any other refusal the runtime relays stays unclassified.
    expect(turnFailureCause(wrapped('The model provider refused the request: overloaded'))).toBe(
      'other',
    )
  })

  test('a spent provider key is the agent out of usage, a disabled one a sign-in to repair', () => {
    const spent = wrapped(
      'The model provider refused the request: Key limit exceeded (total limit): $1.01 of $1.00',
    )
    const disabled = wrapped(
      'The model provider refused the request: 403 Forbidden, Authorization failed',
    )

    expect(turnFailureCause(spent)).toBe('usage_limit')
    expect(outOfUsageUntilReset(spent)).toBe(false)
    expect(turnFailureCause(disabled)).toBe('auth')
    expect(isRuntimeAuthRequired(disabled)).toBe(true)
  })

  test('OpenCode 2.x’s own free usage limit error is the agent out of usage', () => {
    // OpenCode 2.4.2's ACP reply to session/prompt, which the runtime forwards unchanged.
    const notice =
      'Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.'
    const refused = new OpenAbRpcError(
      `**Internal Error** (code: -32603)\nInternal error: ${notice}\n> {"errorName":"provider.free-limit","service":"session"}`,
      -32603,
      { code: -32603, message: `Internal error: ${notice}` },
    )

    expect(turnFailureCause(refused)).toBe('usage_limit')
    expect(runtimeUsageExhaustedMessage(refused)).toBe(notice)
  })

  test('Claude Code that can no longer use its Claude subscription waits for its agent', () => {
    // As claude-agent-acp 0.74.0 relayed it.
    const ended = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error: Claude Code can\'t use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)\n> {"errorKind":"oauth_org_not_allowed"}',
      -32603,
    )
    // Reworded, the adapter's errorKind still names it; without errorKind, the wording does.
    const reworded = new OpenAbRpcError(
      '**Internal Error** (code: -32603)\nInternal error: Your plan has ended\n> {"errorKind":"oauth_org_not_allowed"}',
      -32603,
    )

    expect(turnFailureCause(ended)).toBe('auth')
    expect(isRuntimeAuthRequired(ended)).toBe(true)
    expect(turnFailureCause(reworded)).toBe('auth')
    expect(turnFailureCause(wrapped('Claude Code can’t use your Claude subscription'))).toBe('auth')
  })
})

describe('the adapter error behind the gateway', () => {
  /** What the gateway sends: its own -32603, the display text, and the adapter's error in data. */
  const rejected = (error: Record<string, unknown>) => {
    let reason: unknown

    settlePendingCall(
      {
        resolve: () => undefined,
        reject: (e) => {
          reason = e
        },
        timer: setTimeout(() => undefined, 0),
      },
      { jsonrpc: '2.0', id: 1, error },
    )

    return reason as OpenAbRpcError
  }

  test('is read from error.data, whatever the display text says', () => {
    const authRequired = rejected({
      code: -32603,
      message: 'Sign-in needed',
      data: { code: -32000, message: 'Authentication required' },
    })
    const notice = rejected({
      code: -32603,
      message: 'The agent failed',
      data: { code: -32603, message: "Internal error: You've hit your weekly limit" },
    })

    expect(acpErrorCode(authRequired)).toBe(-32000)
    expect(isRuntimeAuthRequired(authRequired)).toBe(true)
    expect(claudeNotice(notice)).toBe("You've hit your weekly limit")
    expect(turnFailureCause(notice)).toBe('usage_limit')
  })

  test('reads errorKind from error.data, whatever the display text says', () => {
    const ended = rejected({
      code: -32603,
      message: 'The agent failed',
      data: {
        code: -32603,
        message: 'Internal error: Your plan has ended\n> {"errorKind":"oauth_org_not_allowed"}',
      },
    })

    expect(isRuntimeAuthRequired(ended)).toBe(true)
    expect(turnFailureCause(ended)).toBe('auth')
  })

  test('falls back to the display wrapper from runtimes before v0.1.50', () => {
    const legacy = rejected({
      code: -32603,
      message: '**Server Error** (code: -32000)\nAuthentication required',
    })

    expect(legacy.adapter).toBeUndefined()
    expect(acpErrorCode(legacy)).toBe(-32000)
    expect(isRuntimeAuthRequired(legacy)).toBe(true)
  })

  test('ignores a data shape that is not the adapter error', () => {
    const other = rejected({ code: -32603, message: 'boom', data: { details: 'disk full' } })

    expect(other.adapter).toBeUndefined()
    expect(acpErrorCode(other)).toBe(-32603)
    expect(isRuntimeAuthRequired(other)).toBe(false)
    expect(claudeNotice(other)).toBeUndefined()
  })
})
