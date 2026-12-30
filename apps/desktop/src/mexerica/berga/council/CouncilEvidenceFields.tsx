import { councilFieldClass } from './form-fields'

export function EvidenceNumber({
  label,
  value,
  onChange,
  integer,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  integer?: boolean
}) {
  return (
    <label className="grid gap-1">
      <span className="font-medium">{label}</span>
      <input
        className={councilFieldClass}
        type="number"
        inputMode={integer ? 'numeric' : 'decimal'}
        step={integer ? '1' : 'any'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export function EvidenceText({
  label,
  value,
  onChange,
  maxLength,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  maxLength: number
}) {
  return (
    <label className="grid gap-1">
      <span className="font-medium">{label}</span>
      <input
        className={councilFieldClass}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}
