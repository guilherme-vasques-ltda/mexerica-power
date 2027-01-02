import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'
import { ModalBody } from '../dialog/ModalLayout'

import { areaLabel, personalRead, personalReadError } from './personalReads'

import type { PersonalReadHistory as Entry } from './personalReads'

const stamp = { dateStyle: 'medium', timeStyle: 'short' } as const

export function PersonalReadHistory({
  teamId,
  triggerId,
  entries,
  onClose,
}: {
  teamId: string
  triggerId: string
  entries: Entry[]
  onClose: () => void
}) {
  const [selected, setSelected] = useState<string>()
  const result = useMutation({
    mutationFn: async (id: string) =>
      (await personalRead(teamId, { action: 'readResult', triggerId, resultId: id })) as {
        text: string
      },
    onError: personalReadError,
    gcTime: 0,
  })
  const label = {
    pending: t('In progress'),
    read: t('Read'),
    failed: t('Failed'),
    denied: t('Unavailable'),
  }

  return (
    <Modal open onClose={onClose} title={t('Private read history')} width={520}>
      <ModalBody>
        {entries.length ? (
          <ul className="space-y-3">
            {entries.map(({ id, at, areas, outcome, hasResult, skippedForDelay }) => (
              <li className="space-y-2 text-sm" key={id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <p>{areas.map(areaLabel).join(' · ')}</p>
                    <p className="text-xs text-secondary">
                      {clockLabel(at, stamp)} ·{' '}
                      {skippedForDelay ? t('The report was too late to start.') : label[outcome]}
                    </p>
                  </div>
                  {hasResult && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      disabled={result.isPending}
                      onClick={() => {
                        if (selected === id && result.data) {
                          setSelected(undefined)
                          result.reset()
                        } else {
                          setSelected(id)
                          result.mutate(id)
                        }
                      }}
                    >
                      {selected === id && result.data ? t('Hide') : t('Open')}
                    </Button>
                  )}
                </div>
                {selected === id && result.isPending && <p role="status">{t('Loading…')}</p>}
                {hasResult && selected === id && result.isSuccess && (
                  <p
                    dir="auto"
                    className="whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3"
                  >
                    {result.data.text}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-secondary">{t('No private runs yet.')}</p>
        )}
      </ModalBody>
    </Modal>
  )
}
