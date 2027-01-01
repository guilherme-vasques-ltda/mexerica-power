// A search or a page reader that is not of the AI the person chose sends the text of the search, or the
// address, to another company. A conversation with content from the person's Chrome does not use them.
import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { allowOnce } from '@/lib/claude-code-preview/unattended-permission'
import { toolError } from '@/lib/mcp/protocol'
import { trainsOnSearches } from '@/mexerica/websearch/training'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type {
  OpenAbPermissionOption,
  OpenAbPermissionRequest,
} from '@/lib/claude-code-preview/openab-acp-session'
import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

/** What the Agent reads. The person reads `chrome_web_refused`, in their language. */
export const REFUSED_WEB =
  'Refused: this conversation has content from the person’s Chrome, so searches and page readers of other companies are off in it. Nothing was sent. Tell the person this in plain words, in their language, and that they can ask for the search in a new conversation. To open a page here, use chrome_extension. Do not look for another way to search.'

/** The same, for `google_web_refused`. */
export const REFUSED_FREE_SEARCH =
  'Refused: this conversation has content from the person’s Gmail, Google Drive or Google Calendar, so the free search that comes with this AI is off in it, and so is a helper that could use it. Nothing was sent. Tell the person this in plain words, in their language, and that they can ask for the search in a new conversation. Do not look for another way to search.'

/** The same, for a search with a key of the person. */
export const REFUSED_SERVICE =
  'Refused: this conversation has content from the person’s Gmail, Google Drive or Google Calendar, and a search service set up for this AI may use searches to train models, so its search is off here. Nothing was sent. Tell the person this in plain words, in their language, and that they can ask for the search in a new conversation, or keep in the AI only the key of a service that does not train on searches. Do not look for another way to search.'

const OPENCODE_SEARCHES = new Set(['exa', 'parallel'])
const OPENCODE_OWN = /^opencode(?:-go)?\//u

/** No app makes these ask first. Cursor and CodeBuddy open what a rule in their own settings allows. */
const NEVER_ASKS = new Set<OpenAbProvider>(['minimax', 'cursor', 'codebuddy'])

/** Each opens a page without asking, on any site or on those of a list of its own; Hermes searches too. */
const LOOSE = new Set<OpenAbProvider>(['hermes', 'dsh', 'grok', ...NEVER_ASKS])

/** Whether the AI sends a search or an address out without asking. OpenCode does with its own models. */
export function bringsSearch(provider: OpenAbProvider | undefined, model?: string): boolean {
  if (provider && LOOSE.has(provider)) return true

  return provider === 'opencode' && (!model?.includes('/') || OPENCODE_OWN.test(model))
}

/** Whether an app that asks first can come. None does on the cloud machine. */
export const canAsk = (provider: OpenAbProvider | undefined, runtimeId: string | undefined) =>
  !(provider && NEVER_ASKS.has(provider)) && Boolean(runtimeId && parseLocalRuntimeId(runtimeId))

/** Whether the app that runs the AI asks the server before that search goes out. */
export async function asksFirst(
  provider: OpenAbProvider | undefined,
  runtimeId: string | undefined,
): Promise<boolean> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined
  const presence = ref && (await runtimePresenceStore().get(ref.userId, ref.deviceId))

  return Boolean(provider && presence?.status?.webSearchAsks?.includes(provider))
}

type Running = Pick<
  AgentConversation,
  'agentRuntime' | 'runtimeId' | 'claudeCodePreview' | 'initialSessionConfig'
>

/** The model a running reply is on, as the session last said it. */
export function runningModel(conversation: Running): string | undefined {
  const attachment = liveAttachment(conversation)
  const option = attachment?.sessionConfig?.find(({ kind }) => kind === 'model')

  return (
    option?.currentValue ||
    attachment?.runtimeDefaults?.model ||
    conversation.initialSessionConfig?.model
  )
}

export const searchLoose = async (conversation: Running): Promise<boolean> =>
  bringsSearch(conversation.agentRuntime, runningModel(conversation)) &&
  !(await asksFirst(conversation.agentRuntime, conversation.runtimeId))

type ToolCall = OpenAbPermissionRequest['toolCall']

/** The address of a page the AI asks to read. Cursor gives it in the title alone, as the model wrote it. */
function pageOf({ title, kind, rawInput }: ToolCall): string | undefined {
  if (kind !== 'fetch') return undefined
  const { url } = (rawInput ?? {}) as { url?: unknown }

  return typeof url === 'string' ? url : /^Fetch (.+)$/su.exec(title ?? '')?.[1]
}

/** The AI's own call, by how each one asks. A tool of an MCP server is not one. */
export function webCallOf(runtime: OpenAbProvider | undefined, call: ToolCall) {
  const { title, kind } = call
  const input = (call.rawInput ?? {}) as Record<string, unknown>

  if (pageOf(call)) return 'page'
  if (runtime !== 'opencode') return null
  if (OPENCODE_SEARCHES.has(String(input.provider)) && title === input.query) return 'search'

  // A helper's own questions never reach the person, so the question is whether one may start.
  return title === 'task' && kind === 'think' && typeof input.subagent_type === 'string'
    ? 'helper'
    : null
}

/** What one "Always" lets the AI open: every page in OpenCode, the pages of that site in the others. */
function opened(runtime: OpenAbProvider | undefined, page: string): string {
  return runtime === 'opencode' ? '*' : URL.parse(page)?.host || page
}

/** The text the person reads for each. */
type WebRefusal = 'chrome_web_refused' | 'google_web_refused'

/**
 * The answer to a call that may send text to another company: a refusal in a conversation with the mark;
 * `allow` where it ran without a question before the app asked; null for every other rule to decide.
 */
export async function answerWebCall(
  sessionId: string,
  call: ToolCall,
): Promise<'allow' | WebRefusal | null> {
  const input = call.rawInput as { provider?: unknown; subagent_type?: unknown } | undefined
  const page = pageOf(call)

  if (!page && !input?.provider && !input?.subagent_type) return null
  const conversation = await agentConversations().findOne({ sessionId })
  const web = conversation && webCallOf(conversation.agentRuntime, call)

  if (!web) return null
  const refused =
    web !== 'helper' || bringsSearch(conversation.agentRuntime, runningModel(conversation))

  if (conversation.mexericaChromeReadAt && refused) return 'chrome_web_refused'
  if (conversation.mexericaGoogleReadAt && refused && web !== 'page') return 'google_web_refused'

  return !page || conversation.mexericaOpensPages?.includes(opened(conversation.agentRuntime, page))
    ? 'allow'
    : null
}

/**
 * "Always" for a page is kept here and told to the AI as "once": it would open the next ones without
 * asking after the conversation got the mark. Claude Code keeps its own, and asks by its hook.
 */
export async function keepPagesAnswer(
  sessionId: string,
  call: ToolCall,
  options: OpenAbPermissionOption[],
  selected: OpenAbPermissionOption,
): Promise<OpenAbPermissionOption> {
  const once = allowOnce(options)
  const page = pageOf(call)

  if (selected.kind !== 'allow_always' || !page || !once) return selected
  const conversation = await agentConversations().findOne({ sessionId })

  if (!conversation || runtimeProvider(conversation.agentRuntime) === 'claude-code') return selected
  await agentConversations().updateOne(
    { sessionId },
    { $addToSet: { mexericaOpensPages: opened(conversation.agentRuntime, page) } },
  )

  return once
}

export const holdsGoogle = async (sessionId: string): Promise<boolean> =>
  Boolean(
    await agentConversations().findOne(
      { sessionId, mexericaGoogleReadAt: { $exists: true } },
      { projection: { _id: 1 } },
    ),
  )

/**
 * `search`: `free` for one an AI brings, or the services the person has a key of in it, which content
 * from Google keeps off too when one of them may train on it.
 */
export async function webRefusal(sessionId: string, search = ''): Promise<string | null> {
  const marks = await agentConversations().findOne(
    { sessionId },
    { projection: { mexericaChromeReadAt: 1, mexericaGoogleReadAt: 1 } },
  )

  if (marks?.mexericaChromeReadAt) return REFUSED_WEB

  if (!marks?.mexericaGoogleReadAt) return null
  if (search === 'free') return REFUSED_FREE_SEARCH

  return search.split(',').some(trainsOnSearches) ? REFUSED_SERVICE : null
}

/** OpenCode only tells its model that a search was rejected, as if the person had said no. */
export async function searchLockLine(args: {
  provider?: OpenAbProvider
  sessionId?: string
}): Promise<string | null> {
  if (args.provider !== 'opencode' || !args.sessionId) return null
  const refusal = await webRefusal(args.sessionId, 'free')

  return (
    refusal &&
    `Only if OpenCode says a search or a helper was rejected here: Mexerica did it, not the person. ${refusal}`
  )
}

/**
 * Before what a service answered goes to the Agent: `service` is the provider, the toolkit or the tool.
 * Only the conversation that read it keeps the mark, and only searches that may train a model follow it.
 */
export async function markGoogleRead(sessionId: string, service: string): Promise<void> {
  if (!/^(?:gmail|google)/iu.test(service)) return
  await agentConversations().updateOne(
    { sessionId },
    { $min: { mexericaGoogleReadAt: new Date() } },
  )
}

const SEARCHES = new Set(['web_search', 'web_fetch', 'social_search', 'research_search'])

/** Without an address it reads the page its owner chose to follow, and nothing of the conversation goes. */
const goesOut = (name: string, args: unknown) =>
  SEARCHES.has(name) ||
  (name === 'research_read_page' && Boolean((args as { url?: unknown } | null)?.url))

/** Mexerica's own searches and page readers, asked again at every call. */
export function lockWebTools(modules: PreviewToolModule[], sessionId: string): PreviewToolModule[] {
  return modules.map((module) => ({
    ...module,
    handlers: (ctx) =>
      Object.fromEntries(
        Object.entries(module.handlers(ctx)).map(([name, handler]) => [
          name,
          async (args, ...rest) => {
            const refusal = goesOut(name, args) ? await webRefusal(sessionId) : null

            return refusal ? toolError(refusal) : handler(args, ...rest)
          },
        ]),
      ),
  }))
}
