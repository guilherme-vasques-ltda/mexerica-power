// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { isChromeModelRefused } from '@/mexerica/chrome-extension/model-refusal'

import { OpenAbRpcError, runtimeProductStateMessage } from './openab-acp-errors'

export const CONTEXT_TOO_LONG_MESSAGE =
  'This conversation is too long for the model. Start a new Task, or switch to a model with a larger context.'
/** Opens as the sentence above, which an app that does not know this one still explains. */
export const HISTORY_STARTED_OVER_MESSAGE =
  'This conversation is too long for the model. Your next message continues from its recent history. If this happens again, send a shorter message or switch to a model with a larger context.'
export const MODEL_UNAVAILABLE_MESSAGE =
  "This model isn't available through the agent's current API endpoint or key. Pick another model, or check the endpoint's model list."
export const PROVIDER_UNREACHABLE_MESSAGE =
  "This computer couldn't reach the model provider's API. Check its network, proxy or VPN, then resend your message."
export const AGENT_CLI_UNSTARTABLE_MESSAGE =
  "This runtime couldn't start on its computer. Switch this Bot to another runtime, or reinstall it there from its official installer, then resend your message."
const OPENCODE_START_COLLISION_MESSAGE =
  'OpenCode could not start. Send your message again. If it keeps failing, update OpenCode on the computer or choose another AI for the Bot.'
const PROJECT_RUNS_BEFORE_APPROVAL_MESSAGE =
  'The plan did not start and nothing ran: this project has its own OpenCode settings or plugins, which can run before you approve. Choose Claude Code or Codex to see the plan first, or send the request without it.'
/** The runtime's own sentence (opencode-config-home.mjs), which an app says in the person's language. */
const PROJECT_PLUGINS_NEED_V2_MESSAGE =
  'OpenCode 1 does not open this project in Mexerica, because the project has its own plugins. Move this computer to OpenCode 2 and send your message again, or choose another AI for the Agent.'

export const CHAT_MODEL_INCOMPATIBLE_CODE = 'chat_model_incompatible'
export const CHAT_MODEL_INCOMPATIBLE_MESSAGE =
  'This model does not support chat. Choose another model.'

export function chatModelRefusal(error: unknown): AppError | undefined {
  if (
    error instanceof OpenAbRpcError &&
    error.code === -32003 &&
    error.message === CHAT_MODEL_INCOMPATIBLE_MESSAGE
  )
    return new AppError(409, CHAT_MODEL_INCOMPATIBLE_CODE, CHAT_MODEL_INCOMPATIBLE_MESSAGE)
}

/**
 * How each provider words a prompt over its model's context, through any adapter. DeepSeek
 * caps a request's text at 8 MB, which a long conversation can reach before its token limit, and
 * the agent's CLI gives up when even compacting the history would not fit.
 */
const CONTEXT_TOO_LONG =
  /context_length_exceeded|exceeds? the (?:model(?:['’]s)? )?context (?:limit|length|window)|maximum context length|prompt is too long|out of room in the model['’]s context window|total text input size exceeds|too large to compact/iu
/** The agent's CLI giving up on compaction: its session cannot take another prompt. */
const HISTORY_BEYOND_COMPACTION = /too large to compact/iu
/**
 * How providers and proxies word a model they do not serve: LiteLLM, Anthropic, OpenAI;
 * OpenCode Go's region block (`This model is not available in your country`, relayed by
 * OpenCode with no status and by Codex as a 403 RegionError); MiniMax's code 2013 (`unknown
 * model 'gpt-…'`); and a model outside an OpenCode Go plan (`Model gpt-… isn't included in
 * OpenCode Go`, also through the CC Switch proxy).
 */
const MODEL_UNAVAILABLE =
  /Invalid model name passed in model=|not_found_error[^}]*"model: |model_not_found|The model `[^`]+` does not exist|\bThis model is not available in your country\b|\bunknown model '[^'\n]+'|\bModel \S+ isn['’]t included in\b/iu
/**
 * The same, for a model closed to this account: Google's (`models/gemini-… is no longer available
 * to new users`, `… is not found for API version`) and OpenAI's (`does not have access to model`).
 */
const MODEL_CLOSED =
  /\bmodels\/\S+ is (?:no longer available|not found for API version)\b|\bdoes not have access to model\b/iu
/**
 * The agent's CLI could not connect to its provider's API: Claude Code's `Unable to connect to
 * API (<code>)`, its `Connection refused — … (ECONNREFUSED)`, or OpenCode's
 * `Cannot connect to API: <code>: …` for a TLS failure, a refusal, a reset or a timeout (2.x words
 * a refusal `ECONNREFUSED: Unable to connect. Is the computer able to access the url?`, or
 * `ConnectionRefused: …` with the same words), which the computer's own network, proxy, VPN or base
 * URL causes. DeepSeek Harness says `DeepSeek Messages transport failed` when a request fails
 * without an answer from the API.
 */
const PROVIDER_UNREACHABLE =
  /\b(?:(?:Unable to connect to API \(|Cannot connect to API: )(?:EPROTO|ECONNREFUSED|ECONNRESET|ETIMEDOUT)|API Error: Connection refused\b[^\n]{0,200}\(ECONNREFUSED|(?:ECONNREFUSED|ConnectionRefused|Cannot connect to API): Unable to connect\. Is the computer able|DeepSeek Messages transport failed)\b/u
/**
 * Node's refusal to start the agent's CLI: missing, not executable, not a program (npm's
 * placeholder claude.exe before its postinstall ran, which Windows reports as UNKNOWN), or a
 * Windows .cmd spawned without a shell. Node names the path when it has one, npm's `codex`
 * wrapper names the platform package it cannot find, and the Claude Agent SDK checks the file
 * before it spawns; another program an agent spawns is not its CLI.
 */
const AGENT_CLI_UNSTARTABLE =
  /\bspawn (?:[^\n]*[\\/](?:codex|claude)(?:\.exe)? )?(?:EINVAL|ENOENT|EACCES|UNKNOWN)\b|\bMissing optional dependency @openai\/codex-|\bClaude Code native binary\b/u
/** The runtime's refusal to hold a plan in a project whose own OpenCode settings can run (MEP-2722). */
const PROJECT_RUNS_BEFORE_APPROVAL =
  /\bthis project has its own OpenCode settings or plugins, which can run before you approve\b/u
const PROJECT_PLUGINS_NEED_V2 = /\bOpenCode 1 does not open this project in Mexerica\b/u
/**
 * OpenCode 2.x's `opencode acp` when the server it starts first exits before it is ready. Its
 * stderr, the real cause, is dropped; the usual one is several OpenCode processes on one data
 * directory racing its database migration on their first start after an update, which a
 * resend gets past. Unlike a CLI that cannot start, the install is not broken, so this is not
 * a lasting setup failure.
 */
const OPENCODE_START_COLLISION = /\bStandalone server exited before reporting readiness\b/u

/** The sentence for each failure the user's own setup caused. */
export const USER_SETUP_MESSAGE = {
  context_too_long: CONTEXT_TOO_LONG_MESSAGE,
  model_unavailable: MODEL_UNAVAILABLE_MESSAGE,
  agent_cli_unstartable: AGENT_CLI_UNSTARTABLE_MESSAGE,
  provider_unreachable: PROVIDER_UNREACHABLE_MESSAGE,
}

const said = (error: unknown, pattern: RegExp) => {
  for (let cause = error; cause instanceof Error; cause = cause.cause)
    if (pattern.test(cause.message)) return true

  return false
}

export const historyBeyondCompaction = (error: unknown) => said(error, HISTORY_BEYOND_COMPACTION)

/** Either way Codex's lookup of the ChatGPT account's workspace fails. */
export const codexAccountLookupFailed = (error: unknown) =>
  said(error, /\bworkspace routing discovery (?:failed|timed out)\b/u)

/**
 * A failure the user's own setup caused: a conversation too long for the model, a model the
 * endpoint does not serve, an agent CLI that cannot start, or a computer that cannot reach
 * the model API.
 */
export function userSetupFailure(error: unknown): keyof typeof USER_SETUP_MESSAGE | undefined {
  if (said(error, CONTEXT_TOO_LONG)) return 'context_too_long'
  if (said(error, MODEL_UNAVAILABLE) || said(error, MODEL_CLOSED)) return 'model_unavailable'
  if (said(error, AGENT_CLI_UNSTARTABLE)) return 'agent_cli_unstartable'
  if (said(error, PROVIDER_UNREACHABLE)) return 'provider_unreachable'

  return undefined
}

/**
 * The sentence for a failure only the user can resolve, whichever agent hit it, or undefined.
 * The provider's own text stays in the logs.
 */
export function plainTurnFailure(error: unknown): string | undefined {
  if (historyBeyondCompaction(error)) return HISTORY_STARTED_OVER_MESSAGE
  const setup = userSetupFailure(error)

  if (setup) return USER_SETUP_MESSAGE[setup]
  if (said(error, PROJECT_RUNS_BEFORE_APPROVAL)) return PROJECT_RUNS_BEFORE_APPROVAL_MESSAGE
  if (said(error, PROJECT_PLUGINS_NEED_V2)) return PROJECT_PLUGINS_NEED_V2_MESSAGE
  if (said(error, OPENCODE_START_COLLISION)) return OPENCODE_START_COLLISION_MESSAGE
  if (isChromeModelRefused(error)) return error.message
  if (error instanceof AppError && error.code === CHAT_MODEL_INCOMPATIBLE_CODE)
    return CHAT_MODEL_INCOMPATIBLE_MESSAGE

  // These messages already say what to change.
  return error instanceof AppError &&
    ['attachment_failed', 'plan_first_unavailable', 'own_folder_unavailable'].includes(error.code)
    ? error.message
    : runtimeProductStateMessage(error)
}
