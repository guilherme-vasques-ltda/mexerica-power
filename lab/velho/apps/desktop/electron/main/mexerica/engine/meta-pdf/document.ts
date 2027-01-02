import { PDFDocument } from 'pdf-lib'

import { metaPdfLimits } from '../../../../../shared/mexerica/meta-pdf.ts'
import { readBytes, responsesAttachmentLimits } from '../responses-attachment-bytes.ts'

import { checkAccount, MetaPdfError, metaPdfError } from './connection.ts'

import type { MetaPdfCoverage } from '../../../../../shared/mexerica/meta-pdf.ts'
import type { AttachmentSource } from '../responses-attachment-bytes.ts'
import type { MetaPdfAccount } from './connection.ts'

export type MetaPdfFile = AttachmentSource & { id: string; name: string }

export function fileCoverage(file: MetaPdfFile): MetaPdfCoverage {
  const { range } = file

  if (
    range.kind !== 'pdf' ||
    range.firstPage !== 1 ||
    range.lastPage !== range.pageCount ||
    !Number.isSafeInteger(range.pageCount) ||
    range.pageCount < 1 ||
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > responsesAttachmentLimits.bytes ||
    !file.id ||
    !file.version ||
    !file.name.trim() ||
    file.name.length > 255 ||
    /[\p{Cc}\p{Cf}\p{Cs}]/u.test(file.name)
  )
    throw metaPdfError('invalid_media')
  if (range.pageCount > metaPdfLimits.pages) throw metaPdfError('page_limit')

  return {
    pages: range.pageCount,
    textThrough: range.pageCount,
    visualThrough: Math.min(range.pageCount, metaPdfLimits.visualPages),
  }
}

export async function metaPdfPageCount(bytes: Buffer) {
  try {
    if (bytes.toString('ascii', 0, 5) !== '%PDF-') throw metaPdfError('invalid_media')
    const pdf = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    })

    if (pdf.isEncrypted) throw metaPdfError('protected_pdf')
    const pages = pdf.getPageCount()

    if (pages > metaPdfLimits.pages) throw metaPdfError('page_limit')
    if (pages < 1) throw metaPdfError('invalid_media')

    return pages
  } catch (error) {
    if (error instanceof MetaPdfError) throw error
    if (
      error instanceof Error &&
      error.message.startsWith('Input document to `PDFDocument.load` is encrypted.')
    )
      throw metaPdfError('protected_pdf')
    throw metaPdfError('invalid_media')
  }
}

export async function checkedBytes(file: MetaPdfFile, context: MetaPdfAccount, expected: number) {
  let bytes: Buffer | undefined

  try {
    checkAccount(context)
    file.check()
    bytes = await readBytes(file, context.signal)
    if ((await metaPdfPageCount(bytes)) !== expected) throw metaPdfError('invalid_media')
    checkAccount(context)
    file.check()

    return bytes
  } catch (error) {
    bytes?.fill(0)
    if (context.signal.aborted) throw metaPdfError('cancelled')
    if (error instanceof MetaPdfError) throw error
    throw metaPdfError('invalid_media')
  } finally {
    file.release?.()
  }
}
