import { X as XIcon } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { inputClasses } from './styles'

import type { HeaderRow } from '../connector-info/mcpServerEditorDraft'

/** The HTTP headers sent with a request. A saved value never comes back, so its field stays blank. */
export function HeaderFields({
  hint,
  headers,
  onChange,
}: {
  hint: string
  headers: HeaderRow[]
  onChange: (headers: HeaderRow[]) => void
}) {
  const setHeader = (index: number, patch: Partial<HeaderRow>) =>
    onChange(headers.map((h, i) => (i === index ? { ...h, ...patch } : h)))

  return (
    <fieldset>
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('Headers')}</legend>
      <p className="mb-2 text-[12px] text-tertiary">{hint}</p>
      <div className="space-y-2">
        {headers.map((header, index) => (
          <div key={index} className="flex items-center gap-2">
            <div className="w-2/5 shrink-0">
              <input
                value={header.name}
                onChange={(e) => setHeader(index, { name: e.target.value, saved: false })}
                placeholder="Authorization"
                aria-label={t('Header name')}
                className={inputClasses}
              />
            </div>
            <div className="min-w-0 flex-1">
              <input
                type="password"
                value={header.value}
                onChange={(e) => setHeader(index, { value: e.target.value })}
                placeholder={header.saved ? t('Saved. Leave blank to keep it.') : 'Bearer …'}
                aria-label={t('Header value')}
                className={inputClasses}
              />
            </div>
            <IconButton
              label={t('Remove header')}
              icon={<XIcon />}
              onClick={() => onChange(headers.filter((_, i) => i !== index))}
            />
          </div>
        ))}
      </div>
      {headers.length < 10 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() => onChange([...headers, { name: '', value: '', saved: false }])}
        >
          + {t('Add header')}
        </Button>
      )}
    </fieldset>
  )
}
