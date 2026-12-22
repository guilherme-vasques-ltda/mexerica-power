import { useEffect, useId, useMemo, useState } from 'react'

import { t } from '../../i18n'
import { isMac } from '../../lib/platform'
import { searchKeyAction } from '../../lib/searchKeyboard'
import { selectedRow } from '../../mexerica/search/askBergaCommand'
import { openExtraSearchByIndex } from '../../mexerica/search/extraSearchOpen'
import { filterShows, splitSessions } from '../../mexerica/search/searchFilter'
import { useInboxMatches } from '../../mexerica/search/inboxSearch'
import { SearchCommandRows } from '../../mexerica/search/SearchCommandRows'
import { SearchResultsFooter, UnifiedSearchExtras } from '../../mexerica/search/UnifiedSearchExtras'
import { useMessageSearch } from '../../mexerica/search/useMessageSearch'
import { useSearchCommands } from '../../mexerica/search/useSearchCommands'
import { AgentAvatar } from '../agent/AgentAvatar'
import { Avatar } from '../Avatar'
import { ChatIcon } from '../channels/channelParts'
import { onBotsPage } from '../sidebar/chat-item'

import { searchPreview } from './matchedResource'
import { kindOf, metaFor, trackOpened } from './searchResultMeta'
import { GroupLabel } from './searchResultParts'
import { SearchResultRow } from './SearchResultRow'
import { useSearchResults } from './useSearchResults'

import type { SessionResult } from './useSearchResults'
import type { AskBerga } from '../../mexerica/search/askBergaCommand'
import type { SearchFilter } from '../../mexerica/search/searchFilter'
import type { TeamMember } from '../../types'
import type { RefObject } from 'react'

/** When it was opened, and whose it is when it isn't yours. */
export function SearchResults({
  teamId,
  userId,
  teamName,
  otherTeams = [],
  ask = null,
  mode,
  query,
  owner,
  filter = 'all',
  inputRef,
  pending,
  loadPeople,
  onChoosePerson,
  onOpen,
  onCommand,
}: {
  teamId: string
  userId: string
  teamName: string
  /** Teams ⌘K can switch to, as "Switch to …" actions. */
  otherTeams?: { id: string; name: string }[]
  ask?: AskBerga | null
  mode: 'sessions' | 'people'
  query: string
  owner: TeamMember | null
  /** Which kind of result to list; the Inbox's questions are found only in the unified search. */
  filter?: SearchFilter
  inputRef: RefObject<HTMLInputElement | null>
  pending: boolean
  loadPeople: () => Promise<TeamMember[]>
  onChoosePerson: (person: TeamMember) => void
  onOpen: (sessionId: string, beside: boolean) => void
  onCommand: (id: string) => void
}) {
  const results = useSearchResults(teamId, userId, mode, query, loadPeople, owner?.id)
  const [selected, setSelected] = useState<number | null>(null)
  const listId = useId()
  const commands = useSearchCommands(mode === 'sessions' && !owner, ask !== null, query, otherTeams)
  // As the sidebar lists them: chats and Bots under Bots, everything else under Tasks.
  const sessions = useMemo(
    () => splitSessions(results.sessions, filter, ({ conversation }) => onBotsPage(conversation)),
    [results.sessions, filter],
  )
  const inbox = useInboxMatches(
    teamId,
    query,
    mode === 'sessions' && !owner && filterShows(filter, 'inbox'),
  )
  const messages = useMessageSearch({
    teamId,
    query,
    ownerId: owner?.id,
    enabled: mode === 'sessions' && filterShows(filter, 'messages'),
  })
  const resultCount =
    mode === 'people'
      ? results.people.length
      : sessions.ordered.length + inbox.length + messages.hits.length
  const busy = pending || results.loading || (filter === 'messages' && messages.loading)
  // Commands are local, so they stay usable while only the sessions load.
  const count = commands.length + (busy ? 0 : resultCount)
  const selectedIndex = selectedRow(selected, count, ask !== null, busy || messages.loading)
  const activeId = count > 0 && selectedIndex >= 0 ? `${listId}-${selectedIndex}` : undefined

  useEffect(() => {
    const input = inputRef.current

    if (!input) return
    input.setAttribute('aria-controls', `${listId}-ask ${listId}-commands ${listId}`)
    if (activeId) input.setAttribute('aria-activedescendant', activeId)
    else input.removeAttribute('aria-activedescendant')
    document.getElementById(activeId ?? '')?.scrollIntoView({ block: 'nearest' })
    function onKey(event: KeyboardEvent) {
      const action = searchKeyAction(event, false, count, isMac)

      if (!action) return
      event.preventDefault()
      if (action === 'next' || action === 'previous') {
        setSelected((selectedIndex + (action === 'next' ? 1 : -1) + count) % count)
      } else if (selectedIndex < 0) {
        return
      } else if (selectedIndex < commands.length) {
        trackOpened('command', selectedIndex, 'keyboard', query)
        onCommand(commands[selectedIndex].id)
      } else if (mode === 'people') {
        trackOpened('person', selectedIndex, 'keyboard', query)
        onChoosePerson(results.people[selectedIndex])
      } else if (selectedIndex - commands.length >= sessions.ordered.length) {
        openExtraSearchByIndex({
          extraIndex: selectedIndex - commands.length - sessions.ordered.length,
          selectedIndex,
          teamId,
          query,
          beside: action === 'beside',
          inbox,
          messageHits: messages.hits,
          onOpen,
          onCommand,
        })
      } else {
        const result = sessions.ordered[selectedIndex - commands.length]

        trackOpened(kindOf(result), selectedIndex, 'keyboard', query)
        const { conversation } = result

        onOpen(conversation.sessionId, action === 'beside')
      }
    }
    input.addEventListener('keydown', onKey)

    return () => {
      input.removeEventListener('keydown', onKey)
      input.removeAttribute('aria-activedescendant')
      input.removeAttribute('aria-controls')
    }
  }, [
    activeId,
    commands,
    count,
    inputRef,
    listId,
    mode,
    onChoosePerson,
    onCommand,
    onOpen,
    query,
    results.people,
    sessions.ordered,
    inbox,
    messages.hits,
    teamId,
    selectedIndex,
  ])

  const ownerName = owner ? owner.name || owner.email : ''
  const heading = t('People in {team}', { team: teamName })
  const sessionRow = (result: SessionResult, index: number) => {
    const { conversation } = result
    const at = commands.length + index

    return (
      <SearchResultRow
        key={conversation.sessionId}
        id={`${listId}-${String(at)}`}
        preview={searchPreview(conversation, query)}
        title={conversation.title || conversation.firstMessage || t('Untitled task')}
        meta={metaFor(result, userId)}
        query={query}
        selected={at === selectedIndex}
        avatar={
          conversation.kind === 'channel' ? (
            <ChatIcon faces={conversation.faces} title={conversation.title} size={24} />
          ) : (
            // A Task wears its runtime's mark, as in the sidebar.
            <span className="flex size-6 shrink-0 items-center justify-center">
              <AgentAvatar
                agentId={conversation.sessionId}
                provider={conversation.agentRuntime}
                runtimeId={conversation.runtimeId}
                face={false}
                size={18}
              />
            </span>
          )
        }
        action={t('Open')}
        onSelect={() => setSelected(at)}
        onOpen={(beside) => {
          trackOpened(kindOf(result), at, 'mouse', query)
          onOpen(conversation.sessionId, beside)
        }}
      />
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      {commands.length > 0 && (
        <SearchCommandRows
          listId={listId}
          commands={commands}
          ask={ask}
          query={query}
          selectedIndex={selectedIndex}
          onSelect={setSelected}
          onRun={(command) => {
            trackOpened('command', commands.indexOf(command), 'mouse', query)
            onCommand(command.id)
          }}
        />
      )}
      <div
        id={listId}
        role="listbox"
        aria-label={mode === 'people' ? heading : t('Search Bots and tasks')}
        aria-busy={busy}
        className="space-y-0.5 px-2 pb-2"
      >
        {!busy && mode === 'people' && resultCount > 0 && <GroupLabel text={heading} />}
        {!busy &&
          mode === 'people' &&
          results.people.map((person, index) => (
            <SearchResultRow
              key={person.id}
              id={`${listId}-${index}`}
              title={person.name || person.email}
              meta={person.email}
              query={query}
              selected={index === selectedIndex}
              avatar={
                <Avatar
                  src={person.avatarURL}
                  name={person.name || person.email}
                  size={24}
                  className="shrink-0 rounded-full"
                />
              }
              action={t('View Bots and tasks')}
              onSelect={() => setSelected(index)}
              onOpen={() => {
                trackOpened('person', index, 'mouse', query)
                onChoosePerson(person)
              }}
            />
          ))}
        {!busy && mode === 'sessions' && sessions.chats.length > 0 && (
          <GroupLabel text={owner ? t('Bots by {name}', { name: ownerName }) : t('Bots')} />
        )}
        {!busy && mode === 'sessions' && sessions.chats.map(sessionRow)}
        {!busy && mode === 'sessions' && sessions.tasks.length > 0 && (
          <GroupLabel text={owner ? t('Tasks by {name}', { name: ownerName }) : t('Tasks')} />
        )}
        {!busy &&
          mode === 'sessions' &&
          sessions.tasks.map((result, index) => sessionRow(result, sessions.chats.length + index))}
        {!busy && (
          <UnifiedSearchExtras
            listId={listId}
            teamId={teamId}
            query={query}
            firstIndex={commands.length + sessions.ordered.length}
            selectedIndex={selectedIndex}
            inbox={inbox}
            messages={messages}
            onSelect={setSelected}
            onOpen={onOpen}
            onCommand={onCommand}
          />
        )}
      </div>
      <SearchResultsFooter
        busy={busy}
        messagesLoading={messages.loading}
        error={results.error}
        recent={results.recent}
        mode={mode}
        resultCount={resultCount}
        count={count}
        hasMore={results.hasMore}
        loadingMore={results.loadingMore}
        onRetry={results.retry}
        onLoadMore={() => void results.loadMore()}
      />
    </div>
  )
}
