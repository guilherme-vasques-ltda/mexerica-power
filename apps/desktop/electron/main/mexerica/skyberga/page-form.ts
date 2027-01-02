// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a reading of a page says of the form in it: which of its controls are options, and all that
// goes with a form in which only one field was written. A tab is drawn as an option and only shows
// something else, so it is never one. Safari reads a tab as a radio button of no other kind, also
// outside a group of tabs: what tells them apart is that an option is checked and a tab is selected.
// Nothing here is sent anywhere: the names are for the question on this computer.
import { FIELDS } from './single-field.ts'
import { norm } from './named-alike.ts'
import { fieldIn } from './step-draft.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { Choice } from './list-choice.ts'
import type { DraftCheck } from './step-draft.ts'
import type { WorkStep } from './work-step.ts'

type Node = AxSnapshot['nodes'][number]
type Called = (selector: NonNullable<WorkStep['selector']>) => readonly Node[]

/**
 * The field written, the others that already held a text, the lists with what each has chosen, the
 * options chosen, the boxes ticked and the button, by the names the page gives.
 */
export type FormShown = {
  field: string
  others: { name: string; draft: DraftCheck }[]
  lists: { name: string; chosen: string }[]
  options: string[]
  ticked: string[]
  button: string
}

const OPTION = /^AX(?:RadioButton|CheckBox)$/u
/** What else holds a choice that goes with a form, and that its question has no line for. */
const CHOICE = /^AX(?:MenuButton|Slider|Incrementor|ColorWell|DateTimeArea|DateField|TimeField)$/u
const nameOf = ({ label, title, description }: Node) => label || title || description || ''
/** The label of a field may be the text it holds: its name is only what the page calls it. */
const fieldName = ({ title, description }: Node) => title || description || ''

/** `area`: the controls of the page itself. `called`: the ones a step names. */
export function pageForm(snapshot: AxSnapshot, area: ReadonlySet<number>, called: Called) {
  const byIndex = new Map(snapshot.nodes.map((node) => [node.index, node]))
  /** Whether something that holds it, however far up, is one of those. */
  const under = (node: Node, is: (above: Node) => boolean) => {
    for (let at = node.parent_index, depth = 0; at !== null && depth < 64; depth++) {
      const above = byIndex.get(at)

      if (!above || is(above)) return !!above
      at = above.parent_index
    }

    return false
  }
  const inTabs = (node: Node) => under(node, ({ role }) => role === 'AXTabGroup')
  /** The one control a step names, when it has one of these roles and is not turned off. */
  const only = ({ selector }: WorkStep, roles: RegExp) => {
    const [node, another] = selector ? called(selector) : []

    return node && !another && roles.test(node.role) && node.enabled !== false ? node : null
  }
  /** A plain radio button or box of the page, which says it is not selected: unsaid does not count. */
  const plain = (node: Node) =>
    area.has(node.index) && !node.subrole && node.selected === false && !inTabs(node)
  const option = (step: WorkStep) => {
    const node = only(step, OPTION)

    if (!node) return
    // A radio button stays chosen once pressed: one that is not was never a choice of a form.
    const fake = node.role === 'AXRadioButton' && node.on === false

    return plain(node) && !fake ? node.on : ('tab' as const)
  }
  const inField = (node: Node) =>
    under(node, ({ role, index }) => role === 'AXTextField' && area.has(index))
  /**
   * The other fields of one line that hold a text, what the lists of the page have chosen, its
   * options that are chosen and its boxes that are ticked, by name, whoever did it. Null when
   * something else of it holds a text or a choice, which would go with the form without being in the
   * question: also a list with no name, or one that does not say what it has chosen.
   */
  const chosen = (box: Node) => {
    const others: FormShown['others'] = []
    const lists: FormShown['lists'] = []
    const options: string[] = []
    const ticked: string[] = []

    for (const node of snapshot.nodes) {
      // The arrows of a field for a number are part of that field.
      const arrows = node.role === 'AXIncrementor' && inField(node)

      if (node === box || !area.has(node.index) || arrows) continue
      const list = node.role === 'AXList' && !node.subrole

      // A box for a password does not say whether it holds one.
      if (node.role === 'AXSecureTextField') return null
      if (node.role === 'AXTextField' && node.filled) {
        const name = fieldName(node)
        const draft = fieldIn(snapshot, node)

        if (!name || !draft) return null
        others.push({ name, draft })
        continue
      }
      if (node.role === 'AXPopUpButton') {
        const name = fieldName(node)

        if (!name || !node.chosen || inField(node)) return null
        lists.push({ name, chosen: node.chosen })
        continue
      }
      if (FIELDS.has(node.role) ? node.filled : list || CHOICE.test(node.role)) return null
      // A tab that is the one in front is what the page shows, not something the form takes. Only a
      // radio button may be one: a box that says it is selected is not told from a box that goes.
      const tab =
        node.role === 'AXRadioButton' &&
        (node.selected === true || node.subrole === 'AXTabButton' || inTabs(node))

      if (!OPTION.test(node.role) || node.on === false || tab) continue
      if (node.on !== true || !plain(node) || !nameOf(node)) return null
      const names = node.role === 'AXRadioButton' ? options : ticked

      names.push(nameOf(node))
    }

    return { others, lists, options, ticked }
  }
  /** Whether a list of the page has chosen what the steps took from it. Null when it does not say. */
  const took = ({ list, item }: Choice) => {
    const node = only(list, /^AXPopUpButton$/u)

    return node?.chosen && area.has(node.index)
      ? norm(node.chosen) === norm(item.selector?.redactedLabel ?? '')
      : null
  }

  return {
    /**
     * Whether an option a step pressed is chosen. `tab`: it is no option of a form, but a tab, a
     * switch or a button that stays pressed, or it belongs to the browser.
     */
    option,
    took,
    /**
     * The form in which one field was written, when the page was read whole: the field and the button
     * are its own, every option pressed is still chosen, every list still has what was taken from it,
     * and nothing else of the page holds a text or a choice that the question would not show.
     */
    oneField(
      field: WorkStep,
      picks: readonly WorkStep[],
      button: WorkStep,
      choices: readonly Choice[] = [],
    ): FormShown | null {
      const box = only(field, /^AXTextField$/u)
      const press = only(button, /^AXButton$/u)

      if (snapshot.cut || !box || !press || !area.has(box.index) || !area.has(press.index))
        return null
      if (picks.some((pick) => option(pick) !== true) || !choices.every(took)) return null
      const all = chosen(box)

      return all && { field: fieldName(box), ...all, button: nameOf(press) }
    },
  }
}
