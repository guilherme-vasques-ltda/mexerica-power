import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { catalogProject } from './contract'
import { useBindCatalogProject } from './use-catalog'

import type { CatalogConnection } from './contract'

export function CatalogProjectDialog({
  teamId,
  connection,
  close,
}: {
  teamId: string
  connection: CatalogConnection
  close: () => void
}) {
  const [organization, setOrganization] = useState('')
  const [region, setRegion] = useState('us')
  const [projectId, setProjectId] = useState('')
  const inputId = useId()
  const bind = useBindCatalogProject(teamId)
  const picked = catalogProject({
    toolkit: connection.toolkit,
    organization: organization.trim(),
    region,
    projectId: projectId.trim(),
  })

  return (
    <Modal
      open
      title={t('Confirm project for {name}', { name: connection.displayName })}
      onClose={close}
    >
      <form
        className="space-y-3 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (picked) bind.mutate({ id: connection.id, project: picked }, { onSuccess: close })
        }}
      >
        <p className="text-xs text-secondary">
          {t(
            'This connection can only read this project. To change projects, add another connection.',
          )}
        </p>
        {connection.toolkit === 'sentry' ? (
          <div className="space-y-1">
            <label className="text-xs text-main" htmlFor={`${inputId}-organization`}>
              {t('Organization slug')}
            </label>
            <InputGroup>
              <InputGroupInput
                id={`${inputId}-organization`}
                className={`${fieldClass} h-9`}
                value={organization}
                maxLength={80}
                onChange={(event) => setOrganization(event.target.value)}
              />
            </InputGroup>
          </div>
        ) : (
          <div className="space-y-1">
            <label className="text-xs text-main" htmlFor={`${inputId}-region`}>
              {t('Project region')}
            </label>
            <AppSelect
              id={`${inputId}-region`}
              ariaLabel={t('Project region')}
              value={region}
              onValueChange={setRegion}
              options={[
                { value: 'us', label: t('United States') },
                { value: 'eu', label: t('Europe') },
              ]}
            />
          </div>
        )}
        <div className="space-y-1">
          <label className="text-xs text-main" htmlFor={inputId}>
            {t('Project ID')}
          </label>
          <InputGroup>
            <InputGroupInput
              id={inputId}
              className={`${fieldClass} h-9`}
              inputMode="numeric"
              value={projectId}
              maxLength={20}
              onChange={(event) => setProjectId(event.target.value)}
            />
          </InputGroup>
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={!picked || bind.isPending}>
            {t('Confirm project')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
