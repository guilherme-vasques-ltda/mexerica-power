import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { CatalogConnector } from '../../views/cloud/CatalogConnector'
import { SourceTag } from '../composio/SourceTag'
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
          : t('Not available on this server yet'),
        haystack: '',
      }}
      installed={[]}
      connectedSummary={summary}
      logo={<OfficialMcpLogo id={provider.id} />}
      tag={<SourceTag source="native" />}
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

/** A card's detail: its state, signing in again, disconnecting, or why it cannot connect here. */
function OfficialMcpDetail({
  state,
  provider,
}: {
  state: OfficialMcpCardsState
  provider: OfficialMcpProvider
}) {
  const summary = officialMcpSummary(provider)

  return (
    <Modal open title={provider.name} onClose={state.closeDetail}>
      <div className="space-y-3 px-4 py-3">
        <div className="flex items-start gap-2.5">
          <OfficialMcpLogo id={provider.id} size={24} />
          <p className="text-[13px] text-secondary">{officialMcpDescription(provider.id)}</p>
        </div>
        {!provider.available && (
          <p className="text-[12px] text-tertiary">{t('Not available on this server yet')}</p>
        )}
        {summary && <p className="text-[12.5px] text-main">{summary.text}</p>}
        {provider.connection && (
          <p className="text-[12px] text-tertiary">
            {t('It works in your own conversations. Bots cannot use it yet.')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {provider.available && provider.connection?.status !== 'active' && (
            <Button
              type="button"
              size="sm"
              disabled={state.busy}
              onClick={() => {
                state.closeDetail()
                state.signIn(provider)
              }}
            >
              {provider.connection ? t('Sign in again') : t('Connect')}
            </Button>
          )}
          {provider.connection && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={state.busy}
              onClick={() => state.disconnect(provider)}
            >
              {t('Disconnect')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function OfficialMcpDialogs({ state }: { state: OfficialMcpCardsState }) {
  return (
    <>
      {state.detail && <OfficialMcpDetail state={state} provider={state.detail} />}
      {state.consent && (
        <BroadConsentDialog
          key={state.consent.id}
          provider={state.consent}
          onAccept={() => state.consent && state.accept(state.consent.id)}
          onClose={state.closeConsent}
        />
      )}
    </>
  )
}
