// Reads one PDF from stdin and prints its text, page by page, as JSON. It runs alone in a process
// with little memory and time (pdf-reader.ts), because the file comes from anyone.
import { endWithoutMemory, pdfPages } from './pdf-text'

const answer = await pdfPages(
  new Uint8Array(await Bun.stdin.arrayBuffer()),
  Number(process.argv[2]),
  Number(process.argv[3]),
).catch((error: unknown) => {
  endWithoutMemory(error)

  return { pages: null }
})

await Bun.write(Bun.stdout, JSON.stringify(answer))
process.exit(0)
