import { useMutation, useQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { saveLocalDictation, useLocalDictationOn } from './local-dictation'
import { SettingsRow } from './SettingsCard'

import type {
  LocalDictationAction,
  LocalDictationProblem,
  LocalDictationStatus,
} from '../../../shared/mexerica/voice/local-dictation'

const queryKey = ['mexerica', 'local-dictation']
const POLL_MS = 500

const megabytes = (bytes: number) => `${String(Math.round(bytes / 1_000_000))} MB`

function problemText(problem: LocalDictationProblem, size: string): string {
  if (problem === 'download') return t('The download stopped. Check your connection and try again.')
  if (problem === 'checksum')
    return t('The downloaded file did not match, so it was not kept. Try again.')
  if (problem === 'space')
    return t('There is not enough space on this computer. Free up {size} and try again.', { size })

  return t('Could not save the speech model on this computer. Try again.')
}

/** Dictation made by this computer: nothing shows in a version of the app without the engine. */
export function LocalDictationSetting({ account }: { account: string | null }) {
  const on = useLocalDictationOn(account)
  const query = useQuery(
    {
      queryKey,
      queryFn: async (): Promise<LocalDictationStatus> =>
        (await window.api.mexericaLocalDictation?.()) ?? { state: 'off' },
      networkMode: 'always',
      retry: false,
      refetchInterval: ({ state }) => (state.data?.state === 'downloading' ? POLL_MS : false),
    },
    queryClient,
  )
  const change = useMutation(
    {
      mutationFn: async (action: LocalDictationAction) =>
        window.api.mexericaLocalDictation?.(action),
      networkMode: 'always',
      onSuccess: (status) => queryClient.setQueryData(queryKey, status),
    },
    queryClient,
  )
  const status: LocalDictationStatus = query.data ?? { state: 'off' }

  if (!account || (status.state === 'off' && !on)) return null
  if (status.state === 'off')
    return (
      <SettingsRow
        label={t('On this computer')}
        description={t(
          'Dictation on this computer is not in this version of the app. Turn it off in Settings > Voice to use another service.',
        )}
        control={
          <Switch
            checked
            label={t('Dictate on this computer')}
            onChange={() => saveLocalDictation(account, false)}
          />
        }
      />
    )
  const size = megabytes(status.bytes)
  const act = (action: LocalDictationAction) => () => {
    if (action === 'remove') saveLocalDictation(account, false)
    change.mutate(action)
  }

  return (
    <SettingsRow
      label={t('On this computer')}
      description={t(
        'Free, and works without internet after one download of {size}. The recording stays on this computer.',
        { size },
      )}
      control={
        (status.state === 'ready' || on) && (
          <Switch
            checked={on}
            label={t('Dictate on this computer')}
            onChange={(next) => saveLocalDictation(account, next)}
          />
        )
      }
    >
      {status.state === 'missing' && (
        <>
          {status.problem && (
            <p role="status" className="text-[12px] text-error">
              {problemText(status.problem, size)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
            <span className="min-w-0 flex-1 basis-48">
              {t('The download comes from Hugging Face and GitHub.')}
            </span>
            <Button
              size="xs"
              variant="secondary"
              disabled={change.isPending}
              onClick={act('download')}
            >
              {status.problem ? t('Try again') : t('Download')}
            </Button>
          </div>
        </>
      )}
      {status.state === 'downloading' && (
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
          <div className="min-w-0 flex-1 basis-48 space-y-1">
            <p className="tabular-nums">
              {t('Downloading the speech model: {done} of {size}', {
                done: megabytes(status.done),
                size,
              })}
            </p>
            <span
              role="progressbar"
              aria-label={t('On this computer')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((status.done / status.bytes) * 100)}
              className="block h-1.5 overflow-hidden rounded-full bg-surface-sunken"
            >
              <span
                className="block h-full rounded-full bg-action-primary"
                style={{ width: `${String((status.done / status.bytes) * 100)}%` }}
              />
            </span>
          </div>
          <Button size="xs" variant="secondary" onClick={act('cancel')}>
            {t('Cancel')}
          </Button>
        </div>
      )}
      {status.state === 'ready' && (
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
          <span className="min-w-0 flex-1 basis-48">
            {t('It may get more words wrong with some accents. Review the text before sending.')}
          </span>
          <Button size="xs" variant="secondary" disabled={change.isPending} onClick={act('remove')}>
            {t('Remove')}
          </Button>
        </div>
      )}
      <p className="text-[11px] text-tertiary">
        {t('Speech model: {name} by {author}, {license}, converted to run here.', {
          name: 'Parakeet TDT 0.6B v3',
          author: 'NVIDIA',
          license: 'CC BY 4.0',
        })}
      </p>
    </SettingsRow>
  )
}
