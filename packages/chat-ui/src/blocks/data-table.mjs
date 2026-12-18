import { z } from 'zod'

import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TABLE_CELL_STRING_LENGTH,
  MAX_TABLE_COLUMN_KEY_LENGTH,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  TABLE_MARKDOWN_PREVIEW_ROWS,
} from '../limits.mjs'
import { isSafeUrl, safeUrlSchema } from '../url.mjs'

export const DATA_TABLE_COLUMN_TYPES = ['text', 'number', 'currency', 'percent', 'date', 'link']
export const DATA_TABLE_ALIGNMENTS = ['left', 'center', 'right']

const NUMERIC_COLUMN_TYPES = new Set(['number', 'currency', 'percent'])
const CURRENCY_CODE_RE = /^[A-Z]{3}$/
const FORBIDDEN_COLUMN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export const dataTableLinkCellSchema = z
  .object({
    label: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    url: safeUrlSchema,
  })
  .strict()

export const dataTableCellSchema = z.union([
  z.string().max(MAX_TABLE_CELL_STRING_LENGTH),
  z.number().finite(),
  z.boolean(),
  z.null(),
  dataTableLinkCellSchema,
])

export const dataTableColumnSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(MAX_TABLE_COLUMN_KEY_LENGTH)
      .refine((key) => !FORBIDDEN_COLUMN_KEYS.has(key), {
        message: 'Column key cannot be a reserved object property',
      }),
    label: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    type: z.enum(DATA_TABLE_COLUMN_TYPES),
    align: z.enum(DATA_TABLE_ALIGNMENTS).optional(),
  })
  .strict()

export const dataTableRowSchema = z.record(z.string(), dataTableCellSchema)

export const dataTablePropsSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    columns: z.array(dataTableColumnSchema).min(1).max(MAX_TABLE_COLUMNS),
    rows: z.array(dataTableRowSchema).max(MAX_TABLE_ROWS),
    currency: z.string().regex(CURRENCY_CODE_RE, 'Currency must be an ISO 4217 code').optional(),
    caption: z.string().trim().min(1).max(MAX_DESCRIPTION_LENGTH).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const columnMap = new Map()
    for (let i = 0; i < value.columns.length; i += 1) {
      const col = value.columns[i]
      if (columnMap.has(col.key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['columns', i, 'key'],
          message: `Duplicate column key: ${col.key}`,
        })
      } else {
        columnMap.set(col.key, col)
      }
    }

    for (let rowIndex = 0; rowIndex < value.rows.length; rowIndex += 1) {
      const row = value.rows[rowIndex]
      for (const key of Object.keys(row)) {
        const col = columnMap.get(key)
        if (!col) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rows', rowIndex, key],
            message: `Unknown column key in row: ${key}`,
          })
          continue
        }

        const cell = row[key]
        if (cell === null || cell === undefined) continue

        if (col.type === 'link') {
          if (typeof cell === 'string') {
            if (!isSafeUrl(cell)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['rows', rowIndex, key],
                message: 'Link cell must use https: or mailto: without credentials',
              })
            }
          } else if (typeof cell !== 'object') {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['rows', rowIndex, key],
              message: 'Link cell must be a safe URL string or { label, url } object',
            })
          }
        } else if (typeof cell === 'object') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['rows', rowIndex, key],
            message: `Column "${key}" of type "${col.type}" does not accept link objects`,
          })
        }
      }
    }
  })

export const DATA_TABLE_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  maxCaptionLength: MAX_DESCRIPTION_LENGTH,
  minColumns: 1,
  maxColumns: MAX_TABLE_COLUMNS,
  maxRows: MAX_TABLE_ROWS,
  markdownPreviewRows: TABLE_MARKDOWN_PREVIEW_ROWS,
  maxUrlLength: MAX_URL_LENGTH,
})

function escapeTableCell(raw) {
  return raw.replaceAll('\r\n', ' ').replaceAll('\n', ' ').replaceAll('|', '\\|')
}

function escapeLinkLabel(label) {
  return escapeTableCell(label).replaceAll('[', '\\[').replaceAll(']', '\\]')
}

function formatCellValue(cell, colType) {
  if (cell === null || cell === undefined) return ''
  if (typeof cell === 'object') {
    return `[${escapeLinkLabel(cell.label)}](${cell.url})`
  }
  if (colType === 'link' && typeof cell === 'string') {
    return `[${escapeLinkLabel(cell)}](${cell})`
  }
  return escapeTableCell(String(cell))
}

function columnSeparator(col) {
  const align = col.align ?? (NUMERIC_COLUMN_TYPES.has(col.type) ? 'right' : 'left')
  if (align === 'right') return '---:'
  if (align === 'center') return ':---:'
  return '---'
}

export function dataTableToMarkdown(block) {
  const { title, columns, rows, caption } = block.props
  const parts = []

  if (title) {
    parts.push(`**${title}**`)
  }

  const headerLine = `| ${columns.map((col) => escapeTableCell(col.label)).join(' | ')} |`
  const sepLine = `| ${columns.map(columnSeparator).join(' | ')} |`
  const previewRows = rows.slice(0, TABLE_MARKDOWN_PREVIEW_ROWS)
  const bodyLines = previewRows.map(
    (row) =>
      `| ${columns
        .map((col) =>
          Object.prototype.hasOwnProperty.call(row, col.key)
            ? formatCellValue(row[col.key], col.type)
            : '',
        )
        .join(' | ')} |`,
  )

  parts.push([headerLine, sepLine, ...bodyLines].join('\n'))

  const remaining = rows.length - previewRows.length
  if (remaining > 0) {
    const noun = remaining === 1 ? 'linha' : 'linhas'
    parts.push(`… e mais ${remaining} ${noun} (veja no app)`)
  }

  if (caption) {
    parts.push(`*${caption}*`)
  }

  return parts.join('\n\n')
}

export const dataTableBlockSpec = Object.freeze({
  type: 'data-table',
  version: 1,
  schema: dataTablePropsSchema,
  toMarkdown: dataTableToMarkdown,
  limits: DATA_TABLE_LIMITS,
})
