import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { HomeError } from '../home/client'

import { PersonalReadScopeFields } from './PersonalReadScopeFields'
import {
  areaLabel,
  fieldCaption,
  personalRead,
  personalReadError,
  personalReadKey,
  scopeCaption,
} from './personalReads'

import type {
  PersonalReadArea,
  PersonalReadReceipt,
  PersonalReadScope,
} from './personalReadContract'
import type { PersonalReadView } from './personalReads'

export function PersonalReadReview({
  teamId,
  triggerId,
  area,
  data,
  unsaved,
  editorRevision,
  onRevision,
  onClose,
}: {
  teamId: string
  triggerId: string
  area: PersonalReadArea
  data: PersonalReadView
  unsaved: boolean
  editorRevision: number
  onRevision: (revision: number) => void
  onClose: () => void
}) {
  const client = useQueryClient()
  const [selected, setSelected] = useState<{
    scope: PersonalReadScope
    creation: number | null
  } | null>(null)
  const [receipt, setReceipt] = useState<PersonalReadReceipt>()
  const heading = useRef<HTMLParagraphElement>(null)
  const { context, options, limits } = data
  const scope = selected?.scope
  const change = useMutation({
    mutationFn: async () => {
      if (!selected || !context || unsaved) return
      const input = { ...selected, basis: context.basis, triggerId, editorRevision }

      if (!receipt) {
        setReceipt(
          (await personalRead(teamId, { action: 'preview', ...input })) as PersonalReadReceipt,
        )

        return
      }
      const { revision } = (await personalRead(teamId, {
        action: 'confirm',
        ...input,
        ...receipt,
      })) as { revision: number }

      onRevision(revision)
      await client.invalidateQueries({ queryKey: personalReadKey(teamId) })
      onClose()
    },
    onError: (error) => {
      if (error instanceof HomeError && error.status === 409) {
        setReceipt(undefined)
        void client.invalidateQueries({ queryKey: personalReadKey(teamId) })
      }
      personalReadError(error)
    },
  })

  useEffect(() => {
    if (receipt) heading.current?.focus()
  }, [receipt])

  if (!context || !options) return null
  const reviewing = Boolean(receipt && scope)

  return (
    <Modal
      open
      onClose={change.isPending ? undefined : onClose}
      title={reviewing ? t('Review read access') : areaLabel(area)}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" disabled={change.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!scope || unsaved || change.isPending}
            onClick={() => change.mutate()}
          >
            {reviewing ? t('Allow reading') : t('Review')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        {scope && reviewing ? (
          <div className="space-y-3 text-sm">
            <p ref={heading} tabIndex={-1} className="outline-none">
              {t('The selected AI receives these fields when the routine runs.')}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {[
                [t('Bot'), context.bot],
                [t('Automation'), context.automation],
                [t('Destination'), context.destination],
                [t('Model'), context.model],
                [t('Area'), areaLabel(area)],
                [t('Scope'), scopeCaption(scope, options)],
                [t('Fields'), fieldCaption(scope)],
              ].map(([key, value]) => (
                <div className="contents" key={key}>
                  <dt className="text-secondary">{key}</dt>
                  <dd className="min-w-0 break-words">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="space-y-1 rounded-lg bg-surface-sunken p-3">
              <p className="text-xs text-secondary">{t('Fictional example')}</p>
              <p>{example(scope)}</p>
            </div>
            <p className="text-xs leading-5 text-secondary">
              {t(
                'Each run uses your AI balance, up to {rows} items per area and {tokens} output tokens.',
                {
                  rows: limits.rows,
                  tokens: limits.output,
                },
              )}
            </p>
            <p className="text-xs leading-5 text-secondary">
              {t('Maximum input')} ·{' '}
              <bdi>{new Intl.NumberFormat(locale).format(limits.input / 1_000)} kB</bdi>
            </p>
            <p className="text-xs leading-5 text-secondary">
              {t(
                'Open the result in this routine’s private history after it runs. The AI can only return text here.',
              )}
            </p>
          </div>
        ) : (
          <PersonalReadScopeFields
            area={area}
            options={options}
            onChange={(scope, creation) => setSelected(scope ? { scope, creation } : null)}
          />
        )}
      </ModalBody>
    </Modal>
  )
}

function example(scope: PersonalReadScope) {
  if (scope.area === 'notes')
    return t('Studio · Weekly notes · The team will review the draft on Friday.')
  if (scope.area === 'tasks') return t('Inbox · Send the draft · Due 12 May · High priority')

  return [
    scope.name && 'Sam Rivera',
    scope.dateLabel !== null &&
      new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(
        new Date('2000-05-12T00:00:00.000Z'),
      ),
  ]
    .filter(Boolean)
    .join(' · ')
}
