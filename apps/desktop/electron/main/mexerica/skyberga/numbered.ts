// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Controls told by a number when their name alone does not tell them apart, as the "Cancel" of each
// order in a list. A number belongs to one reading: it is kept as which of the controls with that
// name it was, and the words above it, so on a screen that changed it finds nothing.
//
// `isOn` follows `selected_state` of Cua Driver. The MIT License (MIT), Copyright (c) 2025 Cua AI, Inc.
// The numbers from 101 follow axline. MIT License, Copyright (c) 2026 Kada Liao.
import { norm } from './named-alike.ts'

type Node = {
  index: number
  role: string
  label?: string
  title?: string
  description?: string
  enabled?: boolean
}
/** Which one of those with the same kind and name, and what the window shows right above it. */
export type Nth = { at: number; of: number; above: string }

/** A number this high is never taken for a place in the list. */
const FIRST = 101
const ABOVE = 3
const TOGGLE = /^AX(?:CheckBox|RadioButton|Switch|Toggle)$/u
const TEXT = /^AX(?:StaticText|Heading)$/u

/** Whether an option is chosen. Its value wins: a page says it is not "selected" while it is on. */
export function isOn(role: string, raw: Record<string, unknown>): boolean | undefined {
  if (!TOGGLE.test(role)) return
  if (typeof raw.checked === 'boolean') return raw.checked
  const value = typeof raw.value === 'string' ? raw.value.trim().toLowerCase() : ''

  if (['1', 'true', 'on', 'checked'].includes(value)) return true
  if (['0', 'false', 'off', 'unchecked'].includes(value)) return false

  return typeof raw.selected === 'boolean' ? raw.selected : undefined
}

const nameOf = ({ label, title, description }: Node) => norm(label || title || description || '')
const alike = (nodes: readonly Node[], role: string, name: string) =>
  nodes.filter((node) => node.role === role && node.enabled !== false && nameOf(node) === name)

/** The last words the window shows before a control. */
function above(nodes: readonly Node[], index: number) {
  const words: string[] = []

  for (let at = nodes.findIndex((node) => node.index === index) - 1; at >= 0; at--) {
    const node = nodes[at]!
    const text = TEXT.test(node.role) ? nameOf(node) : ''

    if (text && text !== words[0]) words.unshift(text)
    if (words.length === ABOVE) break
  }

  return words.join(' · ')
}

/** The numbers of a reading, only for controls that share their kind and name with another one. */
export function numbersOf(nodes: readonly Node[], shown: readonly Node[]) {
  const numbers = new Map<number, number>()
  const places = new Map<number, Nth & { role: string; name: string }>()
  const same = new Map<string, Node[]>()

  for (const node of nodes) {
    if (node.enabled === false || TEXT.test(node.role)) continue
    const key = node.role + '\n' + nameOf(node)

    same.set(key, [...(same.get(key) ?? []), node])
  }
  for (const node of shown) {
    const all = same.get(node.role + '\n' + nameOf(node)) ?? []

    if (all.length < 2) continue
    const number = FIRST + numbers.size

    numbers.set(node.index, number)
    places.set(number, {
      role: node.role,
      name: nameOf(node),
      at: all.indexOf(node),
      of: all.length,
      above: above(nodes, node.index),
    })
  }

  return { numbers, places }
}

/** The control a number was given to, on the screen as it is now. */
export function nthOf(nodes: readonly Node[], role: string, label: string, nth: Nth) {
  const same = alike(nodes, role, norm(label))
  const node = same.length === nth.of ? same[nth.at] : undefined

  return node && above(nodes, node.index) === nth.above ? node : undefined
}

/** Which control the number of a step was given to in `sight`, when its kind and name agree. */
export function numberedAs(
  sight: { places?: ReturnType<typeof numbersOf>['places'] } | undefined,
  { n, selector }: { n?: number; selector: { role: string; redactedLabel: string } | null },
): Nth | undefined {
  const place = n === undefined ? undefined : sight?.places?.get(n)

  if (!place || place.role !== selector?.role || place.name !== norm(selector.redactedLabel)) return

  return { at: place.at, of: place.of, above: place.above }
}

const asked = new Map<string, Nth>()

/** What a request in course asked for, kept beside it only while it runs. */
export const numberedRequests = {
  set: (requestId: string, nth: Nth) => asked.set(requestId, nth),
  get: (requestId: string) => asked.get(requestId),
  over: (requestId: string) => asked.delete(requestId),
}
