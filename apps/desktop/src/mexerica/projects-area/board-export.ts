import type { AreaTask } from './model'

type Column = { name: string; tasks: Pick<AreaTask, 'title' | 'who'>[] }
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

// An offline snapshot of the visible columns, without links, identifiers or message bodies.
export function boardHtml(title: string, columns: Column[]) {
  const heading = escape(title)
  const sections = columns.map(({ name, tasks }) => {
    const cards = tasks.map(
      ({ title, who }) =>
        `<article><strong dir="auto">${escape(title)}</strong><p dir="auto">${escape(who)}</p></article>`,
    )

    return `<section><h2 dir="auto">${escape(name)} · ${tasks.length}</h2>${cards.join('')}</section>`
  })

  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${heading}</title><style>
body{font:16px/1.5 system-ui;color:#29271f;background:#faf8f3;margin:3vw;overflow-wrap:anywhere}
main{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))}
h2{font-size:1rem;border-top:3px solid #e97932;padding-top:.5rem}
article{background:white;border:1px solid #ddd8ce;border-radius:12px;padding:1rem;margin-bottom:.75rem;break-inside:avoid}
p{color:#636254;margin:.5rem 0 0;font-size:.875rem}
</style><h1 dir="auto">${heading}</h1><main>${sections.join('')}</main>`
}

export function downloadBoard(title: string, columns: Column[]) {
  const url = URL.createObjectURL(
    new Blob([boardHtml(title, columns)], { type: 'text/html;charset=utf-8' }),
  )
  const link = document.createElement('a')

  link.download = 'Mexerica.html'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
