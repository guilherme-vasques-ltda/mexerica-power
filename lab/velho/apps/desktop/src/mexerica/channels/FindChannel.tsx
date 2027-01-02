import { ChevronRight, Loader2, Search } from 'lucide-react'
import { useDeferredValue, useState } from 'react'

import { markChannel } from '../../components/channels/channelKind'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { ChannelMark } from './ChannelMark'
import { useOpenChannels } from './useOpenChannels'

import type { OpenChannel } from '../../../shared/mexerica/channels'

const people = (n: number) => (n === 1 ? t('1 person') : t('{n} people', { n }))
const agents = (n: number) => (n === 1 ? t('1 Agent') : t('{n} Agents', { n }))
const inside = (channel: OpenChannel) =>
  [
    people(channel.people),
    channel.agents > 0 && agents(channel.agents),
    !channel.canReply && t('Read only'),
  ]
    .filter(Boolean)
    .join(' · ')

/** The channels open to the team that the viewer is not in yet. */
export function FindChannel({
  teamId,
  onClose,
  onOpen,
}: {
  teamId: string
  onClose: () => void
  onOpen: (sessionId: string) => void
}) {
  const [search, setSearch] = useState('')
  const found = useOpenChannels(teamId, useDeferredValue(search.trim()), true)
  const { channels = [] } = found

  return (
    <Modal
      open
      title={t('Find a channel')}
      description={t('Channels open to the team that you are not in yet.')}
      appearance="prompt"
      width={480}
      onClose={onClose}
    >
      <div className="flex flex-col gap-2 px-5 pb-5">
        <InputGroup className="flex h-9 items-center gap-2 rounded-lg border border-line-control px-2.5">
          <Search aria-hidden className="size-4 shrink-0 text-tertiary" />
          <InputGroupInput
            value={search}
            maxLength={200}
            aria-label={t('Search channels')}
            placeholder={t('Search channels')}
            onChange={(event) => setSearch(event.target.value)}
            className="text-[13px] text-main placeholder:text-tertiary"
          />
          {found.isFetching && (
            <Loader2
              aria-hidden
              className="size-3.5 animate-spin text-tertiary motion-reduce:animate-none"
            />
          )}
        </InputGroup>
        <div className="-mx-2 h-[320px] overflow-y-auto scrollbar-thin">
          {found.isError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 px-2 py-1.5 text-[13px] text-secondary"
            >
              {t('Could not load the channels.')}
              <Button variant="secondary" size="sm" onClick={() => void found.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          ) : (
            channels.length === 0 &&
            !found.isPending && (
              <p role="status" className="px-2 py-1.5 text-[13px] text-secondary">
                {search.trim()
                  ? t('No open channel with that name.')
                  : t('You are already in every channel open to the team.')}
              </p>
            )
          )}
          <ul>
            {channels.map((channel) => (
              <li key={channel.sessionId}>
                <button
                  type="button"
                  onClick={() => {
                    markChannel(channel.sessionId)
                    onOpen(channel.sessionId)
                  }}
                  className="flex min-h-12 w-full items-center gap-2.5 rounded-lg px-2 py-1 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center text-secondary">
                    <ChannelMark />
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="block truncate text-[13px] font-medium text-main">
                      <bdi>{channel.title}</bdi>
                    </span>
                    <span className="block truncate text-[12px] text-secondary">
                      {inside(channel)}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-tertiary rtl:-scale-x-100"
                  />
                </button>
              </li>
            ))}
          </ul>
          {found.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              className="ms-2 mt-1"
              disabled={found.isFetchingNextPage}
              onClick={() => void found.fetchNextPage()}
            >
              {t('Show more')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
