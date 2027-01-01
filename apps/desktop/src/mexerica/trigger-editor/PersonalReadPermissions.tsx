import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { HomeError } from '../home/client'

import { PersonalReadDelay } from './PersonalReadDelay'
import { PersonalReadHistory } from './PersonalReadHistory'
import { PersonalReadManagement } from './PersonalReadManagement'
import { PersonalReadReview } from './PersonalReadReview'
import {
  areaLabel,
  personalRead,
  personalReadAreas,
  personalReadError,
  personalReadKey,
  personalReadQuery,
  scopeCaption,
} from './personalReads'

import type { PersonalReadArea, PersonalReadOperation } from './personalReadContract'
import type { PersonalReadView } from './personalReads'

type Props = {
  teamId: string
  triggerId: string
  unsaved: boolean
  editorRevision: number
  onReload: () => Promise<void>
}

export function PersonalReadPermissions(props: Props) {
  const query = useQuery(personalReadQuery(props.teamId, props.triggerId))

  if (!query.data && !query.isError) return null

  return query.isError ? (
    <div className="space-y-2">
      <p role="status" className="text-sm text-secondary">
        {t('Could not load read access')}
      </p>
      <Button type="button" variant="secondary" size="xs" onClick={() => void query.refetch()}>
        {t('Try again')}
      </Button>
    </div>
  ) : query.data ? (
    <ReadSection {...props} data={query.data} />
  ) : null
}

function ReadSection({
  teamId,
  triggerId,
  unsaved,
  data,
  editorRevision,
  onReload,
}: Props & { data: PersonalReadView }) {
  const client = useQueryClient()
  const id = useId()
  const [revision, setRevision] = useState(editorRevision)
  const [area, setArea] = useState<PersonalReadArea>()
  const [panel, setPanel] = useState<'history' | 'manage' | 'ordinary'>()
  const change = useMutation({
    mutationFn: (request: PersonalReadOperation['request']) => personalRead(teamId, request),
    onSuccess: async (_data, request) => {
      if (request.action === 'ordinary') {
        setRevision((_data as { revision: number }).revision)
        setPanel(undefined)
      }
      if (request.action === 'setMaxDelay') setRevision((_data as { revision: number }).revision)
      await client.invalidateQueries({ queryKey: personalReadKey(teamId) })
    },
    onError: (error, request) => {
      if (request.action === 'ordinary' && error instanceof HomeError && error.status === 409) {
        setPanel(undefined)
        void client.invalidateQueries({ queryKey: personalReadKey(teamId) })
      }
      personalReadError(error)
    },
  })
  const { context, grants, options, protectedMode } = data
  const stale = data.editorRevision !== revision

  return (
    <fieldset className="min-w-0 space-y-3 border-t border-line-control pt-3">
      <legend className="text-secondary">{t('What this routine can read')}</legend>
      <p className="text-xs leading-5 text-secondary">
        {context
          ? t('Choose what goes to this Bot’s AI on its schedule.')
          : t(
              'Read access needs an active schedule, a private conversation and a supported AI model.',
            )}
      </p>
      {unsaved && (
        <p role="status" className="text-xs text-secondary">
          {t('Save before allowing access.')}
        </p>
      )}
      {stale && !unsaved && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-xs text-secondary">
            {t('The automation changed. Review what is shown and decide again.')}
          </p>
          <Button type="button" variant="secondary" size="xs" onClick={() => void onReload()}>
            {t('Reload')}
          </Button>
        </div>
      )}
      <div className="space-y-2">
        {personalReadAreas.map((name) => {
          const grant = grants.find(({ area }) => area === name)
          const canGrant = context?.areas.includes(name) && !unsaved && !stale
          const control = `${id}-${name}`

          return (
            <div key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="flex items-center gap-2">
                <Checkbox
                  id={control}
                  checked={Boolean(grant?.current)}
                  disabled={change.isPending || (!grant?.current && !canGrant)}
                  onCheckedChange={() => {
                    if (grant?.current)
                      change.mutate({ action: 'revokeArea', triggerId, area: name })
                    else if (canGrant) setArea(name)
                  }}
                />
                <label htmlFor={control}>{areaLabel(name)}</label>
              </div>
              {context && !context.areas.includes(name) && !grant && (
                <span className="text-xs text-secondary">{t('Unavailable')}</span>
              )}
              {grant && (
                <span className="text-xs text-secondary">
                  {scopeCaption(grant.scope, options)}
                  {!grant.current && ` · ${t('Review again')}`}
                </span>
              )}
              {grant && canGrant && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={change.isPending}
                  onClick={() => setArea(name)}
                >
                  {t('Review')}
                </Button>
              )}
              {grant && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={change.isPending}
                  onClick={() => change.mutate({ action: 'revokeArea', triggerId, area: name })}
                >
                  {t('Revoke {area}', { area: areaLabel(name) })}
                </Button>
              )}
            </div>
          )
        })}
      </div>
      {protectedMode && data.maxDelayMinutes !== undefined && (
        <PersonalReadDelay
          minutes={data.maxDelayMinutes}
          disabled={unsaved || stale || change.isPending}
          onChange={(minutes) =>
            change.mutate({ action: 'setMaxDelay', triggerId, editorRevision: revision, minutes })
          }
        />
      )}
      {protectedMode && (
        <p className="text-xs leading-5 text-secondary">
          {t(
            'Scheduled results stay in private history. With no current access, the routine waits.',
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="xs" onClick={() => setPanel('manage')}>
          {t('Manage read access')}
        </Button>
        {protectedMode && (
          <>
            <Button type="button" variant="secondary" size="xs" onClick={() => setPanel('history')}>
              {t('Private read history')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={unsaved || stale || change.isPending}
              onClick={() => setPanel('ordinary')}
            >
              {t('Resume ordinary runs')}
            </Button>
          </>
        )}
      </div>
      {area && !stale && (
        <PersonalReadReview
          key={area}
          teamId={teamId}
          triggerId={triggerId}
          area={area}
          data={data}
          unsaved={unsaved}
          editorRevision={revision}
          onRevision={setRevision}
          onClose={() => setArea(undefined)}
        />
      )}
      {panel === 'manage' && (
        <PersonalReadManagement teamId={teamId} onClose={() => setPanel(undefined)} />
      )}
      {panel === 'history' && (
        <PersonalReadHistory
          teamId={teamId}
          triggerId={triggerId}
          entries={data.history}
          onClose={() => setPanel(undefined)}
        />
      )}
      {panel === 'ordinary' && (
        <Modal
          open
          title={t('Resume ordinary runs')}
          onClose={() => setPanel(undefined)}
          footer={
            <ModalFooter>
              <Button type="button" variant="ghost" onClick={() => setPanel(undefined)}>
                {t('Cancel')}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={unsaved || stale || change.isPending}
                onClick={() =>
                  change.mutate({ action: 'ordinary', triggerId, editorRevision: revision })
                }
              >
                {t('Resume ordinary runs')}
              </Button>
            </ModalFooter>
          }
        >
          <ModalBody>
            <p className="text-sm">
              {t(
                'This removes personal read access and private results. The next scheduled run uses the Bot’s usual conversation and permissions.',
              )}
            </p>
          </ModalBody>
        </Modal>
      )}
    </fieldset>
  )
}
