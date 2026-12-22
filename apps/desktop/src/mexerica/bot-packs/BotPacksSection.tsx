import { useState } from 'react'

import { SummarySection } from '../../components/agent/summary/SummarySection'
import { InputGroup, InputGroupInput, fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { matchesPack } from './client'
import { botPacksText } from './texts'
import { useBotPacks, useBotPacksChange, useBotPacksOffer } from './use-bot-packs'

import type { PackState } from './client'

/**
 * The Bot panel's "Connections and skills" card, for the Bot's owner only and only where the server
 * announces it; an older server, a 404 on the bot's route or someone else's Bot shows nothing.
 */
export function BotPacksSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const offered = useBotPacksOffer(owned)
  const read = useBotPacks(teamId, bot, owned && offered)
  const change = useBotPacksChange(teamId, bot)
  const [query, setQuery] = useState('')
  const list = read.data
  const packs = list?.packs

  if (!owned || !offered || (!packs && !read.isError)) return null
  const save = (id: string, state: PackState) =>
    list &&
    change.mutate({
      ...list,
      packs: list.packs.map((pack) => (pack.id === id ? { ...pack, state } : pack)),
    })
  const shown = packs?.filter((pack) => matchesPack(pack, query)) ?? []
  const options = [
    { value: 'always', label: botPacksText.always() },
    { value: 'catalog', label: botPacksText.catalog() },
    { value: 'off', label: botPacksText.off() },
  ]

  return (
    <SummarySection title={botPacksText.title()}>
      {packs ? (
        <div className="space-y-3">
          <p className="text-xs text-secondary">{botPacksText.explain()}</p>
          {packs.some((pack) => pack.kind === 'skill') && (
            <p className="text-xs text-secondary">{botPacksText.skillNote()}</p>
          )}
          {packs.length === 0 ? (
            <p className="text-xs text-secondary">{botPacksText.empty()}</p>
          ) : (
            <>
              <InputGroup>
                <InputGroupInput
                  aria-label={botPacksText.search()}
                  placeholder={botPacksText.search()}
                  className={`${fieldClass} h-8`}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </InputGroup>
              {shown.length === 0 && (
                <p className="text-xs text-secondary">{botPacksText.noMatch()}</p>
              )}
              <ul className="space-y-2">
                {shown.map((pack) => (
                  <li key={pack.id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="truncate text-sm text-primary">{pack.name}</div>
                      <div className="truncate text-xs text-secondary">
                        {botPacksText.kind(pack.kind)}
                      </div>
                    </div>
                    <AppSelect
                      size="sm"
                      ariaLabel={pack.name}
                      value={pack.state}
                      options={options}
                      disabled={change.isPending}
                      onValueChange={(value) => save(pack.id, value as PackState)}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        <ReadFailed text={botPacksText.readFailed()} onRetry={() => void read.refetch()} />
      )}
    </SummarySection>
  )
}
