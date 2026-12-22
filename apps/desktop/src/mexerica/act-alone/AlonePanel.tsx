import { useQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { kindName } from './labels'
import { aloneQuery, useActAlone, useSaveAlone } from './queries'
import { ALONE_KINDS } from './types'

import type { AloneChange, AloneSettings } from './types'

function Choices({
  settings: { off, ask },
  busy,
  onSave,
}: {
  settings: AloneSettings
  busy: boolean
  onSave: (change: AloneChange) => void
}) {
  return (
    <>
      <div className="flex items-start gap-3">
        <p className="min-w-0 max-w-prose flex-1 text-[12.5px] text-secondary">
          {off
            ? t('Off: Berga and your Bots ask before every one of these.')
            : t(
                'When you ask in your private chat, Berga and the Bots that approve automatically do this right away. You see what changed and can undo it for 30 days.',
              )}
        </p>
        <Switch
          checked={!off}
          disabled={busy}
          label={t('Act without asking when it can be undone')}
          onChange={(on) => onSave({ off: !on })}
        />
      </div>
      {!off && (
        <fieldset className="flex flex-col">
          <legend className="pb-1 text-[12px] font-medium text-secondary">
            {t('Always ask first about')}
          </legend>
          {ALONE_KINDS.map((kind) => (
            <div key={kind} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 text-[13px] text-primary">{kindName(kind)}</span>
              <Switch
                checked={ask.includes(kind)}
                disabled={busy}
                label={t('Always ask first: {what}', { what: kindName(kind) })}
                onChange={(next) => onSave({ kind, ask: next })}
              />
            </div>
          ))}
        </fieldset>
      )}
    </>
  )
}

/** The one place that turns acting without asking off, whole or by kind. Older servers hide it. */
export function AlonePanel({ teamId, userId }: { teamId: string; userId: string }) {
  const enabled = useActAlone(teamId)
  const settings = useQuery({ ...aloneQuery(teamId, userId), enabled }, queryClient)
  const save = useSaveAlone(teamId, userId)

  if (!enabled) return null

  return (
    <section
      aria-label={t('Act without asking when it can be undone')}
      className="mb-6 flex flex-col gap-3"
    >
      <h2 className="text-[13px] font-semibold text-primary">
        {t('Act without asking when it can be undone')}
      </h2>
      {settings.isPending && <p className="text-[12.5px] text-tertiary">{t('Loading…')}</p>}
      {settings.isError && (
        <div role="status" className="flex items-center gap-2 text-[12.5px] text-secondary">
          <span className="min-w-0 flex-1">{t('Could not load your choices.')}</span>
          <Button size="xs" variant="secondary" onClick={() => void settings.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {settings.data && (
        <Choices
          settings={settings.data}
          busy={save.isPending}
          onSave={(change) =>
            save.mutate(change, { onError: () => toast.error(t('Could not save. Try again.')) })
          }
        />
      )}
    </section>
  )
}
