// Mexerica: what Pi does on its own, said as the other agents say it. Loaded into Pi as an extension,
// this file reports a summary of the conversation, which pi-acp does not relay; the shim turns that
// report into the step Claude Code and Codex show, and takes pi-acp's own English notices out of the
// answer (`piNotice`). It also shortens the list of skills Pi sends with every message.
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const PI_NOTICES = fileURLToPath(import.meta.url)

const COMPACTION = 'mexerica-compaction '

const SKILL =
  /( *<name>([^<]+)<\/name>\n(?:(?! *<(?:name|location)>).*\n)*?) *<location>(.+)([\\/])\2\4SKILL\.md<\/location>\n/gu

/** Pi's prompt with the folder most skills are in said once, not as a whole path for each skill. */
export function shortSkillList(prompt) {
  const at = prompt.lastIndexOf('<available_skills>')
  if (at < 0) return prompt
  const list = prompt.slice(at)
  const counts = new Map()
  for (const [, , , folder] of list.matchAll(SKILL))
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  const [[folder, count] = []] = [...counts].sort((a, b) => b[1] - a[1])
  if (!(count > 1)) return prompt
  const slash = folder.includes('\\') ? '\\' : '/'
  const note = `A skill listed without a location is in ${folder}${slash}<name>${slash}SKILL.md\n\n`
  const short = list.replace(SKILL, (whole, head, _name, its) => (its === folder ? head : whole))
  return prompt.slice(0, at) + note + short
}

export default function notices(pi) {
  pi.on('before_agent_start', ({ systemPrompt }) => ({
    systemPrompt: shortSkillList(systemPrompt),
  }))
  let toolCallId
  const report = (ctx, update) =>
    ctx.ui.notify(
      COMPACTION +
        JSON.stringify({
          toolCallId,
          kind: 'other',
          ...update,
          _meta: { contextCompaction: true },
        }),
      'info',
    )
  const end = (ctx, update) => {
    // Pi also fails a summary it never started, as in a conversation too short for one.
    if (toolCallId) report(ctx, { sessionUpdate: 'tool_call_update', ...update })
    toolCallId = undefined
  }
  pi.on('session_before_compact', (_event, ctx) => {
    toolCallId = `compaction-${randomUUID()}`
    report(ctx, {
      sessionUpdate: 'tool_call',
      title: 'Context compacting',
      status: 'in_progress',
    })
  })
  pi.on('session_compact', (_event, ctx) =>
    end(ctx, { title: 'Context compacted', status: 'completed' }),
  )
  pi.on('session_compact_failed', (event, ctx) =>
    end(ctx, {
      title: 'Context compaction failed',
      status: 'failed',
      rawOutput: event.errorMessage,
    }),
  )
}

const RETRYING = /^Retrying(?: \(attempt (\d+\/\d+), waiting \d+s\))?\.\.\.$/u
const DROPPED = [
  /^Retry finished, resuming\.$/u,
  /^Context nearing limit, running automatic compaction\.\.\.$/u,
  /^Automatic compaction finished; context was summarized to continue the session\.$/u,
  /^Compaction completed\.(?: \(custom instructions applied\))?\nTokens before: \d+/u,
  /^Pi (?:input|editor) UI request is not supported in ACP yet; cancelling it\.$/u,
  /^New version available: v\S+ \(installed v\S+\)\. Run: /u,
]

/**
 * A message of pi-acp as the app shows it, or undefined when it is a notice the app has no use for.
 * `why` reads the error Pi is trying again after. What an extension tells the person stays text.
 */
export function piNotice(message, why) {
  // The app knows a conversation with nothing to summarize by these words, and takes others as a failure.
  if (message.error?.data?.details === 'pi compact failed: Already compacted')
    return {
      ...message,
      error: { ...message.error, data: { details: 'Nothing to compact (already compacted)' } },
    }
  const { update } = message.params ?? {}
  const text = update?.sessionUpdate === 'agent_message_chunk' ? update.content?.text : undefined
  if (typeof text !== 'string') return message
  const as = (next) => ({ ...message, params: { ...message.params, update: next } })
  if (update._meta?.piAcp?.notify)
    return text.startsWith(COMPACTION) ? as(JSON.parse(text.slice(COMPACTION.length))) : message
  const retrying = RETRYING.exec(text)
  // Codex's own report of a request it will make again, the one the app knows.
  if (retrying)
    return as({
      sessionUpdate: 'session_info_update',
      _meta: {
        codex: {
          error: {
            message: ['Reconnecting...', retrying[1]].filter(Boolean).join(' '),
            additionalDetails: why(),
            willRetry: true,
          },
        },
      },
    })
  return DROPPED.some((notice) => notice.test(text)) ? undefined : message
}
