/** A settings switch with its text; the caller listens for the change on `input`. */
export function createSwitchRow(labelText: string, descText: string, checked: boolean) {
  const row = document.createElement('div')

  row.className = 'opts-switch-row'
  const copy = document.createElement('div')

  copy.className = 'opts-switch-copy'
  const label = document.createElement('span')

  label.className = 'opts-switch-label'
  label.textContent = labelText
  const desc = document.createElement('span')

  desc.className = 'opts-switch-desc'
  desc.textContent = descText
  copy.append(label, desc)

  const toggle = document.createElement('label')

  toggle.className = 'mx-switch'
  const input = document.createElement('input')

  input.type = 'checkbox'
  input.checked = checked
  input.setAttribute('aria-label', labelText)
  const track = document.createElement('span')

  track.className = 'mx-switch-track'
  toggle.append(input, track)
  row.append(copy, toggle)

  return { row, label, desc, input }
}
