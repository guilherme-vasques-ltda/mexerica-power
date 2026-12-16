// Original clean-room tests for Mexerica (MEP-898).
import { describe, expect, test } from 'bun:test'

import { extractPartsForSearch, extractSenderName } from './extract-parts'
import { MAX_ATTACHMENT_NAMES_CHARS, MAX_MESSAGE_TEXT_CHARS } from './types'

describe('extractPartsForSearch', () => {
  test('extracts visible text parts and ignores reasoning, tools, and base64 data URLs', () => {
    const result = extractPartsForSearch([
      { type: 'reasoning', text: 'internal chain of thought' },
      { type: 'tool-bash', toolCallId: 'c1', input: { cmd: 'ls' }, output: 'secret stdout' },
      { type: 'dynamic-tool', toolCallId: 'c2', output: 'raw tool output' },
      { type: 'text', text: 'First visible paragraph.' },
      { type: 'text', text: 'data:image/png;base64,AAAA1234' },
      { type: 'text', text: 'Second visible paragraph.' },
    ])

    expect(result.messageText).toBe('First visible paragraph.\nSecond visible paragraph.')
    expect(result.attachments).toEqual([])
    expect(result.attachmentNames).toBe('')
  })

  test('extracts attachments across transfer-upload, data-attachment, transfer-download, and file', () => {
    const result = extractPartsForSearch([
      {
        type: 'transfer-upload',
        groupId: 'grp-1',
        files: [
          { fileName: 'budget-2026.xlsx', contentType: 'application/vnd.ms-excel' },
          { fileName: 'notes.md' },
        ],
      },
      {
        type: 'data-attachment',
        data: {
          type: 'transfer-upload',
          groupId: 'grp-2',
          files: [{ fileName: 'contract.pdf', fileId: 'f-2' }],
        },
      },
      { type: 'transfer-download', groupId: 'grp-3' },
      {
        type: 'file',
        filename: 'diagram.png',
        mediaType: 'image/png',
        url: 'data:image/png;base64,XYZ',
      },
    ])

    expect(result.attachments).toEqual([
      { groupId: 'grp-1', fileName: 'budget-2026.xlsx', mimeType: 'application/vnd.ms-excel' },
      { groupId: 'grp-1', fileName: 'notes.md' },
      { groupId: 'grp-2', fileId: 'f-2', fileName: 'contract.pdf' },
      { groupId: 'grp-3', fileName: '' },
      { fileName: 'diagram.png', mimeType: 'image/png' },
    ])
    expect(result.attachmentNames).toBe('budget-2026.xlsx\nnotes.md\ncontract.pdf\ndiagram.png')
  })

  test('enforces size caps on messageText and attachmentNames', () => {
    const longText = 'x'.repeat(MAX_MESSAGE_TEXT_CHARS + 500)
    const manyFiles = Array.from({ length: 200 }, (_, i) => ({
      fileName: `attachment-${String(i).padStart(4, '0')}-${'z'.repeat(30)}.pdf`,
    }))
    const result = extractPartsForSearch([
      { type: 'text', text: longText },
      { type: 'transfer-upload', groupId: 'g-big', files: manyFiles },
    ])

    expect(result.messageText).toHaveLength(MAX_MESSAGE_TEXT_CHARS)
    expect(result.attachmentNames.length).toBeLessThanOrEqual(MAX_ATTACHMENT_NAMES_CHARS)
  })
})

describe('extractSenderName', () => {
  test('reads and caps sender displayName from message metadata', () => {
    expect(extractSenderName({ sender: { displayName: '  Ana Silva  ' } })).toBe('Ana Silva')
    expect(extractSenderName({ sender: { displayName: 'x'.repeat(200) } })?.length).toBe(120)
    expect(extractSenderName(undefined)).toBeUndefined()
  })
})
