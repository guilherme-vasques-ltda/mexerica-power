import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { officialMcpDescription, officialMcpSummary } from './copy'
import { OfficialMcpLogo } from './logos/OfficialMcpLogo'

import type { OfficialMcpProvider } from '../../../shared/mexerica/official-mcp'
import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { OfficialMcpCardsState } from './use-official-mcp-cards'

/** One official connector as a card of the grid, marked as built into Mexerica. */
export function OfficialMcpCard({
  provider,
  onActivate,
}: {
  provider: OfficialMcpProvider
  onActivate: () => void
}) {
  const summary = officialMcpSummary(provider)

  return (
    <CatalogConnector
      item={{
        key: provider.id as AddIntegrationKey,
        name: provider.name,
        description: provider.available
          ? officialMcpDescription(provider.id)
          : `${t('Not turned on yet')} · ${officialMcpDescription(provider.id)}`,
        haystack: '',
      }}
      installed={[]}
      wrap
      connectedSummary={summary}
      logo={<OfficialMcpLogo id={provider.id} />}
      actionLabel={
        !provider.available
          ? t('Details')
          : provider.connection?.status === 'reconnect'
            ? t('Sign in again')
            : provider.connection
              ? t('Manage')
              : t('Connect')
      }
      onActivate={onActivate}
      onAdd={onActivate}
      onOpen={onActivate}
    />
  )
}

/** Before a broad-only provider's sign-in: what it grants, and the person's explicit acceptance. */
export function BroadConsentDialog({
  provider,
  onAccept,
  onClose,
}: {
  provider: OfficialMcpProvider
  onAccept: () => void
  onClose: () => void
}) {
  const [accepted, setAccepted] = useState(false)

  return (
    <Modal
      open
      title={t('Broad permission')}
      onClose={onClose}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="button" size="sm" disabled={!accepted} onClick={onAccept}>
            {t('Continue in the browser')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3">
        <div className="flex items-center gap-2.5">
          <OfficialMcpLogo id={provider.id} size={24} />
          <span className="font-medium">{provider.name}</span>
        </div>
        <p>
          {t(
            '{name} only offers one broad permission, which would also allow changes in your account.',
            { name: provider.name },
          )}
        </p>
        <p className="text-secondary">
          {t(
            'Mexerica limits it to reading on its own: your Bots only get the tools that read data, and only the Bots you allow.',
          )}
        </p>
        <label className="flex items-start gap-2">
          <Checkbox
            checked={accepted}
            onCheckedChange={(checked) => setAccepted(checked)}
            className="mt-0.5"
          />
          <span>{t('I understand and accept the broad permission')}</span>
        </label>
      </ModalBody>
    </Modal>
  )
}

/** The acceptance a broad-only provider asks for before its sign-in. */
export function OfficialMcpDialogs({ state }: { state: OfficialMcpCardsState }) {
  const provider = state.consent

  if (!provider) return null

  return (
    <BroadConsentDialog
      key={provider.id}
      provider={provider}
      onAccept={state.accept}
      onClose={state.closeConsent}
    />
  )
}
