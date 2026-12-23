import { getDocumentProxy } from 'unpdf'

/** A PDF's text page by page. Only for a limited process (limited-process.ts): the file comes from anyone. */
export async function pdfPages(bytes: Uint8Array, maxPages: number, maxChars: number) {
  const document = await getDocumentProxy(bytes, { verbosity: 0 })
  const pages: string[] = []
  let left = maxChars

  for (let number = 1; number <= Math.min(document.numPages, maxPages) && left > 0; number++) {
    const page = await document.getPage(number)
    const { items } = await page.getTextContent()
    let text = ''

    for (const item of items) {
      if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
      if (text.length > left) break
    }
    text = text.replaceAll('\f', ' ').slice(0, left)
    left -= text.length
    pages.push(text)
    page.cleanup()
  }

  return { pages, partial: left <= 0 || document.numPages > pages.length }
}
