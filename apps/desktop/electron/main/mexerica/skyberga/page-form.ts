// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a reading of a page says of the form in it: which of its controls are options, and whether
// it is the form of one field. A tab is drawn as an option and only shows something else, so it is
// never one. Nothing here is sent anywhere: the names are for the question on this computer.
import { writesTo } from './form-names.ts'
import { FIELDS } from './single-field.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { WorkStep } from './work-step.ts'

type Node = AxSnapshot['nodes'][number]
type Called = (selector: NonNullable<WorkStep['selector']>) => readonly Node[]

/** The field, the options chosen and the button, by the names the page gives them. */
export type FormShown = { field: string; picks: string[]; button: string }

const OPTION = /^AX(?:RadioButton|CheckBox)$/u
const nameOf = ({ label, title, description }: Node) => label || title || description || ''
/** The label of a field may be the text it holds: its name is only what the page calls it. */
const fieldName = ({ title, description }: Node) => title || description || ''

/** `area`: the controls of the page itself. `called`: the ones a step names. */
export function pageForm(snapshot: AxSnapshot, area: ReadonlySet<number>, called: Called) {
  const byIndex = new Map(snapshot.nodes.map((node) => [node.index, node]))
  const inTabs = (node: Node) => {
    for (let at = node.parent_index, depth = 0; at !== null && depth < 64; depth++) {
      const above = byIndex.get(at)

      if (!above || above.role === 'AXTabGroup') return !!above
      at = above.parent_index
    }

    return false
  }
  /** The one control a step names, when it has one of these roles and is not turned off. */
  const only = ({ selector }: WorkStep, roles: RegExp) => {
    const [node, another] = selector ? called(selector) : []

    return node && !another && roles.test(node.role) && node.enabled !== false ? node : null
  }
  const option = (step: WorkStep) => {
    const node = only(step, OPTION)

    if (!node) return
    const tab = !area.has(node.index) || node.subrole === 'AXTabButton' || inTabs(node)

    return tab ? ('tab' as const) : node.on
  }

  return {
    /** Whether an option of the page is chosen. `tab`: it is a tab, or belongs to the browser. */
    option,
    /**
     * The form of one field, when the page read whole proves it: the field and the button are its
     * own, every option is still chosen, and no other box where a message is written holds anything.
     */
    oneField(field: WorkStep, picks: readonly WorkStep[], button: WorkStep): FormShown | null {
      const box = only(field, /^AXTextField$/u)
      const press = only(button, /^AXButton$/u)

      if (snapshot.cut || !box || !press || !area.has(box.index) || !area.has(press.index))
        return null
      if (!picks.length || picks.some((pick) => option(pick) !== true)) return null
      const written = snapshot.nodes.some(
        (node) =>
          node !== box &&
          node.filled &&
          area.has(node.index) &&
          FIELDS.has(node.role) &&
          (node.role === 'AXTextArea' || !fieldName(node) || writesTo(fieldName(node))),
      )

      return written
        ? null
        : {
            field: fieldName(box),
            picks: picks.map((pick) => nameOf(only(pick, OPTION)!)),
            button: nameOf(press),
          }
    },
  }
}
