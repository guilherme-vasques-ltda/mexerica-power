import { useState } from 'react'

import { SummarySection } from '../../components/agent/summary/SummarySection'
import { InputGroup, InputGroupInput, fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { matchesPack } from './client'
import { botPacksText } from './texts'
import { useBotPacks, useBotPacksChange, useBotPacksOffer } from './use-bot-packs'

import type { PacksView, PackState } from './client'

/** Chat details show all packs. In Settings the Skills and Connections tabs share the same data. */
export function BotPacksSection({
  teamId,
  bot,
  owned,
  view = 'all',
}: {
  teamId: string
  bot: string
  owned: boolean
  view?: PacksView
}) {
  const offer = useBotPacksOffer(owned)
  const read = useBotPacks(teamId, bot, owned && offer.data === true)
  const change = useBotPacksChange(teamId, bot, view)
  const [query, setQuery] = useState('')
  const list = read.data
  const skills = view === 'skills'

  if (!owned) return null
  const title = skills
    ? t('Team skills')
    : view === 'connections'
      ? t('Connections')
      : botPacksText.title()

  if (offer.isError || (offer.data && read.isError))
    return (
      <SummarySection title={title}>
        <ReadFailed
          text={skills ? t('Could not load skills.') : botPacksText.readFailed()}
          onRetry={() => {
            if (offer.isError) void offer.refetch()
            else void read.refetch()
          }}
        />
      </SummarySection>
    )
  if (skills && (offer.isPending || (offer.data && read.isPending)))
    return (
      <p role="status" className="text-xs text-secondary">
        {t('Loading…')}
      </p>
    )
  if (!offer.data || !list || (skills && !list.allKinds))
    return skills ? (
      <SummarySection title={title}>
        <p className="text-xs text-secondary">{t('Not available')}</p>
      </SummarySection>
    ) : null

  const save = (id: string, state: PackState) =>
    change.mutate({
      ...list,
      packs: list.packs.map((pack) => (pack.id === id ? { ...pack, state } : pack)),
    })
  const packs = list.packs.filter((pack) => view === 'all' || (pack.kind === 'skill') === skills)
  const shown = packs.filter((pack) => matchesPack(pack, query))
  const options = [
    { value: 'always', label: botPacksText.always() },
    { value: 'catalog', label: botPacksText.catalog() },
    { value: 'off', label: botPacksText.off() },
  ]
  const search = skills
    ? t('Search skills')
    : view === 'connections'
      ? t('Search connections')
      : botPacksText.search()

  return (
    <SummarySection title={title}>
      <div className="space-y-3">
        {skills ? (
          <p className="text-xs text-secondary">
            {t('Approved team skills are offered by default. Changes here apply only to this Bot.')}
          </p>
        ) : null}
        {view === 'all' ? (
          <>
            <p className="text-xs text-secondary">{botPacksText.explain()}</p>
            {packs.some((pack) => pack.kind === 'skill') && (
              <p className="text-xs text-secondary">{botPacksText.skillNote()}</p>
            )}
          </>
        ) : (
          packs.length > 0 && (
            <details className="space-y-1 text-xs text-secondary">
              <summary className="cursor-pointer font-medium">{t('How it works')}</summary>
              <p>{botPacksText.explain()}</p>
              {skills && <p>{botPacksText.skillNote()}</p>}
            </details>
          )
        )}
        {view !== 'connections' && list.missingRequestedSkill && (
          <div role="status">
            {read.isFetching || read.saving ? (
              <p className="text-xs text-secondary">{t('Loading…')}</p>
            ) : (
              <ReadFailed
                text={t(
                  'A team skill set to On request is unavailable. Try again to refresh the list.',
                )}
                onRetry={() => void read.refetch()}
              />
            )}
          </div>
        )}
        {packs.length === 0 ? (
          <p className="text-xs text-secondary">
            {skills ? t('No team skills available for this Bot.') : botPacksText.empty()}
          </p>
        ) : (
          <>
            {skills && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary">
                {options.map(({ value, label }) => (
                  <span key={value} className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className={
                        value === 'always'
                          ? 'size-2 rounded-full bg-status-success'
                          : value === 'catalog'
                            ? 'size-2 rounded-full bg-action-primary'
                            : 'size-2 rounded-full bg-line-control'
                      }
                    />
                    {label} · {packs.filter((pack) => pack.state === value).length}
                  </span>
                ))}
              </div>
            )}
            <InputGroup>
              <InputGroupInput
                aria-label={search}
                placeholder={search}
                className={`${fieldClass} h-8`}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </InputGroup>
            {shown.length === 0 && (
              <p className="text-xs text-secondary">
                {skills ? t('No skills match your search.') : botPacksText.noMatch()}
              </p>
            )}
            <ul className="space-y-3">
              {shown.map((pack) => (
                <li key={pack.id} className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 basis-36 space-y-0.5">
                    <div className="break-words text-[13px] font-medium text-main" dir="auto">
                      {pack.name}
                    </div>
                    <div dir="auto" className="line-clamp-2 break-words text-xs text-secondary">
                      {skills ? pack.description : botPacksText.kind(pack.kind)}
                    </div>
                  </div>
                  <AppSelect
                    size="sm"
                    ariaLabel={pack.name}
                    value={pack.state}
                    options={options}
                    className="max-w-full"
                    disabled={read.saving || change.isPending}
                    onValueChange={(value) => save(pack.id, value as PackState)}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </SummarySection>
  )
}
