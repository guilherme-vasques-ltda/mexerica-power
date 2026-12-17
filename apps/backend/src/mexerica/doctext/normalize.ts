// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { DocSegment } from './types'

const BIDI_AND_ZERO_WIDTH_RE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/gu
const KANGXI_RE = /[\u2F00-\u2FD5]/gu
const CJK_SUPP_RE = /[\u2E80-\u2EF3]/gu

// Standard Equivalent_Unified_Ideograph mappings for CJK Radicals Supplement (U+2E80-U+2EF3).
const CJK_RADICAL_SUPPLEMENT_MAP: Readonly<Record<string, string>> = {
  '\u2E81': '厂',
  '\u2E84': '乙',
  '\u2E85': '亻',
  '\u2E88': '刀',
  '\u2E8A': '卜',
  '\u2E8B': '卩',
  '\u2E8E': '兀',
  '\u2E8F': '尣',
  '\u2E90': '尤',
  '\u2E92': '巳',
  '\u2E93': '幺',
  '\u2E95': '彐',
  '\u2E96': '忄',
  '\u2E98': '扌',
  '\u2E99': '攵',
  '\u2E9B': '旡',
  '\u2E9D': '月',
  '\u2E9F': '母',
  '\u2EA0': '民',
  '\u2EA1': '氵',
  '\u2EA2': '氺',
  '\u2EA3': '灬',
  '\u2EA4': '爫',
  '\u2EA6': '丬',
  '\u2EA8': '犭',
  '\u2EA9': '王',
  '\u2EAB': '罒',
  '\u2EAC': '示',
  '\u2EAD': '礻',
  '\u2EAE': '竹',
  '\u2EAF': '糹',
  '\u2EB0': '纟',
  '\u2EB2': '网',
  '\u2EB3': '罒',
  '\u2EB6': '羊',
  '\u2EB9': '耂',
  '\u2EBC': '肉',
  '\u2EBD': '臼',
  '\u2EBE': '艹',
  '\u2EC2': '衤',
  '\u2EC4': '西',
  '\u2EC5': '见',
  '\u2EC6': '角',
  '\u2EC8': '讠',
  '\u2EC9': '贝',
  '\u2ECA': '足',
  '\u2ECB': '车',
  '\u2ECC': '辶',
  '\u2ECF': '阝',
  '\u2ED0': '钅',
  '\u2ED1': '長',
  '\u2ED3': '长',
  '\u2ED4': '门',
  '\u2ED5': '阜',
  '\u2ED6': '阝',
  '\u2ED7': '雨',
  '\u2ED8': '青',
  '\u2ED9': '韦',
  '\u2EDA': '页',
  '\u2EDB': '风',
  '\u2EDC': '飞',
  '\u2EDD': '食',
  '\u2EDF': '饣',
  '\u2EE0': '饣',
  '\u2EE2': '马',
  '\u2EE3': '骨',
  '\u2EE4': '鬼',
  '\u2EE5': '鱼',
  '\u2EE6': '鸟',
  '\u2EE7': '卤',
  '\u2EE8': '麦',
  '\u2EE9': '黄',
  '\u2EEA': '麻',
  '\u2EEB': '齊',
  '\u2EEC': '齐',
  '\u2EED': '齒',
  '\u2EEE': '齿',
  '\u2EEF': '龍',
  '\u2EF0': '龙',
  '\u2EF1': '龜',
  '\u2EF2': '龟',
  '\u2EF3': '龟',
}

function stripUnsafeControlChars(input: string): string {
  let out = ''

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    const unsafe = code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)

    if (!unsafe) out += input.charAt(i)
  }

  return out
}

export function normalizeCjkRadicals(input: string): string {
  return input
    .replace(KANGXI_RE, (ch) => ch.normalize('NFKC'))
    .replace(CJK_SUPP_RE, (ch) => CJK_RADICAL_SUPPLEMENT_MAP[ch] ?? ch)
}

function trimTrailingHorizontalWs(line: string): string {
  let end = line.length

  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--

  return line.slice(0, end)
}

export function normalizeExtractedText(input: string): string {
  const cleaned = stripUnsafeControlChars(input)
    .replace(BIDI_AND_ZERO_WIDTH_RE, '')
    .replace(/\r\n?/gu, '\n')

  const normalized = normalizeCjkRadicals(cleaned).normalize('NFC')

  return normalized
    .split('\n')
    .map(trimTrailingHorizontalWs)
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

export const MAX_TABULAR_CELL_CHARS = 32_767
export const MAX_REPEAT_HEADER_CHARS = 500

export function splitTabularRows(opts: {
  rows: readonly string[]
  makeLabel: (part: number) => string
  chunkLimit?: number
  maxTotalChars?: number
  maxHeaderRepeatChars?: number
}): { segments: DocSegment[]; truncated: boolean } {
  const {
    rows,
    makeLabel,
    chunkLimit = 4_000,
    maxTotalChars = 1_000_000,
    maxHeaderRepeatChars = MAX_REPEAT_HEADER_CHARS,
  } = opts

  if (rows.length === 0 || maxTotalChars <= 0) return { segments: [], truncated: rows.length > 0 }
  const header = rows[0] ?? ''
  const canRepeatHeader = header.length > 0 && header.length <= maxHeaderRepeatChars
  const segments: DocSegment[] = []
  let current: string[] = []
  let currentLen = 0
  let totalChars = 0
  let part = 1
  let truncated = false

  const flush = () => {
    if (current.length === 0) return
    const text = current.join('\n')

    segments.push({ index: part, label: makeLabel(part), text, charCount: text.length })
    totalChars += text.length
    part++
    current = []
    currentLen = 0
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!

    if (current.length > 0 && currentLen + row.length + 1 > chunkLimit) {
      flush()
      if (totalChars >= maxTotalChars) {
        truncated = true
        break
      }
      if (
        canRepeatHeader &&
        i > 0 &&
        totalChars + header.length + row.length + 2 <= maxTotalChars
      ) {
        current.push(header)
        currentLen += header.length + 1
      }
    }
    const nextTotal = totalChars + currentLen + (current.length > 0 ? 1 : 0) + row.length

    if (nextTotal > maxTotalChars) {
      const remaining = maxTotalChars - totalChars - currentLen - (current.length > 0 ? 1 : 0)

      if (remaining > 0) current.push(row.slice(0, remaining))
      truncated = true
      break
    }
    current.push(row)
    currentLen += row.length + (current.length > 1 ? 1 : 0)
  }
  flush()

  return { segments, truncated }
}

export function chunkTextByLength(
  rawText: string,
  chunkSize = 4_000,
  labelPrefix = 'Section',
  maxTotalChars = 1_000_000,
): { segments: DocSegment[]; truncated: boolean } {
  const text = normalizeExtractedText(rawText)

  if (!text) return { segments: [], truncated: false }
  const truncated = text.length > maxTotalChars
  const bounded = truncated ? text.slice(0, maxTotalChars) : text
  const segments: DocSegment[] = []
  let cursor = 0
  let index = 1

  while (cursor < bounded.length) {
    let end = Math.min(bounded.length, cursor + chunkSize)

    if (end < bounded.length) {
      const doubleBreak = bounded.lastIndexOf('\n\n', end)
      const singleBreak = bounded.lastIndexOf('\n', end)
      const minBound = cursor + Math.floor(chunkSize * 0.5)

      if (doubleBreak >= minBound) {
        end = doubleBreak
      } else if (singleBreak >= minBound) {
        end = singleBreak
      }
    }
    const piece = bounded.slice(cursor, end).trim()

    if (piece) {
      segments.push({
        index,
        label: `${labelPrefix} ${String(index)}`,
        text: piece,
        charCount: piece.length,
      })
      index++
    }
    cursor = end
    while (cursor < bounded.length && bounded[cursor] === '\n') cursor++
  }

  return { segments, truncated }
}

export function formatPageRanges(pages: readonly number[]): string {
  if (pages.length === 0) return ''
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  const ranges: string[] = []
  let start = sorted[0]!
  let prev = sorted[0]!

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i]!

    if (current === prev + 1) {
      prev = current
      continue
    }
    ranges.push(start === prev ? String(start) : `${String(start)}-${String(prev)}`)
    start = current
    prev = current
  }
  ranges.push(start === prev ? String(start) : `${String(start)}-${String(prev)}`)

  return ranges.join(', ')
}
