// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Check, Laptop, Plug, Server, Shield, Users } from 'lucide-react'

import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { mexeriquinhaArt } from '../mexeriquinhas'

import type { TourTargetId } from './UiSpotlight'

/** Live, theme-aware mini-previews for each of the 4 onboarding guide stops (no static PNGs). */
export function VisualGuidePreview({ stop }: { stop: TourTargetId }) {
  if (stop === 'inbox') return <InboxPreview />
  if (stop === 'bots') return <BotsPreview />
  if (stop === 'connectors') return <ConnectorsPreview />

  return <DevicesAndTeamPreview />
}

function InboxPreview() {
  return (
    <div className="rounded-xl border border-line-control bg-surface-muted p-3">
      <div className="flex items-start gap-2.5">
        <MexeriquinhaImage
          art={mexeriquinhaArt('gentileza', 'gentileza')}
          state="livre"
          size={32}
          className="size-8 shrink-0 object-contain"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[12.5px] font-semibold text-primary">
            {t('Gentileza wants to send a reply')}
          </p>
          <p className="text-[12px] text-secondary">
            {t('“Hi! Your order is ready for pickup today until 6 PM.”')}
          </p>
          <div className="flex items-center gap-1.5 pt-1">
            <span className="inline-flex items-center gap-1 rounded-md bg-action-primary px-2 py-0.5 text-[12px] font-medium text-inverse">
              <Check className="size-3" strokeWidth={2.2} aria-hidden />
              {t('Approve')}
            </span>
            <span className="rounded-md border border-line-control bg-surface-raised px-2 py-0.5 text-[12px] text-secondary">
              {t('Edit')}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function BotsPreview() {
  const rows = [
    {
      art: mexeriquinhaArt('berga', 'berga'),
      name: 'Berga',
      desc: t('CEO of your team'),
      pinned: true,
    },
    {
      art: mexeriquinhaArt('gentileza', 'gentileza'),
      name: 'Gentileza',
      desc: t('Customer care and replies'),
      pinned: false,
    },
    {
      art: mexeriquinhaArt('agendrica', 'agendrica'),
      name: 'Agendrica',
      desc: t('Schedule and reminders'),
      pinned: false,
    },
  ]

  return (
    <div className="divide-y divide-line-control rounded-xl border border-line-control bg-surface-muted">
      {rows.map((row) => (
        <div key={row.name} className="flex items-center gap-2.5 px-3 py-2">
          <MexeriquinhaImage
            art={row.art}
            state="livre"
            size={28}
            className="size-7 shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-primary">{row.name}</p>
            <p className="truncate text-[12px] text-secondary">{row.desc}</p>
          </div>
          {row.pinned && (
            <span className="rounded-full border border-line-control bg-surface-raised px-2 py-0.5 text-[12px] font-medium text-secondary">
              {t('Always on top')}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function ConnectorsPreview() {
  const tools = ['WhatsApp', 'Gmail', 'Google Calendar']

  return (
    <div className="space-y-2 rounded-xl border border-line-control bg-surface-muted p-3">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-status-success">
        <Shield className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
        <span>{t('Each Bot only reaches what you allow')}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tools.map((name) => (
          <span
            key={name}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line-control bg-surface-raised px-2.5 py-1 text-[12px] font-medium text-primary"
          >
            <Plug className="size-3 text-tertiary" strokeWidth={1.8} aria-hidden />
            {name}
          </span>
        ))}
      </div>
    </div>
  )
}

function DevicesAndTeamPreview() {
  const items = [
    {
      icon: Laptop,
      title: t('Another computer or your phone'),
      desc: t(
        'Download Mexerica and sign in with the same account — everything syncs automatically.',
      ),
    },
    {
      icon: Server,
      title: t('24/7 VPS'),
      desc: t('Keep Bots running even when your computer is off. Ask Berga to guide your setup.'),
    },
    {
      icon: Users,
      title: t('Invite your team'),
      desc: t('Go to Settings → Members → Invite to bring teammates into your workspace.'),
    },
  ]

  return (
    <div className="divide-y divide-line-control rounded-xl border border-line-control bg-surface-muted">
      {items.map((item) => {
        const Icon = item.icon

        return (
          <div key={item.title} className="flex items-start gap-2.5 px-3 py-2">
            <Icon className="mt-0.5 size-4 shrink-0 text-secondary" strokeWidth={1.8} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold text-primary">{item.title}</p>
              <p className="text-[12px] leading-snug text-secondary">{item.desc}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
