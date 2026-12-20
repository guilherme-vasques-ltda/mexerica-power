import { useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../components/ui/combobox'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { countryOptions, validProjectId } from './googleAccessRules'

import type { GoogleAccessView } from '../../../shared/mexerica/google-access'

type Country = { value: string; label: string }

/** The three statements, the country, the project and, while unconfirmed, billing (MEP-1466). */
export function GoogleAccessForm({
  state,
  disabled,
  onCancel,
  onDeclare,
}: {
  state: GoogleAccessView
  disabled: boolean
  onCancel: () => void
  onDeclare: (answers: { projectId: string; countryCode: string; billingActive?: boolean }) => void
}) {
  const [professional, setProfessional] = useState(false)
  const [adult, setAdult] = useState(false)
  const [region, setRegion] = useState(false)
  const [country, setCountry] = useState('')
  const [query, setQuery] = useState('')
  const [project, setProject] = useState('')
  const [billing, setBilling] = useState(state.billing === 'declared-active')
  const countries = useMemo(() => countryOptions(), [])
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()

    return q
      ? countries.filter((option) => `${option.label} ${option.value}`.toLowerCase().includes(q))
      : countries
  }, [countries, query])
  const projectId = project.trim()
  const badProject = projectId !== '' && !validProjectId(projectId)
  const askBilling = state.billing === 'unknown' || state.billing === 'declared-active'
  const ready = professional && adult && region && country !== '' && validProjectId(projectId)
  const check = (checked: boolean, change: (value: boolean) => void, label: string) => (
    <label className="flex items-start gap-2 text-xs text-main">
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={change} />
      <span>{label}</span>
    </label>
  )

  return (
    <div className="max-w-xl space-y-3">
      <p className="text-xs text-secondary">
        {t(
          'New operations that send private content to Google need professional use, age 18 or older, an eligible region and a project with billing. Your language, location or account type are never used to decide this.',
        )}
      </p>
      {check(professional, setProfessional, t('I use this connection for professional purposes.'))}
      {check(adult, setAdult, t('I am 18 or older.'))}
      {check(region, setRegion, t('I am in a region where Google offers this paid service.'))}
      <div className="space-y-1.5">
        <span className="block text-[13px] font-medium text-main">{t('Country or region')}</span>
        <Combobox
          items={matches}
          filter={null}
          disabled={disabled}
          value={countries.find((option) => option.value === country) ?? null}
          onInputValueChange={setQuery}
          onValueChange={(option: Country | null) => setCountry(option?.value ?? '')}
          itemToStringLabel={(option: Country) => option.label}
          autoHighlight
        >
          <ComboboxInput aria-label={t('Country or region')} placeholder={t('Search…')} />
          <ComboboxContent className="max-h-[300px] w-[var(--anchor-width)]">
            <ComboboxEmpty>{t('No results')}</ComboboxEmpty>
            <ComboboxList className="max-h-[260px] overflow-auto">
              {(option: Country) => (
                <ComboboxItem key={option.value} value={option}>
                  {option.label}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>
      <label className="block space-y-1.5">
        <span className="block text-[13px] font-medium text-main">
          {t('Google Cloud project ID')}
        </span>
        <input
          className={inputClasses}
          disabled={disabled}
          maxLength={30}
          spellCheck={false}
          value={project}
          onChange={(event) => setProject(event.target.value)}
        />
        <span className="block text-xs text-tertiary">
          {t('The project this key belongs to, as shown in Google AI Studio.')}
        </span>
      </label>
      {askBilling && check(billing, setBilling, t('Billing is active on this project.'))}
      <p className="text-xs text-tertiary">
        {t(
          'Only your answers are saved, with the date and the version of this text. No birth date is kept. You can revoke it at any time.',
        )}
      </p>
      {badProject && (
        <p role="alert" className="text-xs text-error">
          {t('Use the project ID: 6 to 30 lowercase letters, numbers or hyphens.')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" type="button" disabled={disabled} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          type="button"
          disabled={disabled || !ready}
          onClick={() =>
            onDeclare({
              projectId,
              countryCode: country,
              ...(askBilling && { billingActive: billing }),
            })
          }
        >
          {t('Declare')}
        </Button>
      </div>
    </div>
  )
}
