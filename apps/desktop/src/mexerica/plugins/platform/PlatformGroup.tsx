import { Mail, Puzzle } from 'lucide-react'
import { useRef, useState } from 'react'

import { openInApp } from '../../../app/workspace/openInApp'
import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { StatusDot } from '../../../components/ui/status-dot'
import { t } from '../../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { MailAccountsFact, MailActions, MailReady } from '../../mail/PluginActions'
import { PluginGroup, PluginMark, PluginTile } from '../PluginTile'
import { PluginLogo, ProviderMark } from '../ProviderMark'

import { cardsOnTab, originText, statusReason, statusText } from './model'
import './platform.css'

import type { PlatformState } from './use-platform-cards'
import type { Card, CardStatus } from './model'
import type { StatusDotTone } from '../../../components/ui/status-dot'

const TONE: Record<CardStatus, StatusDotTone> = {
  active: 'running',
  off: 'warning',
  unavailable: 'danger',
}

function Logo({ logo }: { logo: Card['logo'] }) {
  if (logo.kind === 'provider') return <ProviderMark provider={logo.provider} decorative />
  if (logo.kind === 'whatsapp') return <PluginLogo id="whatsapp" />
  const Icon = logo.kind === 'mail' ? Mail : Puzzle

  return (
    <span className="plugin-logo platform-logo" aria-hidden="true">
      <Icon size={20} />
    </span>
  )
}

function Status({ status }: { status: CardStatus }) {
  return (
    <span className="platform-status">
      <StatusDot tone={TONE[status]} label={statusText(status)} />
      {statusText(status)}
    </span>
  )
}

/** Read-only detail: no switch here, because the server has no route to change it yet. */
export function PlatformDetail({
  card,
  teamId,
  userId,
}: {
  card: Card
  teamId: string
  userId: string
}) {
  return (
    <ModalBody className="platform-detail">
      <div className="flex items-center gap-3">
        <Logo logo={card.logo} />
        <Status status={card.status} />
      </div>
      {card.description && <p>{card.description}</p>}
      {/* E-mail belongs to the person, so the lines about Bots do not fit it. */}
      {card.flow === 'mail' && card.status !== 'unavailable' ? (
        card.status === 'active' && <MailReady scope={{ teamId, userId }} />
      ) : (
        <p className="text-secondary">{statusReason(card.status)}</p>
      )}
      <dl className="platform-facts">
        <dt>{t('Origin')}</dt>
        <dd>{originText(card.origin)}</dd>
        <dt>{t('Version')}</dt>
        <dd>{card.version}</dd>
        {card.flow === 'mail' && card.status === 'active' && (
          <MailAccountsFact scope={{ teamId, userId }} />
        )}
      </dl>
    </ModalBody>
  )
}

/** Mexerica Plugins: what the server announces, one card per plugin the page has no tile for. */
export function PlatformGroup({
  teamId,
  userId,
  tab,
  platform,
  onSelectPage,
}: {
  teamId: string
  userId: string
  tab: string
  platform: PlatformState
  onSelectPage: (page: string) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const opener = useRef<HTMLElement | null>(null)

  if (platform.status === 'hidden') return null
  const title = t('Mexerica Plugins')

  if (platform.status !== 'ready') {
    if (tab === 'updates') return null

    return (
      <section className="space-y-3" aria-label={title}>
        <h2 className="plugin-group-title">{title}</h2>
        {platform.status === 'loading' ? (
          <p role="status">{t('Loading…')}</p>
        ) : (
          <p role="alert" className="text-sm text-error">
            {t('Could not load Mexerica Plugins. Check your connection and try again.')}{' '}
            <button className="underline" onClick={platform.retry}>
              {t('Try again')}
            </button>
          </p>
        )}
      </section>
    )
  }
  const shown = cardsOnTab(platform.cards, tab)
  const card = platform.cards.find((item) => item.key === open)
  const toMail = card?.flow === 'mail' && card.status !== 'unavailable'
  const connectors = () =>
    openInApp(
      pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.integrations'))
        .href,
    )

  if (platform.empty && tab !== 'updates')
    return (
      <section className="space-y-3" aria-label={title}>
        <h2 className="plugin-group-title">{title}</h2>
        <p className="plugin-empty" role="status">
          {t('No Mexerica Plugins to show yet.')}
        </p>
      </section>
    )
  if (!shown.length) return null
  const show = (key: string) => {
    opener.current = document.activeElement as HTMLElement | null
    setOpen(key)
  }

  return (
    <>
      <PluginGroup title={title}>
        {shown.map((item) => {
          const marked = tab === 'available' && item.status === 'active'

          return (
            <PluginTile
              key={item.key}
              logo={<Logo logo={item.logo} />}
              name={item.name}
              description={item.description}
              meta={<Status status={item.status} />}
              off={item.status !== 'active'}
              action={
                marked ? (
                  <PluginMark label={t('Installed')} onClick={() => show(item.key)} />
                ) : (
                  <button className="plugin-button" onClick={() => show(item.key)}>
                    {t('Details')}
                  </button>
                )
              }
              {...(marked ? { onOpen: () => show(item.key) } : {})}
            />
          )
        })}
      </PluginGroup>
      <Modal
        open={Boolean(card)}
        onClose={() => {
          setOpen(null)
          queueMicrotask(() => opener.current?.focus())
        }}
        title={card?.name ?? ''}
        width={520}
        focusFirstControl={false}
        footer={
          (toMail || card?.flow === 'connectors') && (
            <ModalFooter>
              {toMail ? (
                <MailActions
                  scope={{ teamId, userId }}
                  active={card.status === 'active'}
                  onSelectPage={onSelectPage}
                />
              ) : (
                <Button onClick={connectors}>{t('Open connectors')}</Button>
              )}
            </ModalFooter>
          )
        }
      >
        {card && <PlatformDetail card={card} teamId={teamId} userId={userId} />}
      </Modal>
    </>
  )
}
