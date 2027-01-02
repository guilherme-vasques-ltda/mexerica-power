// The connect page's service cards (MEP-1270): each service's mark, who it suits, and, once one is
// picked, the three steps in its panel with a link to the full guide for getting the keys.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import clsx from 'clsx'
import { Database, ExternalLink } from 'lucide-react'

import { t } from '../../i18n'

import { guideUrl, serviceHelp } from './connect-help'
import { SERVICE_LOGOS } from './logos'

import type { ServiceId, StorageService } from './connect'

export /** The service's mark on a white tile, so it reads the same in light and dark. */
function ServiceLogo({ id }: { id: string }) {
  const src = Object.hasOwn(SERVICE_LOGOS, id) ? SERVICE_LOGOS[id as ServiceId] : undefined

  return src ? (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line-control bg-white"
    >
      <img data-public-media="" src={src} alt="" className="size-5 object-contain" />
    </span>
  ) : (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-secondary"
    >
      <Database className="size-5" strokeWidth={1.8} />
    </span>
  )
}

export /** What to do in the service's panel, in three steps, and the full guide for getting the keys. */
function ServiceSteps({ service, steps }: { service: StorageService; steps: readonly string[] }) {
  return (
    <section className="space-y-2.5" data-testid="storage-steps">
      <p className="text-[13px] font-medium text-main">
        {t('How to connect {service}', { service: service.label })}
      </p>
      <ol className="space-y-2">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-2.5 text-[13px] text-secondary">
            <span
              aria-hidden="true"
              className="flex size-5 shrink-0 items-center justify-center rounded-full bg-state-selected text-[11px] font-semibold text-primary"
            >
              {index + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      <a
        href={guideUrl(service.id)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 rounded text-[12.5px] font-medium text-action-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        {t('How to get the keys')}
        <ExternalLink aria-hidden className="size-3" strokeWidth={1.8} />
      </a>
    </section>
  )
}

/** One card per service: mark, name, the "being tested" badge and who it suits. */
export function ServicePicker({
  services,
  selected,
  onPick,
}: {
  services: StorageService[]
  selected: ServiceId
  onPick: (id: ServiceId) => void
}) {
  return (
    <RadioGroup
      value={selected}
      onValueChange={(next: string) => {
        const picked = services.find((item) => item.id === next)

        if (picked) onPick(picked.id)
      }}
      aria-labelledby="storage-service-label"
      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
    >
      {services.map((option) => (
        <Radio.Root
          key={option.id}
          value={option.id}
          className={clsx(
            'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-left outline-none transition-colors',
            'focus-visible:ring-2 focus-visible:ring-line-focus',
            option.id === selected
              ? 'border-action-primary bg-state-selected'
              : 'border-line-control hover:bg-state-hover',
          )}
        >
          <ServiceLogo id={option.id} />
          <span className="min-w-0 space-y-0.5">
            <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-primary">
              {option.label}
              {option.testing && (
                <span className="rounded-full border border-line-control px-1.5 text-[11px] font-normal text-tertiary">
                  {t('Being tested')}
                </span>
              )}
            </span>
            <span className="block text-[12px] leading-snug text-secondary">
              {serviceHelp(option.id).blurb}
            </span>
          </span>
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

/** Where the value is in the service's panel: closed until the person asks. */
export function WhereToFind({ children }: { children: string }) {
  return (
    <details className="group text-[12px] text-tertiary">
      <summary className="w-fit cursor-pointer list-none rounded text-secondary underline underline-offset-2 outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden">
        {t('Where do I find this?')}
      </summary>
      <p className="mt-1.5 leading-relaxed">{children}</p>
    </details>
  )
}
