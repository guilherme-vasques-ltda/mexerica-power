// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { fallbackModelChoicesQuery } from '../ai-fallback/queries'

import type { MigrationPreview } from '../../../shared/mexerica/bot-migration'
import type { BotImportPreview, BotImportSelection } from '../../api/bot-import-types'

type Picks = NonNullable<BotImportSelection['models']>

// Compare on this computer only. Never send a source hint to discover available models.
export function useMigrationModels(
  teamId: string,
  source?: MigrationPreview,
  preview?: BotImportPreview,
  results?: boolean,
) {
  const [choices, setChoices] = useState<Picks>([])
  const [dropped, setDropped] = useState<string[]>([])
  const hints = new Map(source?.manifest.bots.map((bot) => [bot.key, bot.modelHint]))
  const enabled = Boolean(!results && preview?.manifest.bots.some((bot) => hints.get(bot.key)))
  const catalog = useQuery({
    ...fallbackModelChoicesQuery(teamId, preview?.target.runtimeId ?? ''),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const offered = new Set(catalog.data?.map((option) => option.value))
  const approved = preview?.selection?.models
  const selected = preview?.selection
    ? (approved ?? []).filter(({ key }) => !dropped.includes(key))
    : choices
  const change = (key: string, model: string, checked: boolean) => {
    setChoices((previous) => {
      const rest = previous.filter((row) => row.key !== key)

      return checked ? [...rest, { key, model }] : rest
    })
  }

  return {
    picks: selected.length ? { models: selected } : {},
    reset: () => {
      setChoices([])
      setDropped([])
    },
    forBot: (key: string) => {
      const checked = selected.find((row) => row.key === key)?.model
      const hint = hints.get(key)

      if (results) {
        const model = approved?.find((row) => row.key === key)?.model
        const item = preview?.items.find((row) => row.kind === 'bot' && row.key === key)

        if (model && !preview?.running && item && item.state !== 'applied')
          return {
            model,
            checked: Boolean(checked),
            toggle: (value: boolean) =>
              setDropped((previous) =>
                value ? previous.filter((id) => id !== key) : [...previous, key],
              ),
          }

        return checked ? { model: checked } : undefined
      }
      if (!hint || hint === 'default') return
      if (!checked && !offered.has(hint)) return { loading: catalog.isFetching }

      return {
        model: checked ?? hint,
        checked: Boolean(checked),
        toggle: (value: boolean) => change(key, hint, value),
      }
    },
  }
}

export type ModelChoice = ReturnType<typeof useMigrationModels>['forBot']
