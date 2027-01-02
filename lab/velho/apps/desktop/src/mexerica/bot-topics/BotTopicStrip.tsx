// The strip over a Bot's chat (MEP-1539): the Bot's main conversation, its blank topics and the
// + that opens a new one. Each is its own conversation, so moving between them never stops a
// reply or touches a draft; nothing is copied from one to another.
import { LoaderCircle, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { TOPIC_MODEL_UNAVAILABLE } from '../../../shared/mexerica/bot-topics'
import { parseAtlasError } from '../../api/errors'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useAnsweredOnDevice } from '../../views/inbox/useInbox'
import { announce } from '../a11y/announce'

import { StartTopicDialog } from './StartTopicDialog'
import { RenameTopic, TopicMenu } from './TopicMenu'
import { botOrigin, rememberBotOrigin } from './topicOf'
import { TopicRail } from './TopicRail'
import { findBotMainChat, mayHaveTopics, useBotTopics, useCreateBotTopic } from './topics'
import { reusableTopic, topicTabs, useArchivedTabs } from './topicTabs'

import type { NewBotTopic } from '../../../shared/mexerica/bot-topics'
import type { TopicTab } from './topicTabs'

export function BotTopicStrip({
  teamId,
  bot,
  current,
  mainChatId,
  onOpen,
}: {
  teamId: string
  /** The Bot's session; undefined hides the strip, as for any chat that is not an own Bot's. */
  bot: string | undefined
  /** The conversation on screen: the main chat or one of the topics. */
  current: string
  /** The Bot's main chat when it is the one on screen; found on demand from a topic. */
  mainChatId?: string
  onOpen: (sessionId: string) => void
}) {
  const listed = useAgentSessions(teamId).data
  const row = bot ? listed?.find((session) => session.sessionId === bot) : undefined
  const { supported, topics, capabilities, nativeRuntimeId } = useBotTopics(
    teamId,
    mayHaveTopics(row) ? bot : undefined,
    mainChatId ? undefined : 30_000,
  )
  const answered = useAnsweredOnDevice()
  const { archived, setArchived } = useArchivedTabs(teamId, bot)
  const [editing, setEditing] = useState<TopicTab | null>(null)
  const [checking, setChecking] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState<{ id: string; text: string }>()
  const untitled = topics.some((topic) => topic.sessionId === current && !topic.title.trim())

  useEffect(() => {
    const pane = nav.current?.parentElement

    if (!pane || !untitled) return
    function changed(event: Event) {
      const target = event.target

      if (
        target instanceof HTMLElement &&
        target.matches('.atlas-composer[contenteditable="true"]')
      ) {
        setPreview({ id: current, text: target.textContent.slice(0, 100) })
      }
    }
    pane.addEventListener('input', changed)

    return () => pane.removeEventListener('input', changed)
  }, [current, untitled])
  const describedBy = useId()
  // A server that changes an untouched topic's model: + opens at once, and the chat's own picker
  // changes it. An older one takes it only when the topic is made, so + asks first. A model that
  // can no longer be used is asked for on either.
  const [choosing, setChoosing] = useState<'first' | 'refused' | null>(null)
  // Where the person is now; an answer that arrives after they moved on must not pull them back.
  const here = useRef<{ bot: string | undefined; current: string } | null>(null)

  useEffect(() => {
    here.current = { bot, current }
    if (bot && mainChatId) rememberBotOrigin(bot, mainChatId)

    return () => {
      here.current = null
    }
  }, [bot, current, mainChatId])

  const stillHere = (from: { bot: string; current: string }) =>
    here.current?.bot === from.bot && here.current.current === from.current

  const create = useCreateBotTopic(teamId, (made) => {
    setChoosing(null)
    if (!stillHere({ bot: made.bot, current: made.from })) return
    onOpen(made.sessionId)
    announce(t('Blank conversation opened'))
  })

  const [previous, setPrevious] = useState(current)

  if (previous !== current) {
    setPrevious(current)
    setEditing(null)
    setChoosing(null)
    setChecking(false)
    setPreview(undefined)
  }
  if (!bot || !supported) return null
  const onMain = current === mainChatId || !topics.some((topic) => topic.sessionId === current)
  const direct = capabilities.includes('repick_model')
  const asksFirst =
    !direct && (capabilities.includes('model') || capabilities.includes('instructions'))

  const start = (options?: NewBotTopic) =>
    create.mutate(
      { bot, from: current, options },
      {
        onError: (error) => {
          if (!stillHere({ bot, current })) return
          // A refused model leaves the choice open for another pick.
          if (parseAtlasError(error).code !== TOPIC_MODEL_UNAVAILABLE)
            toast.apiError(t('Could not open the blank conversation'), error)
          else if (choosing || !direct)
            toast.error(t('That model can no longer be used here. Choose another.'))
          else setChoosing('refused')
        },
      },
    )

  const tabs = topicTabs(teamId, topics, archived, answered, preview)
  const visible = tabs.filter((tab) => !tab.archived || tab.pending || tab.id === current)
  const active = visible.find((tab) => tab.id === current) ?? visible[0]
  const busy = create.isPending || checking
  const openMain = (beforeOpen?: () => void) => {
    function go(id: string) {
      beforeOpen?.()
      onOpen(id)
    }
    const origin = mainChatId ?? botOrigin(bot)

    if (origin) return go(origin)
    const from = { bot, current }

    void findBotMainChat(teamId, bot, listed).then(
      (chat) => {
        if (!stillHere(from)) return
        if (chat) go(chat)
        else toast.error(t('Failed to open task'))
      },
      (error: unknown) => toast.apiError(t('Failed to open task'), error),
    )
  }

  const select = (tab: TopicTab) => {
    if (tab.archived) setArchived(tab.id, false)
    if (tab === active) return
    if (tab.id) onOpen(tab.id)
    else openMain()
  }

  function archive(tab: TopicTab) {
    if (!tab.id || tab.archived) return
    const hide = () => setArchived(tab.id, true)

    if (tab !== active) return hide()
    const index = visible.indexOf(tab)
    const next = visible[index + 1] ?? visible[index - 1]

    if (!next.id) return openMain(hide)
    hide()
    onOpen(next.id)
  }
  const plus = async () => {
    if (asksFirst) return setChoosing('first')
    const from = { bot, current }
    const editor = nav.current?.parentElement?.querySelector<HTMLElement>(
      '.atlas-composer[contenteditable="true"]',
    )
    const candidates = topics.filter(
      (topic) =>
        !archived.has(topic.sessionId) && (topic.sessionId !== current || !editor?.textContent),
    )

    if (direct && candidates.length) {
      setChecking(true)
      const id = await reusableTopic(teamId, bot, candidates)

      if (!stillHere(from)) return
      setChecking(false)
      if (id) {
        if (id === current) editor?.focus()
        else onOpen(id)

        return
      }
    }
    start(direct && !onMain ? { from: current } : undefined)
  }
  const controls = { active, select, archive, rename: setEditing }

  return (
    <nav
      ref={nav}
      aria-label={t('Conversations with this Bot')}
      className="@container mx-3 mb-3 flex h-[42px] min-w-0 shrink-0 items-center gap-1 border-b border-line-control text-[13px]"
    >
      <TopicRail bot={bot} tabs={visible} {...controls} />
      <IconButton
        label={t('Start blank')}
        aria-describedby={describedBy}
        size="md"
        disabled={busy}
        icon={
          busy ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Plus />
        }
        onClick={() => void plus()}
      />
      <TopicMenu key={current} tabs={tabs} {...controls} />
      {editing && tabs.some((tab) => tab.id === editing.id) && (
        <RenameTopic teamId={teamId} tab={editing} close={() => setEditing(null)} />
      )}
      {choosing && (
        <StartTopicDialog
          teamId={teamId}
          capabilities={capabilities}
          nativeRuntimeId={nativeRuntimeId}
          refused={choosing === 'refused'}
          busy={create.isPending}
          onStart={start}
          onClose={() => setChoosing(null)}
        />
      )}
      <span id={describedBy} className="sr-only">
        {t(
          'Opens an empty conversation with the same Bot and its instructions, without copying other conversations.',
        )}
      </span>
    </nav>
  )
}
