// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { BergaWelcome } from './Welcome'

export function FirstTaskExample({
  composer,
  prepare,
}: {
  composer: HTMLElement
  prepare: ((text: string) => void) | null
}) {
  const [screen, setScreen] = useState<'offer' | 'example' | 'skipped'>('offer')
  const titleId = useId()
  const exampleTitle = useRef<HTMLHeadingElement>(null)
  const offerButton = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)

  useLayoutEffect(() => {
    if (screen === 'example') exampleTitle.current?.focus()
    if (screen === 'offer' && returning.current) {
      returning.current = false
      offerButton.current?.focus()
    }
  }, [screen])

  function close() {
    setScreen('skipped')
    composer
      .querySelector<HTMLElement>('[contenteditable="true"][data-placeholder]')
      ?.focus({ preventScroll: true })
  }

  function useOwnOrder() {
    close()
    prepare?.(t('Organize the order below, point out what’s missing, and suggest a reply.'))
  }

  if (screen === 'skipped') return <BergaWelcome />

  return (
    <BergaWelcome>
      <section
        aria-label={screen === 'offer' ? t('Organize customer orders') : undefined}
        aria-labelledby={screen === 'example' ? titleId : undefined}
        data-berga-first-task=""
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          close()
        }}
        className="mt-2 w-full"
      >
        {screen === 'offer' ? (
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              ref={offerButton}
              size="sm"
              variant="secondary"
              onClick={() => setScreen('example')}
              className="h-auto min-h-8 whitespace-normal py-1"
            >
              {t('Organize customer orders')}
            </Button>
            <Button size="sm" variant="ghost" onClick={close}>
              {t('Skip')}
            </Button>
          </div>
        ) : (
          <div className="rounded-xl bg-surface-panel p-4 text-start">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs leading-5 text-secondary">{t('Example · nothing was sent')}</p>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('Close example')}
                className="shrink-0"
                onClick={close}
              >
                <X className="size-4" aria-hidden />
              </Button>
            </div>
            <h3
              ref={exampleTitle}
              id={titleId}
              tabIndex={-1}
              className="mt-1 rounded-sm text-[15px] font-semibold text-primary outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              {t('Fictional order for 20 kits')}
            </h3>
            <p className="text-[13px] leading-5 text-secondary">
              {t('This is a ready-made sample.')}
            </p>
            <dl className="mt-3 space-y-2 text-[13px] leading-5">
              <div>
                <dt className="font-medium text-primary">{t('Quantity')}</dt>
                <dd className="text-secondary">{t('20 kits')}</dd>
              </div>
              <div>
                <dt className="font-medium text-primary">{t('Deadline')}</dt>
                <dd className="text-secondary">{t('Needs a date')}</dd>
              </div>
              <div>
                <dt className="font-medium text-primary">{t('Draft reply')}</dt>
                <dd className="text-secondary">{t('Hi, Ana! What date do you need them for?')}</dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={useOwnOrder}
                className="h-auto min-h-8 whitespace-normal py-1"
              >
                {t('Use my own order')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  returning.current = true
                  setScreen('offer')
                }}
              >
                {t('Back')}
              </Button>
            </div>
          </div>
        )}
      </section>
    </BergaWelcome>
  )
}
