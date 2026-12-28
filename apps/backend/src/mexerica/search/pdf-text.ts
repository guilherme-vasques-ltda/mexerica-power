import { getDocumentProxy } from 'unpdf'

/** Each entry keeps its original position, even when one page could not be read. */
export async function collectPdfPages(
  count: number,
  maxPages: number,
  maxChars: number,
  read: (number: number, left: number) => Promise<string>,
) {
  const pages: string[] = []
  const missingPages: number[] = []
  let left = maxChars

  for (let number = 1; number <= Math.min(count, maxPages) && left > 0; number++) {
    let text = ''

    try {
      text = (await read(number, left)).replaceAll('\f', ' ').slice(0, left)
    } catch {
      // Never store reader errors, which may contain document text.
      missingPages.push(number)
    }
    left -= text.length
    pages.push(text)
  }

  return {
    pages,
    partial: missingPages.length > 0 || left <= 0 || count > pages.length,
    ...(missingPages.length ? { missingPages } : {}),
  }
}

/** Runs only in the existing bounded reader process. A document that cannot open fails as a whole. */
export async function pdfPages(bytes: Uint8Array, maxPages: number, maxChars: number) {
  const document = await getDocumentProxy(bytes, { verbosity: 0 })

  return collectPdfPages(document.numPages, maxPages, maxChars, async (number, left) => {
    const page = await document.getPage(number)

    try {
      const { items } = await page.getTextContent()
      let text = ''

      for (const item of items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
        if (text.length > left) break
      }

      return text
    } finally {
      page.cleanup()
    }
  })
}
