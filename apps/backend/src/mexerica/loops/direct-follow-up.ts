// Save clear follow-ups before replying. A single linked PR can also be checked without a model.
import { config } from '@/config'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { ownConversation } from '@/lib/agent/reminders'
import { normalizeLanguage } from '@/mexerica/error-copy'

import { privateRun } from '../berga/autonomy-read'
import { briefWords } from '../berga/brief-copy'
import { externalLinks, internal } from '../internal-audience'

import { scheduleLoop } from './service'
import { timedCheck } from './timed'

import type { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { UIMessage } from 'ai'

const portuguese =
  /^(?:me )?avis[ae](?:-me)? quando (?:s(?:d)?ubir o merge|o merge (?:subir|sair|acontecer|for feito)|sair o merge)$/iu
const english =
  /^(?:notify me|tell me|let me know) when (?:it|the pr|the pull request) (?:merges|is merged)$/iu
const link = /\s(?:pr vinculada |pr )?(https:\/\/\S+)$/iu

export function withDirectFollowUp(
  args: {
    userId: string
    teamId: string
    sessionId: string
    locale: string
    run: Parameters<typeof privateRun>[0]
  },
  message: UIMessage | undefined,
  run: typeof runClaudeCodePreviewPrompt,
  unmixed: () => boolean,
): typeof runClaudeCodePreviewPrompt {
  const { userId, sessionId, teamId } = args

  if (!config.mexericaLoops || !message) return run
  const part = message?.parts[0]

  if (message?.parts.length !== 1 || part?.type !== 'text' || part.text.length > 600) return run
  const text = part.text.trim().replace(/[.!?]$/u, '')
  const url = link.exec(text)?.[1]
  const request = text.replace(link, '').replace(/[.!?]$/u, '')

  const timed = timedCheck(request)

  if (timed && !timed.linkedMerge && url) return run
  if (!timed && !portuguese.test(request) && !english.test(request)) return run
  const metadata = parseMessageMetadata(message.metadata)

  if (
    metadata?.source !== 'nuphos' ||
    metadata.sender.type !== 'user' ||
    metadata.sender.id !== userId ||
    metadata.unattested ||
    metadata.sender.onBehalfOf ||
    metadata.cliTokenId ||
    metadata.sourceSessionId
  )
    return run

  return async (prompt) => {
    if (
      prompt.compaction ||
      prompt.publicSearchRevision ||
      prompt.attachments?.length ||
      !unmixed() ||
      !(await privateRun(args.run))
    )
      return run(prompt)
    const room = await ownConversation(userId, sessionId, teamId)
    const choices = room?.linkedResources?.filter(
      (r) => r.kind !== 'issue' && r.provider !== 'linear' && (!url || r.url === url),
    )
    const pr = choices?.length === 1 ? choices[0] : undefined

    const reason = timed?.reason ?? 'PR #' + String(pr?.number)
    const locale =
      normalizeLanguage(args.locale) ?? (/^(check|notify|tell|let) /iu.test(text) ? 'en' : 'pt-BR')
    const words = briefWords(locale)

    if (timed?.linkedMerge && !pr?.number) return run(prompt)
    const plan =
      timed?.linkedMerge && pr
        ? { reason, check: timed.check, maxChecks: 1, inMinutes: timed.inMinutes, mergeUrl: pr.url }
        : (timed ??
          (pr?.number
            ? { mergeUrl: pr.url, reason, check: reason + ' · ' + words.say('mergeDone') }
            : undefined))

    if (
      !room ||
      !plan ||
      room.public ||
      room.generalAccess !== 'none' ||
      room.participantIds?.length ||
      !internal(room, teamId, await externalLinks([sessionId])) ||
      !unmixed()
    )
      return run(prompt)
    if (prompt.signal.aborted || (prompt.beforePrompt && !(await prompt.beforePrompt())))
      return { stopReason: 'cancelled', unsent: true }
    const loop = await scheduleLoop({
      teamId,
      userId,
      sessionId,
      requestedBy: userId,
      agentCaller: true,
      requestId: message.id,
      locale,
      request: plan,
    })
    const minutes = Math.max(
      1,
      Math.ceil(((loop.nextCheckAt?.getTime() ?? Date.now()) - Date.now()) / 60000),
    )

    prompt.onTextDelta(
      loop.status === 'paused'
        ? reason + ' · ' + words.say('mergePaused')
        : timed
          ? words.say('checkWatch', { min: minutes })
          : words.say('mergeWatch', { pr: reason, min: minutes }),
    )

    return { stopReason: 'end_turn' }
  }
}
