import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import {
  areaLabel,
  personalRead,
  personalReadError,
  personalReadKey,
  personalReadManagement,
} from './personalReads'

import type { PersonalReadOperation } from './personalReadContract'

export function PersonalReadManagement({
  teamId,
  onClose,
}: {
  teamId: string
  onClose: () => void
}) {
  const query = useQuery(personalReadManagement(teamId))
  const client = useQueryClient()
  const remove = useMutation({
    mutationFn: (request: PersonalReadOperation['request']) => personalRead(teamId, request),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: personalReadKey(teamId) })
    },
    onError: personalReadError,
  })
  const entries = query.data?.entries ?? []

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Manage read access')}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
          {entries.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              disabled={remove.isPending}
              onClick={() => remove.mutate({ action: 'revokeAll' })}
            >
              {t('Revoke all access')}
            </Button>
          )}
        </ModalFooter>
      }
    >
      <ModalBody>
        {query.isError ? (
          <Button type="button" variant="secondary" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        ) : query.isPending ? (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        ) : entries.length ? (
          <ul className="space-y-4">
            {entries.map(({ triggerId, title, grants }) => (
              <li className="space-y-2" key={triggerId}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold break-words">{title}</h3>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ action: 'revokeRoutine', triggerId })}
                  >
                    {t('Revoke routine access')}
                  </Button>
                </div>
                <ul className="space-y-2">
                  {grants.map(({ area, current }) => (
                    <li
                      key={area}
                      className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary"
                    >
                      <span>
                        {areaLabel(area)}
                        {!current && ` · ${t('Review again')}`}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate({ action: 'revokeArea', triggerId, area })}
                      >
                        {t('Revoke {area}', { area: areaLabel(area) })}
                      </Button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-secondary">{t('No personal read access in this team.')}</p>
        )}
      </ModalBody>
    </Modal>
  )
}
