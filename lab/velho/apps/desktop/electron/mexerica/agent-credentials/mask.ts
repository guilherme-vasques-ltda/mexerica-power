const BASE64_TRIM = [0, 2, 3]

/** The base64 text a value leaves inside any larger text, at each of the three alignments. */
function base64Forms(value: Buffer): string[] {
  return [0, 1, 2].flatMap((shift) => {
    const bytes = Buffer.concat([Buffer.alloc(shift), value])
    const rest = bytes.length % 3
    const trailing = [0, 2, 1][rest] ?? 0

    return (['base64', 'base64url'] as const).map((encoding) => {
      const text = bytes.toString(encoding).split('=')[0] ?? ''

      return text.slice(BASE64_TRIM[shift], text.length - trailing)
    })
  })
}

/** Every known way the value may show in a response: raw, quoted, escaped or encoded. */
export function maskForms(value: string): string[] {
  const bytes = Buffer.from(value)
  const forms = [
    value,
    JSON.stringify(value).slice(1, -1),
    encodeURIComponent(value),
    bytes.toString('hex'),
    ...base64Forms(bytes),
  ]

  return [...new Set(forms)].filter((form) => form.length >= 4).sort((a, b) => b.length - a.length)
}

/** Whether any known form of the value appears in the text. */
export const leaks = (text: string, forms: string[]): boolean =>
  forms.some((form) => text.includes(form))
