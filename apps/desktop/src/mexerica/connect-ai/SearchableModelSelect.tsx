import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../components/ui/combobox'
import { t } from '../../i18n'

export function SearchableModelSelect({
  models,
  value,
  onChange,
  disabled,
  unavailable = false,
}: {
  models: string[]
  value: string
  onChange: (value: string) => void
  disabled: boolean
  unavailable?: boolean
}) {
  return (
    <Combobox
      items={models}
      value={models.includes(value) ? value : null}
      disabled={disabled}
      onValueChange={(model) => {
        if (model && models.includes(model)) onChange(model)
      }}
      autoHighlight
    >
      <ComboboxInput
        aria-label={t('Search models')}
        placeholder={unavailable ? t('Model unavailable') : t('Search models')}
      />
      <ComboboxContent>
        <ComboboxEmpty>{t('No matching models')}</ComboboxEmpty>
        <ComboboxList aria-label={t('Select model')}>
          {(model: string) => (
            <ComboboxItem key={model} value={model}>
              {model}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
