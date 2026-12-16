// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Store compactly as strings split by space/sentinel so Prettier never inflates into 300+ lines.
const WIN_ANSI_80_9F = [
  '€',
  '',
  '‚',
  'ƒ',
  '„',
  '…',
  '†',
  '‡',
  'ˆ',
  '‰',
  'Š',
  '‹',
  'Œ',
  '',
  'Ž',
  '',
  '',
  '‘',
  '’',
  '“',
  '”',
  '•',
  '–',
  '—',
  '˜',
  '™',
  'š',
  '›',
  'œ',
  '',
  'ž',
  'Ÿ',
]

const MAC_ROMAN_80_FF = (
  'Ä Å Ç É Ñ Ö Ü á à â ä ã å ç é è ê ë í ì î ï ñ ó ò ô ö õ ú ù û ü ' +
  '† ° ¢ £ § • ¶ ß ® © ™ ´ ¨ ≠ Æ Ø ∞ ± ≤ ≥ ¥ µ ∂ ∑ ∏ π ∫ ª º Ω æ ø ' +
  '¿ ¡ ¬ √ ƒ ≈ ∆ « » … \u00A0 À Ã Õ Œ œ – — “ ” ‘ ’ ÷ ◊ ÿ Ÿ ⁄ € ‹ › ﬁ ﬂ ' +
  '‡ · ‚ „ ‰ Â Ê Á Ë È Í Î Ï Ì Ó Ô _ Ò Ú Û Ù ı ˆ ˜ ¯ ˘ ˙ ˚ ¸ ˝ ˛ ˇ'
).split(' ')

MAC_ROMAN_80_FF[0x50] = '' // 0xD0 Apple logo / unassigned

const PDF_DOC_80_9F = [
  '•',
  '†',
  '‡',
  '…',
  '—',
  '–',
  'ƒ',
  '⁄',
  '‹',
  '›',
  '−',
  '‰',
  '„',
  '“',
  '”',
  '‘',
  '’',
  '‚',
  '™',
  'ﬁ',
  'ﬂ',
  'Ł',
  'Œ',
  'Š',
  'Ÿ',
  'Ž',
  'ı',
  'ł',
  'œ',
  'š',
  'ž',
  '',
  '€',
]

export function buildPdfBaseTable(encodingName?: string): string[] {
  const table: string[] = Array.from({ length: 256 }, (_, i) =>
    i >= 0x20 && i <= 0x7e ? String.fromCharCode(i) : '',
  )

  for (let i = 0xa0; i <= 0xff; i++) {
    table[i] =
      encodingName === 'MacRomanEncoding' ? MAC_ROMAN_80_FF[i - 0x80]! : String.fromCharCode(i)
  }
  for (let i = 0x80; i <= 0x9f; i++) {
    if (encodingName === 'MacRomanEncoding') {
      table[i] = MAC_ROMAN_80_FF[i - 0x80]!
    } else if (encodingName === 'PDFDocEncoding') {
      table[i] = PDF_DOC_80_9F[i - 0x80] ?? ''
    } else {
      table[i] = WIN_ANSI_80_9F[i - 0x80] ?? ''
    }
  }
  if (encodingName === 'PDFDocEncoding') table[0xa0] = '€'

  return table
}
