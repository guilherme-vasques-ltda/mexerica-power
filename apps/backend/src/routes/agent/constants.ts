import { config } from '@/config'
import { logEvent } from '@/lib/observability'

const MAX_OUTPUT_TOKENS = config.agent.maxOutputTokens

export const MODEL_OUTPUT_BUDGET_TOKENS = Math.min(
  config.agent.modelOutputBudgetTokens,
  MAX_OUTPUT_TOKENS,
)

if (config.agent.modelOutputBudgetTokens > MAX_OUTPUT_TOKENS) {
  logEvent('warn', 'agent.config.output_budget_clamped', {
    max_output_tokens: MAX_OUTPUT_TOKENS,
    requested_model_output_budget_tokens: config.agent.modelOutputBudgetTokens,
    model_output_budget_tokens: MODEL_OUTPUT_BUDGET_TOKENS,
  })
}
// 5s, not 15s: production resume attaches were observed dying ~8–12s after the
// initial heartbeat (client_cancelled in Braintrust) — i.e. inside the gap
// before the second 15s heartbeat, consistent with an intermediary idle timeout
// of ~10s. A 5s cadence keeps every hop's idle window fed while a silent model
// stream produces no frames.
export const SSE_HEARTBEAT_INTERVAL_MS = 5_000
// Wall-clock ceiling for a HEADLESS turn (Slack, Lark, Discord, MCP,
// triggers). There is no tool-call cap any more, and the watchdogs only trip on
// silence. A loop that keeps making successful tool calls never trips them — in-app that is
// what the Stop button is for, and headless has no Stop button. Generous enough
// that real work (a 23-minute cluster build-out is on record) finishes well
// inside it; this is a runaway fuse, not a budget.
export const HEADLESS_TURN_DEADLINE_MS = 45 * 60 * 1000
export const AGENT_RUN_TTL_MS = 60 * 60 * 1000
export const AGENT_STREAM_DONE_EVENT = 'atlas-stream-done'
// Emitted right before AGENT_STREAM_DONE_EVENT only when the model itself
// ended the turn (Bedrock end_turn → AI SDK finishReason 'stop'). Lets the
// client distinguish "the agent loop finished cleanly" from "the SSE writer
// finished" — the latter also fires on max-tokens, infra failures that bypass
// onFinish, and so on.
export const AGENT_TURN_COMPLETE_EVENT = 'atlas-turn-complete'
// First frame of a user turn, carrying the input that started it. Every device
// replays a run from frame 0, so a device that did not send the message learns
// it, and where the turn begins, from the run itself.
export const AGENT_TURN_START_EVENT = 'atlas-turn-start'
// Emitted when the turn ended without a clean `stop` finish — `stopOnLengthFinish`
// tripping on the output-token cap, a content filter, or the stall watchdog. It
// names the reason, so a client can say why the turn stopped instead of
// inferring it from the *absence* of a turn-complete frame.
//
// There is deliberately no tool-call step cap: the agent loop runs until the
// model itself stops calling tools. A turn that keeps going is bounded by the
// user's Stop button and HEADLESS_TURN_DEADLINE_MS — not by a step budget that
// cuts the model off mid-work.
export const AGENT_TURN_PAUSED_EVENT = 'atlas-turn-paused'
