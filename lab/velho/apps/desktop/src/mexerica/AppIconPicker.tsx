import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'

import { APP_ICONS } from './appIcons'

import type { AppIconId } from './appIcons'

const IMAGES = import.meta.glob<string>('../../../../brand/assets/logo/05-icone-app/opcoes/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})

const NAMES: Record<AppIconId, string> = {
  padrao: t('Default'),
  'icone-01-laranja-close': t('Orange · close'),
  'icone-02-laranja-inteiro': t('Orange · full'),
  'icone-03-laranja-degrade-feliz': t('Orange gradient · happy'),
  'icone-04-verde-close': t('Light green · close'),
  'icone-05-verde-piscando': t('Light green · winking'),
  'icone-06-creme-inteiro': t('Cream · full'),
  'icone-07-branco-piscando': t('White · winking'),
  'icone-08-branco-close': t('White · close'),
  'icone-09-escuro-inteiro': t('Dark · full'),
  'icone-10-creme-close-feliz': t('Cream · close happy'),
  'icone-11-gomo-laranja': t('Wedge · orange'),
  'icone-12-gomo-creme': t('Wedge · cream'),
  'icone-13-lima-close': t('Lime · close'),
  'icone-14-limao-inteiro': t('Lemon · full'),
  'icone-15-toranja-close': t('Grapefruit · close'),
  'icone-16-designer': t('Designer'),
  'icone-17-pesquisa': t('Researcher'),
  'icone-18-financeiro': t('Finance'),
  'icone-19-berga': t('Berga'),
}

export function AppIconPicker() {
  const [selected, setSelected] = useState<string>()
  const choice = useRef(0)

  useEffect(() => {
    void api.appGetAppIcon().then((id) => {
      if (choice.current === 0) setSelected(id)
    })
  }, [])

  const choose = (id: AppIconId) => {
    const current = ++choice.current

    setSelected(id)
    api.appSetAppIcon(id).catch((e: unknown) => {
      toast.apiError(t('Could not change the app icon'), e)
      void api.appGetAppIcon().then((applied) => {
        if (choice.current === current) setSelected(applied)
      })
    })
  }

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('App icon')}</legend>
      <div className="grid grid-cols-10 gap-2" role="group" aria-label={t('App icon')}>
        {APP_ICONS.map((id) => (
          <button
            key={id}
            type="button"
            title={NAMES[id]}
            aria-label={NAMES[id]}
            aria-pressed={selected === id}
            onClick={() => choose(id)}
            className={clsx(
              'aspect-square rounded-xl border-2 transition-colors',
              selected === id
                ? 'border-action-primary/70 bg-state-selected'
                : 'border-transparent hover:border-line-control',
            )}
          >
            <img
              src={IMAGES[`../../../../brand/assets/logo/05-icone-app/opcoes/${id}.png`]}
              alt=""
              className="w-full h-full"
              draggable={false}
            />
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[12px] text-tertiary">
        {t(
          'The choice stays on this device and shows while the app runs. While it is closed, the system shows the default icon.',
        )}
      </p>
    </fieldset>
  )
}
