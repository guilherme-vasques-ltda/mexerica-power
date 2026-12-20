/** Controls inside a row keep their own click: they never open the row. */
const OWN_CLICK =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="checkbox"], [role="menuitem"], [role="switch"], [contenteditable="true"]'

/**
 * Whether a click on a table row should open the row's item: not when it landed
 * on a control inside the row, and not when the person was selecting text.
 */
export function opensRow(
  target: EventTarget | null,
  row: Element,
  selection: string | null | undefined,
): boolean {
  if (selection && selection.trim() !== '') return false
  const element = target as Partial<Element> | null

  if (typeof element?.closest !== 'function') return true
  const control = element.closest(OWN_CLICK)

  return !control || !row.contains(control)
}
