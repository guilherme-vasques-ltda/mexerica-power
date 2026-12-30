import { AppError } from '@/lib/errors'

const header = 'produto,quantidade'
const rows = 'Caderno,3\nCaneta,7'
const normal = `${header}\n${rows}\n`
const duplicate = `${header}\n${normal}`

/** Only the small, plain two-column format that reaches the first step without clipping. */
export function salesInput(value?: string): string | null {
  if (!value || value.length > 400) return null
  const newline = value.includes('\r\n') ? '\r\n' : '\n'
  const lines = value.split(newline)
  const end = value.endsWith(newline) ? newline : ''

  if (end) lines.pop()

  if (lines.shift() !== header) return null
  const repeated = lines[0] === header

  if (repeated) lines.shift()
  if (!lines.length || !lines.every((row) => /^[\p{L}\d][\p{L}\p{M}\d ._-]*,\d+$/u.test(row)))
    return null

  return repeated ? [header, ...lines].join(newline) + end : value
}

export function rehearseSales() {
  const clean = salesInput(normal)
  const fixed = salesInput(duplicate)

  if (clean !== normal || fixed !== normal || salesInput(fixed) !== fixed)
    throw new AppError(409, 'conflict', 'The correction could not be verified')

  return {
    normal: { before: normal, after: clean },
    duplicate: { before: duplicate, after: fixed },
  }
}

export function correctedInput(value?: string) {
  const output = salesInput(value)

  if (output === null)
    throw new AppError(
      400,
      'invalid_sales_input',
      'This workflow requires a compatible sales table',
    )

  return output
}
