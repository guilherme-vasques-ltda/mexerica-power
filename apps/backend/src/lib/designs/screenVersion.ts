// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import type { Design, DesignFrame, DesignPage } from '@/models'

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

// HTMLRewriter returns the attribute source. Decode numeric references and
// the common named entities used by the editor without decoding twice.
const entities = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['apos', "'"],
  ['quot', '"'],
  ['nbsp', '\u00a0'],
])

function buttonName(value: string) {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|apos|quot|nbsp);/gi,
    (raw: string, name: string) => {
      const key = name.toLowerCase()

      if (!key.startsWith('#')) return entities.get(key) ?? raw
      const code = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1))

      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : raw
    },
  )
}

// Compare what the reviewer saw. Moving a frame or renaming the document
// leaves the screen unchanged. The full document stamp still guards writes.
export function screenVersions(page: DesignPage) {
  const frames = page.objects.filter((o) => o.type === 'frame')
  const ids = new Map(frames.map((f) => [f.id, f]))
  const titles = new Map([...frames].reverse().map((f) => [f.title, f]))
  const hashes = new Map<string, string>()
  const outgoing = Map.groupBy(page.links, (link) => link.source)

  function stamp(f?: DesignFrame) {
    if (!f) return null
    const cached = hashes.get(f.id)

    if (cached) return cached
    const hash = digest([f.id, f.title, f.html, f.width, f.height])

    hashes.set(f.id, hash)

    return hash
  }

  return (frameId: string) => {
    const frame = ids.get(frameId)

    if (!frame || ids.size !== frames.length) return null
    const paths = (outgoing.get(frameId) ?? []).map((link) => [
      link.label ?? '',
      link.target,
      stamp(ids.get(link.target)),
    ])
    const targets = new Set<string>()

    if (/data-goto/i.test(frame.html)) {
      const visible = new HTMLRewriter()
        .on('meta,base,link,script,iframe,object,embed,animate,set,template', {
          element(el) {
            el.remove()
          },
        })
        .transform(frame.html)

      new HTMLRewriter()
        .on('[data-goto]', {
          element(element) {
            const value = element.getAttribute('data-goto')

            if (value) targets.add(value)
          },
        })
        .transform(visible)
    }
    const buttons = [...targets].map((target) => {
      const name = buttonName(target)

      return stamp(ids.get(name) ?? titles.get(name))
    })

    return digest([stamp(frame), paths, buttons])
  }
}

export function serializeReviews(doc: Design) {
  const byPage = new Map<string, ReturnType<typeof screenVersions>>()
  const version = doc.updatedAt.toISOString()

  return (doc.reviews ?? []).map((review) => {
    const { approved, pageId, frameId } = review

    if (approved?.bindingId !== (review.bindingId ?? null)) return review
    const pages = doc.pages.filter((p) => p.id === pageId)
    const page = pages[0]

    if (!page || pages.length !== 1) return review
    const read = byPage.get(pageId) ?? screenVersions(page)

    byPage.set(pageId, read)

    return read(frameId) === approved.signature ? { ...review, validFor: version } : review
  })
}
