// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { DesignFrame, DesignPage } from './schema.ts'

export type TextField = {
  source: string
  offset: number
  text: string
  target: string | null
}

// Only offer literal, unambiguous text elements. Parse in an inert template,
// never mount imported nodes in the app, and keep the rest of the source verbatim.
export function editableText(html: string, doc: Document): TextField[] {
  const template = doc.createElement('template')
  // Mark the source before parsing. The parser ignores apparent tags in
  // script, style, comments and attribute values. Never locate a node by
  // searching for its serialized markup in the imported document.
  const marker = `data-offset-${crypto.randomUUID()}`
  const originals = new Map<number, string>()
  const plain = /<([a-z][a-z0-9]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[^<]*<\/\1\s*>/gi

  template.innerHTML = html.replace(plain, (source: string, tag: string, offset: number) => {
    originals.set(offset, source)

    return `<${tag} ${marker}="${String(offset)}"${source.slice(tag.length + 1)}`
  })
  const fields: TextField[] = []

  for (const element of template.content.querySelectorAll(`[${marker}]`)) {
    if (
      element.childNodes.length !== 1 ||
      element.firstChild?.nodeType !== 3 ||
      !element.textContent?.trim()
    )
      continue
    if (!element.matches('h1,h2,h3,p,label,button,a,span,div')) continue
    if (element.matches('span,div') && !element.hasAttribute('data-goto')) continue
    const offset = Number(element.getAttribute(marker))
    const source = originals.get(offset)

    if (!source) continue
    fields.push({
      source,
      offset,
      text: element.textContent,
      target: element.getAttribute('data-goto') ?? (element.matches('button,a') ? '' : null),
    })
    if (fields.length >= 40) break
  }

  return fields.sort((a, b) => a.offset - b.offset)
}

export function editScreen(
  page: DesignPage,
  frame: DesignFrame,
  fields: TextField[],
  doc: Document,
  prefix: string,
): DesignPage {
  let html = frame.html
  const links = [...page.links]
  const original = doc.createElement('template')

  original.innerHTML = frame.html
  const buttons = Array.from(original.content.querySelectorAll('[data-goto]'))
  const frames = page.objects.filter((o) => o.type === 'frame')
  const ids = new Set(frames.map((f) => f.id))
  const titles = new Map([...frames].reverse().map((f) => [f.title, f.id]))
  const resolve = (to: string) => (ids.has(to) ? to : titles.get(to))

  for (const field of [...fields].reverse()) {
    const template = doc.createElement('template')

    template.innerHTML = field.source
    const element = template.content.firstElementChild

    if (!element || html.slice(field.offset, field.offset + field.source.length) !== field.source)
      continue
    const oldTarget = element.getAttribute('data-goto') ?? (element.matches('button,a') ? '' : null)
    const oldText = element.textContent

    if (oldText === field.text && field.target === oldTarget) continue
    element.textContent = field.text
    if (field.target && oldTarget !== null) {
      element.setAttribute('data-goto', field.target)
      const destination = resolve(oldTarget)
      const target = resolve(field.target) ?? field.target
      const candidates = page.links.filter((l) => l.source === frame.id && l.target === destination)
      const peers = buttons.filter(
        (b) => resolve(b.getAttribute('data-goto') ?? '') === destination,
      )
      const byLabel = candidates.filter((l) => l.label === oldText)
      const link =
        byLabel.length === 1 && peers.filter((b) => b.textContent === oldText).length === 1
          ? byLabel[0]
          : candidates.length === 1 && peers.length === 1
            ? candidates[0]
            : undefined

      if (
        !link &&
        destination !== target &&
        !links.some((l) => l.source === frame.id && l.target === target)
      ) {
        links.push({
          id: prefix + String(field.offset),
          source: frame.id,
          target,
          label: field.text.slice(0, 200),
        })
      }
      if (link) {
        links[page.links.indexOf(link)] = {
          ...link,
          target,
          label: link.label === oldText ? field.text : link.label,
        }
      }
    }
    html =
      html.slice(0, field.offset) +
      element.outerHTML +
      html.slice(field.offset + field.source.length)
  }

  return {
    ...page,
    links,
    objects: page.objects.map((o) => (o.id === frame.id ? { ...frame, html } : o)),
  }
}
