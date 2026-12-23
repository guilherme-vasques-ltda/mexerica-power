// Reads one PDF from stdin and prints its text, page by page, as JSON. It runs alone in a process
// with little memory and time (pdf-reader.ts), because the file comes from anyone.
import { getDocumentProxy } from 'unpdf'

const maxPages = Number(process.argv[2])
const maxChars = Number(process.argv[3])

async function read() {
  const document = await getDocumentProxy(new Uint8Array(await Bun.stdin.arrayBuffer()), {
    verbosity: 0,
  })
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

const answer = await read().catch(() => ({ pages: null }))

await Bun.write(Bun.stdout, JSON.stringify(answer))
process.exit(0)
