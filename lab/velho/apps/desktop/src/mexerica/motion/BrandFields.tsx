import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { Brand } from './book'

export function BrandFields({ brand, change }: { brand: Brand; change: (value: Brand) => void }) {
  return (
    <div className="space-y-3">
      <label className="block text-sm">
        {t('Brand')}
        <input
          className={fieldClass}
          dir="auto"
          value={brand.nome}
          maxLength={42}
          onChange={(e) => change({ ...brand, nome: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap gap-4">
        {(
          [
            ['papel', t('Background')],
            ['tinta', t('Text')],
            ['destaque', t('Accent')],
          ] as const
        ).map(([key, title]) => (
          <label className="flex flex-col gap-1 text-xs" key={key}>
            {title}
            <input
              type="color"
              value={brand[key]}
              onChange={(e) => change({ ...brand, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="flex gap-1">
        {(['serifa', 'sem-serifa'] as const).map((style) => (
          <Button
            key={style}
            variant={style === brand.fonte ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={brand.fonte === style}
            onClick={() => change({ ...brand, fonte: style })}
          >
            {style === 'serifa' ? 'Fraunces' : 'Nunito'}
          </Button>
        ))}
      </div>
    </div>
  )
}
