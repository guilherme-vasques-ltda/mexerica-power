// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { botChip } from '../../../../shared/mexerica/channel-mentions'
import type { MentionMode } from '../../../../shared/mexerica/channel-mentions'
import { t } from '../../../i18n'
import { renderMentionChip } from '../../../lib/atlasLinkMention'
import { externalMention } from '../../../mexerica/bot-bridge/useExternalBots'
import { modelChip } from '../../../mexerica/mention/modelHint'
import { deliverableMentionUrl } from '../../../mexerica/projects-area/deliverables/mention'
import { DEV_MENTION } from '../../../mexerica/support/dev-mention'

import { sessionMentionUrl } from './composerMention'
import { MENTION_ATTR, createMentionSegmenter, mentionSegments } from './messageMentionText'

import type { AgentCredentialOptions } from '../../../api/agent-credential-types'
import type { AgentMessageMention, AgentMessageModelHint } from '../../../api/agent-types'
import type { PastedTextSegmentWithOffset } from '../../../lib/pastedText'
import type { CloudSetupHandoffPart } from '../../../mexerica/cloud-setup-handoff.ts'
import type { MentionModel } from '../../../mexerica/mention/modelHint'
import type { MentionDeliverable } from '../../../mexerica/projects-area/deliverables/mention'
import type { TeamMember } from '../../../types'
import type { MentionSession } from './composerMention'
import type { DraftMentionSpan } from './draftMentionSpans'
import type { MentionSegmenter } from './messageMentionText'

import type { TodoistDraftOffer } from '../../../mexerica/todoist/use-draft-offer'

export type ComposerSendMode = 'queue' | 'steer' | 'computerWait'

/** What a send carries besides its text: the teammates its chips mention.
 *  It answers whether it took the draft: false is a refusal, and the composer
 *  keeps the text, attachments and folder chips for another try. */
export type ComposerSend = (
  text: string,
  filePaths: string[],
  mentions?: AgentMessageMention[],
  options?: {
    /** `computerWait`: the person chose to wait up to 24 hours for the offline computer (MEP-796). */
    mode?: ComposerSendMode
    completeWait?: (accepted: boolean) => void
    imageThumbs?: Readonly<Record<string, string>>
    handoff?: CloudSetupHandoffPart
    /** Mexerica (MEP-1380): the model the person asked for this request's subtasks. */
    modelHint?: AgentMessageModelHint
    /** Mexerica (MEP-1553): takes whether the message was posted, for a sender that puts a failed
     *  one back itself. Only a chat's composer reports it. */
    confirm?: (posted: Promise<boolean>) => void
  },
) => boolean | Promise<boolean>

export type MentionOption =
  | TodoistDraftOffer
  | { kind: 'member'; member: TeamMember }
  | { kind: 'device'; device: AgentCredentialOptions['devices'][number] }
  | { kind: 'session'; session: MentionSession; mode?: MentionMode; detail?: string }
  /** Mexerica: `@dev`, a report to the Mexerica team. */
  | { kind: 'dev' }
  /** Mexerica (MEP-1380): a model for the subtasks of this request. */
  | { kind: 'model' | 'reviewer'; model: MentionModel }
  /** Mexerica (MEP-1308): a deliverable of the conversation's project, sent as its link. */
  | { kind: 'deliverable'; deliverable: MentionDeliverable }

/** A chip that sends as its `@Name` text; a teammate's also carries their id. */
export function nameChip(name: string, userId?: string): HTMLElement {
  const chip = document.createElement('span')

  chip.contentEditable = 'false'
  if (userId) chip.setAttribute(MENTION_ATTR, userId)
  if (userId?.startsWith('agent:reference:')) chip.title = t('Mention only')
  if (userId?.startsWith('agent:wake:')) chip.title = t('Call Bot')
  chip.className = 'rounded px-0.5 font-medium text-primary bg-state-selected'
  if (userId?.startsWith('agent:reference:'))
    chip.className = 'rounded px-0.5 font-medium text-secondary bg-state-hover'
  chip.textContent = `@${name}`

  return chip
}

/** Appends text segments and `[data-mention-user-id]` chips into `nodes` using exact saved spans. */
export function appendMentionSpanNodes(
  nodes: Node[],
  text: string,
  segmentStart: number,
  spans: readonly DraftMentionSpan[],
  appendPlain: (plain: string) => void,
): void {
  let cursor = 0

  for (const span of spans) {
    const token = `@${span.displayName}`
    const rel = span.offset - segmentStart

    if (rel < cursor || rel + token.length > text.length || !text.startsWith(token, rel)) continue
    if (rel > cursor) appendPlain(text.slice(cursor, rel))
    nodes.push(nameChip(span.displayName, span.id))
    cursor = rel + token.length
  }
  if (cursor < text.length) appendPlain(text.slice(cursor))
}

/** Restores every non-pasted segment of a draft/message into DOM `nodes`, keeping exact saved chip offsets. */
export function appendRestoredMentions(
  nodes: Node[],
  segments: readonly PastedTextSegmentWithOffset[],
  pastedNode: (text: string) => Node,
  appendPlain: (plain: string) => void,
  draft?: { mentions?: AgentMessageMention[]; mentionSpans?: readonly DraftMentionSpan[] },
): void {
  const sorted = draft?.mentionSpans?.length
    ? [...draft.mentionSpans].sort((a, b) => a.offset - b.offset)
    : null
  const segmentMentions = sorted ? undefined : createMentionSegmenter(draft?.mentions)

  for (const segment of segments) {
    if (segment.pasted) nodes.push(pastedNode(segment.text))
    else if (sorted) appendMentionSpanNodes(nodes, segment.text, segment.start, sorted, appendPlain)
    else appendMentionNodes(nodes, segment.text, segmentMentions, appendPlain)
  }
}

/** Appends text segments and `[data-mention-user-id]` chips into `nodes`. */
export function appendMentionNodes(
  nodes: Node[],
  text: string,
  mentions: AgentMessageMention[] | MentionSegmenter | undefined,
  appendPlain: (plain: string) => void,
): void {
  const segments = typeof mentions === 'function' ? mentions(text) : mentionSegments(text, mentions)

  for (const piece of segments) {
    if (piece.type === 'mention') nodes.push(nameChip(piece.mention.displayName, piece.mention.id))
    else appendPlain(piece.text)
  }
}

/** Builds a DOM fragment of plain text and editable teammate `@Name` chips for a recovered draft. */
export function draftTextFragment(
  text: string,
  mentions?: AgentMessageMention[],
): { fragment: DocumentFragment; last: ChildNode | null } {
  const fragment = document.createDocumentFragment()
  let last: ChildNode | null = null
  const spans = mentions?.filter(
    (m): m is DraftMentionSpan =>
      typeof m.offset === 'number' && Number.isSafeInteger(m.offset) && m.offset >= 0,
  )

  if (spans?.length && spans.length === mentions?.length) {
    const nodes: Node[] = []
    const sorted = [...spans].sort((a, b) => a.offset - b.offset)

    appendMentionSpanNodes(nodes, text, 0, sorted, (plain) => {
      nodes.push(document.createTextNode(plain))
    })
    for (const node of nodes) {
      last = node as ChildNode
      fragment.appendChild(node)
    }

    return { fragment, last }
  }

  for (const segment of mentionSegments(text, mentions)) {
    last =
      segment.type === 'mention'
        ? nameChip(segment.mention.displayName, segment.mention.id)
        : document.createTextNode(segment.text)
    fragment.appendChild(last)
  }

  return { fragment, last }
}

export function optionKey(option: MentionOption): string {
  switch (option.kind) {
    case 'todoist':
      return 'todoist'
    case 'member':
      return option.member.id
    case 'device':
      return option.device.deviceId
    case 'session':
      return option.mode ? botChip(option.session.sessionId, option.mode) : option.session.sessionId
    case 'dev':
      return 'mexerica:dev'
    case 'model':
      return `model:${option.model.value}`
    case 'reviewer':
      return `reviewer:${option.model.runtimeId}:${option.model.value}`
    case 'deliverable':
      return `deliverable:${option.deliverable.id}`
  }
}

/** What a picked option leaves in the editor. */
/** A chat's own agent is named, as a person is, so it knows it was addressed;
 *  any other Bot or task is its link chip, so the agent can read or reach it. */
export function optionChip(
  option: Exclude<MentionOption, TodoistDraftOffer>,
  teamId: string,
  chatAgentIds: string[] = [],
): HTMLElement {
  switch (option.kind) {
    case 'member':
      return nameChip(option.member.name || option.member.email, option.member.id)
    case 'device':
      return nameChip(option.device.label)
    case 'session':
      return option.session.externalLinkId && chatAgentIds.includes(option.session.sessionId)
        ? nameChip(option.session.title, externalMention(option.session.externalLinkId))
        : chatAgentIds.includes(option.session.sessionId)
          ? nameChip(
              option.session.title || option.session.sessionId,
              option.mode ? botChip(option.session.sessionId, option.mode) : undefined,
            )
          : renderMentionChip(sessionMentionUrl(teamId, option.session.sessionId))
    case 'dev':
      return nameChip(DEV_MENTION)
    case 'model':
    case 'reviewer':
      return modelChip(option.model)
    case 'deliverable':
      return renderMentionChip(
        deliverableMentionUrl(teamId, option.deliverable.projectId, option.deliverable.id),
      )
  }
}
