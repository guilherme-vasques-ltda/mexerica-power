import { lineOf, newestFirst, normalizeModel, SPECIALIZED } from '../model-catalog/catalog'
import { isOpenCodeOwnModel } from '../opencode-default/own-model'

import type { CatalogModel } from '../model-catalog/catalog'

type Listed = { id: string; name: string }

/**
 * US dollars per million tokens written. The person pays their provider, so a model nobody chose
 * is a maker's everyday one: its most expensive comes after every other.
 */
const EVERYDAY_OUTPUT = 10
const CURRENT_MS = 365 * 24 * 60 * 60 * 1000
/** What a provider lists that does not hold a chat, for models the public catalog does not know. */
const NO_CHAT = /embed|image|imagine|moderation|ocr|rerank|speech|transcri|tts|video|whisper/iu

/**
 * On a key of Google's own, often a free one, the mid-priced models take minutes or answer that
 * demand is high, and the light one answers at once: it is the one to start on there.
 */
const waitsInLine = (id: string, model: CatalogModel) =>
  id.startsWith('google/') && !lineOf(model.id).endsWith('-lite')

const nameOf = (id: string) => normalizeModel(id.slice(id.lastIndexOf('/') + 1))

/**
 * The models a connection offers, in the order a new Agent tries them: current ones of everyday
 * price, the better-priced and newest first; then older, then expensive ones; and last the ones the
 * public catalog does not know, as listed. Retired, specialized and OpenCode's own free models are
 * left out.
 */
export function rankFirstModels(
  listed: readonly Listed[],
  catalog: readonly CatalogModel[],
  now: Date,
): Listed[] {
  const facts = new Map(catalog.map((model) => [nameOf(model.id), model]))
  const live = (model: CatalogModel) => !model.retiredAt && !model.missing && !model.deprecated
  const newest = new Map<string, CatalogModel>()

  for (const model of catalog.filter(live).toSorted(newestFirst))
    if (!newest.has(lineOf(model.id))) newest.set(lineOf(model.id), model)

  const offered = listed.filter(
    ({ id }) => !isOpenCodeOwnModel(id) && !SPECIALIZED.test(id) && !NO_CHAT.test(id),
  )
  const known = offered.flatMap((option) => {
    const model = facts.get(nameOf(option.id))

    if (!model || !live(model)) return []
    const output = model.price?.output ?? 0
    const current =
      newest.get(lineOf(model.id)) === model &&
      now.getTime() - (model.releasedAt?.getTime() ?? 0) < CURRENT_MS

    const first = current && !waitsInLine(option.id, model)

    return [{ option, model, output, group: output > EVERYDAY_OUTPUT ? 2 : first ? 0 : 1 }]
  })

  return [
    ...known
      .toSorted(
        (a, b) =>
          a.group - b.group ||
          // Among expensive ones the cheapest, among everyday ones the most capable.
          (a.group === 2 ? a.output - b.output : b.output - a.output) ||
          newestFirst(a.model, b.model) ||
          a.option.id.length - b.option.id.length,
      )
      .map(({ option }) => option),
    ...offered.filter(({ id }) => !facts.has(nameOf(id))),
  ]
}
