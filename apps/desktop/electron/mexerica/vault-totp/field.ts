// Which input of the protected page may receive a one-time code (MEP-804): the one the person
// focused, in the top document, an editable and visible native input that is unambiguously a
// code field, in a form that posts to the same origin. Anything else is filled by hand.
export type FieldFacts = {
  tag: string
  type: string
  autocomplete: string
  topFrame: boolean
  connected: boolean
  visible: boolean
  readOnly: boolean
  disabled: boolean
  contentEditable: boolean
  /** Focused by the person's own click or key, not by a script. */
  focusedByPerson: boolean
  /** The input's maxlength, -1 when it has none. */
  maxLength: number
  /** Other inputs of the page marked as one-time-code fields. */
  otherCodeInputs: number
  /** Its form's resolved action, null without a form. */
  formAction: string | null
}

const CODE_TYPES = new Set(['text', 'tel', 'password'])

function isCodeField(facts: FieldFacts): boolean {
  if (facts.type === 'password') return true
  const tokens = facts.autocomplete.toLowerCase().split(/\s+/u)

  return CODE_TYPES.has(facts.type) && tokens.includes('one-time-code')
}

/** Where the field is and how it can be used: top frame, shown, editable, chosen. */
function placement(facts: FieldFacts): string | null {
  if (!facts.topFrame) return 'frame'
  if (!facts.connected || !facts.visible) return 'hidden'
  if (facts.readOnly || facts.disabled || facts.contentEditable) return 'not_editable'

  return facts.focusedByPerson ? null : 'not_chosen'
}

/** Why this field may not take the code, or null when it may. */
export function fieldRefusal(facts: FieldFacts, origin: string, digits: number): string | null {
  if (facts.tag !== 'input') return 'not_an_input'
  if (!isCodeField(facts)) return 'not_a_code_field'
  const placed = placement(facts)

  if (placed) return placed
  if (facts.maxLength >= 0 && facts.maxLength < digits) return 'segmented'
  if (facts.otherCodeInputs > 0) return 'ambiguous'
  if (facts.formAction !== null && URL.parse(facts.formAction)?.origin !== origin)
    return 'form_elsewhere'

  return null
}
