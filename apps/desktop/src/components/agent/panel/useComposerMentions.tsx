// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { supportReady } from '../../../../shared/mexerica/support'
import { api } from '../../../api'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'
import { bergaCapabilities } from '../../../mexerica/berga/client'
import { participantsQuery, teamMembersQuery } from '../../../lib/query/team'
import { MODEL_HINT_ATTR, mentionedModelHint } from '../../../mexerica/mention/modelHint'
import { MentionReadErrors } from '../../../mexerica/groups/ChatReadError'
import { botOptions } from '../../../mexerica/groups/botOptions'
import { useMentionExtras } from '../../../mexerica/mention/useMentionExtras'
import { useMentionQuery } from '../../../mexerica/mention/useMentionQuery'
import { useDraftConnector } from '../../../mexerica/todoist/use-draft-connector'
import { offersDevMention } from '../../../mexerica/support/dev-mention'
import { useSupportCapabilities } from '../../../mexerica/support/use-support'
import { agentSessionsQuery } from '../../sidebar/agentSessions'

import { matchDevices, matchMembers, matchSessions } from './composerMention'
import { optionChip } from './composerMentionChips'
import { MentionPicker } from './composerMentionOptions'
import { mentionedChipOffsetsFor } from './draftMentionSpans'
import { MentionInvites } from './MentionInvites'

import type { ChannelAgent } from '../../../api/agent-types'
import type { TodoistDraftDestination } from '../../../mexerica/todoist/draft-destination'
import type { TeamMember } from '../../../types'
import type { MentionSession } from './composerMention'
import type { ComposerSend, MentionOption } from './composerMentionChips'
import type { CredentialSelectorControl } from './credentialSections'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'

/** The text node the caret sits in and the text before it, when inside `el`. */
function caretText(el: HTMLElement): { node: Text; offset: number } | null {
  const sel = window.getSelection()
  const node = sel?.anchorNode

  if (!sel?.isCollapsed || node?.nodeType !== Node.TEXT_NODE || !el.contains(node)) return null

  return { node: node as Text, offset: sel.anchorOffset }
}

/**
 * `@` mentions in the composer: an autocomplete while typing over teammates
 * and the viewer's own other sessions. A teammate becomes a chip that sends as
 * `@Name` and — like Slack — an offer to invite anyone mentioned who is not in
 * the session yet, asked after the message is sent so the message itself never
 * waits on it. A session becomes the same link chip a pasted session URL does,
 * so the agent receives its canonical link and can read it. A device sends as
 * `@Label` and is turned on for the session, so the agent may run on it.
 */
export function useComposerMentions(
  editorRef: RefObject<HTMLDivElement | null>,
  onEdited: () => void,
  scope?: {
    teamId: string
    sessionId?: string
    todoist?: TodoistDraftDestination
    berga?: boolean
    /** A chat's own people and agents: only those people are offered, and not the sender. */
    only?: { agents: ChannelAgent[]; selfId: string }
  },
  credentials?: Pick<CredentialSelectorControl, 'options' | 'value' | 'onChange'>,
) {
  const { query, setQuery, active, setActive, track, move, dismiss } = useMentionQuery()
  const [anchor, setAnchor] = useState<{
    getBoundingClientRect: () => DOMRect
    contextElement: HTMLElement
  } | null>(null)
  const [uninvited, setUninvited] = useState<TeamMember[]>([])
  // Everything the menu offers is read once and kept fresh in the background —
  // the Chats are the sidebar's own list — and every keystroke only filters it,
  // so the menu opens complete, never section by section.
  const teamId = scope?.teamId ?? ''
  const only = scope?.only
  const channelId = only ? scope.sessionId : undefined
  const chat = only !== undefined
  const team = useQuery({ ...teamMembersQuery(teamId), enabled: Boolean(scope) })
  const access = useQuery({
    ...participantsQuery(teamId, channelId ?? ''),
    enabled: Boolean(channelId),
  })
  const chats = useQuery({ ...agentSessionsQuery(teamId), enabled: Boolean(scope) })
  const here = channelId ? new Set(access.data?.participants.map((person) => person.id)) : null
  const members = (team.data ?? []).filter(
    (m) => !here || (here.has(m.id) && m.id !== only?.selfId),
  )
  // A chat's agents are offered whoever's they are: they are not all in the viewer's chats.
  const agents: MentionSession[] = (only?.agents ?? []).map((agent) => ({
    ...agent,
    agentRuntime: agent.provider,
  }))
  const sessions = [
    ...agents,
    ...(chats.data ?? []).filter(
      (chat) => !agents.some((agent) => agent.sessionId === chat.sessionId),
    ),
  ]
  const loading = team.isLoading || access.isLoading || chats.isLoading
  const reports = supportReady(useSupportCapabilities())
  const connector = useDraftConnector(editorRef, onEdited, scope?.todoist)
  const extras = useMentionExtras(
    scope?.teamId,
    scope?.sessionId,
    query,
    scope?.todoist,
    scope?.berga,
  )
  const modelsEnabled = extras.modelsEnabled
  const matches: MentionOption[] =
    query === null || loading
      ? []
      : [
          ...matchMembers(members, query).map((member): MentionOption => ({
            kind: 'member',
            member,
          })),
          ...matchDevices(credentials?.options.devices ?? [], query).map(
            (device): MentionOption => ({ kind: 'device', device }),
          ),
          ...matchSessions(sessions, query, scope?.sessionId).flatMap((session) =>
            botOptions(session, only?.agents, team.data),
          ),
          ...extras.options,
          ...(offersDevMention(query, reports) ? [{ kind: 'dev' } as const] : []),
        ]

  function onInput() {
    const el = editorRef.current
    const caret = el && caretText(el)

    if (!track(scope ? caret : null) || !el || !caret) return
    const range = document.createRange()

    range.setStart(caret.node, caret.offset)
    range.collapse(true)
    setAnchor({ getBoundingClientRect: () => range.getBoundingClientRect(), contextElement: el })
  }

  function select(option: MentionOption) {
    const el = editorRef.current
    const caret = el && caretText(el)

    if (!caret || query === null || !scope) return
    if (option.kind === 'todoist') {
      connector.begin(option, caret.node, caret.offset, `@${query}`)
      dismiss()

      return
    }
    if ((option.kind === 'model' || option.kind === 'reviewer') && el) {
      // One turn asks for one model: a new pick replaces the earlier chip.
      for (const previous of el.querySelectorAll<HTMLElement>(`[${MODEL_HINT_ATTR}]`))
        previous.remove()
    }
    const range = document.createRange()

    range.setStart(caret.node, caret.offset - query.length - 1)
    range.setEnd(caret.node, caret.offset)
    range.deleteContents()
    const chip = optionChip(
      option,
      scope.teamId,
      scope.only?.agents.map((agent) => agent.sessionId),
    )

    if (
      option.kind === 'device' &&
      credentials &&
      !credentials.value.deviceIds.includes(option.device.deviceId)
    ) {
      credentials.onChange({
        ...credentials.value,
        deviceIds: [...credentials.value.deviceIds, option.device.deviceId],
      })
    }

    range.insertNode(chip)
    const trailing = document.createTextNode(' ')

    chip.after(trailing)
    range.setStartAfter(trailing)
    range.collapse(true)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    setQuery(null)
    onEdited()
  }

  /** Handles the picker's keys; true when the key was its to take. */
  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): boolean {
    // An IME's Enter confirms its candidate, not a member.
    if (matches.length === 0 || e.nativeEvent.isComposing) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      move(e.key === 'ArrowDown' ? 1 : -1, matches.length)
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      if (active < 0) {
        setQuery(null)

        return false
      }
      select(matches[active] ?? matches[0])
    } else if (e.key === 'Escape') {
      dismiss()
    } else return false
    e.preventDefault()

    return true
  }

  async function offerInvites(ids: string[]) {
    if (!scope?.sessionId || ids.length === 0) return
    const { participants, shareable } = await api.agentGetConversationParticipants(
      scope.sessionId,
      scope.teamId,
    )
    const joined = new Set(participants.map((participant) => participant.id))

    // Only what may be shared offers to invite: never a Bot or what an agent opened.
    setUninvited(
      shareable === false ? [] : members.filter((m) => ids.includes(m.id) && !joined.has(m.id)),
    )
  }

  /** Read the mentions before the composer clears; ask about them once sent. */
  function wrapSend(send: ComposerSend): ComposerSend {
    if (connector.open) return () => false

    return (text, filePaths, _mentions, options) => {
      const mentions = mentionedChipOffsetsFor(editorRef.current, text)
      const editor = editorRef.current
      const selectedModel = mentionedModelHint(editor, text)
      const modelHint = modelsEnabled || selectedModel?.required ? selectedModel : undefined
      const ids = [
        ...new Set(mentions.map((mention) => mention.id).filter((id) => !id.startsWith('agent:'))),
      ]
      const sendDraft = () =>
        send(text, filePaths, mentions, {
          ...options,
          ...(modelHint?.required ? { mode: 'queue' as const } : {}),
          ...(modelHint ? { modelHint } : {}),
        })
      const accepted = modelHint?.required
        ? bergaCapabilities(teamId)
            .then((caps) => {
              if (
                !caps.requiredReviewer ||
                !scope?.berga ||
                options?.mode === 'computerWait' ||
                editorRef.current !== editor
              )
                throw new Error('Required reviewer unavailable')

              return sendDraft()
            })
            .catch(() => {
              toast.error(
                t('Could not send the message'),
                t('Required reviewers are unavailable here.'),
              )

              return false
            })
        : sendDraft()

      setQuery(null)
      // Only a message that went out addresses anyone; a refused send leaves
      // the chips in the composer and nobody uninvited.
      if (accepted) offerInvites(ids).catch(() => setUninvited([]))

      return accepted
    }
  }

  const ui = (
    <>
      {connector.panel}
      {query !== null && (
        <MentionReadErrors team={team} access={channelId ? access : undefined} chats={chats} />
      )}
      <MentionPicker
        allDevices={credentials?.options.devices ?? []}
        options={matches}
        active={active}
        anchor={anchor}
        onSelect={select}
        onActive={setActive}
        onClose={() => setQuery(null)}
      />
      <MentionInvites
        chat={chat}
        teamId={teamId}
        sessionId={scope?.sessionId}
        uninvited={uninvited}
        onClose={() => setUninvited([])}
      />
    </>
  )

  return { onInput, onKeyDown, wrapSend, ui }
}
