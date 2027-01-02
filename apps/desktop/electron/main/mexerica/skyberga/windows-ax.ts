// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The driver names Windows controls by their UI Automation type. The rules of Skyberga read the
// names of the Mac, so the window is translated here once. `Control.Role` in skyberga-windows.cs matches it.
import { FIELDS } from './single-field.ts'
import { driverFrame } from './geometry.ts'
import type { AxSnapshot } from './ax-resolver.ts'

type Row = Record<string, unknown>
export type WindowsPagePresentation = {
  pageText?: readonly string[]
  windowsEditing?: {
    writable: ReadonlySet<number>
    hideLabel: ReadonlySet<number>
    namedChoices: ReadonlySet<number>
    fileNames: ReadonlyMap<number, string>
  }
}

const ROLES: Record<string, string> = {
  Edit: 'AXTextField',
  Hyperlink: 'AXLink',
  Text: 'AXStaticText',
  ListItem: 'AXRow',
  DataItem: 'AXRow',
  TreeItem: 'AXRow',
  DataGrid: 'AXTable',
  Table: 'AXTable',
  Tree: 'AXOutline',
  TabItem: 'AXTab',
  Tab: 'AXTabGroup',
  SplitButton: 'AXMenuButton',
  ToolBar: 'AXToolbar',
  AppBar: 'AXToolbar',
  Spinner: 'AXIncrementor',
  Pane: 'AXGroup',
  Custom: 'AXGroup',
}

function roleOf({ role, is_password, automation_id, actions }: Row, underCombo = false) {
  if (typeof role !== 'string') return role
  if (is_password === true) return 'AXSecureTextField'
  if (underCombo && role === 'Button' && automation_id === 'DropDown') return 'AXMenuButton'
  if (role === 'Document') return automation_id === 'RootWebArea' ? 'AXWebArea' : 'AXTextArea'
  // Only a field of several lines scrolls.
  if (role === 'Edit' && Array.isArray(actions) && actions.includes('scroll')) return 'AXTextArea'

  return ROLES[role] ?? `AX${role}`
}

/** Edge and Chrome add the memory a tab uses to its name, and it changes while nobody touches the page. */
const MEMORY = /\s[-–—]\s[^-–—]{1,60}[-–—:]\s*\d[\d.,\s]*\p{L}{1,3}$/u
const nameOf = ({ role, label }: Row) =>
  role === 'TabItem' && typeof label === 'string' ? { label: label.replace(MEMORY, '') } : {}

const rows = (value: unknown, change: (row: Row) => Row) =>
  Array.isArray(value)
    ? value.map((row: unknown) => (row && typeof row === 'object' ? change(row as Row) : row))
    : value

/** The same window, in the names of the Mac. */
export function windowsAx(window: Row | null): Row | null {
  if (!window) return null
  const byIndex = new Map<number, Row>()

  if (Array.isArray(window.elements)) {
    for (const row of window.elements) {
      if (row && typeof row.element_index === 'number') byIndex.set(row.element_index, row)
    }
  }
  // Only in a file dialog: a page names its own controls as it likes.
  const page =
    Array.isArray(window.elements) &&
    window.elements.some((row: Row | null) => row && roleOf(row) === 'AXWebArea')
  const combos = new Set(
    Array.isArray(window.elements) && !page
      ? window.elements.flatMap((row: Row | null) =>
          row?.role === 'ComboBox' && typeof row.element_index === 'number'
            ? [row.element_index]
            : [],
        )
      : [],
  )

  return {
    ...window,
    windowsRead: true,
    elements: rows(window.elements, (row) => ({
      ...row,
      role: roleOf(row, typeof row.parent_index === 'number' && combos.has(row.parent_index)),
      ...nameOf(row),
      ...pageChoice(row, byIndex),
      // The driver leaves out the silent containers on top, so their children start the tree.
      ...(row.parent_index === undefined ? { depth: 0 } : {}),
    })),
    observations: rows(window.observations, (row) => ({ ...row, role: roleOf(row) })),
  }
}

function pageChoice(row: Row, byIndex: ReadonlyMap<number, Row>) {
  if (row.in_web_content !== true || !Array.isArray(row.actions)) return {}
  if (row.role === 'ComboBox' && row.actions.includes('expand')) return { windowsChoiceGroup: true }
  if (
    row.role !== 'ListItem' ||
    !row.actions.includes('select') ||
    typeof row.selected !== 'boolean' ||
    typeof row.parent_index !== 'number'
  )
    return {}
  const parent = byIndex.get(row.parent_index)

  if (parent?.in_web_content !== true || (parent.role !== 'ComboBox' && parent.role !== 'List'))
    return {}
  const option = driverFrame(row.frame)
  const field = driverFrame(parent.frame)
  const visible =
    !!option &&
    (parent.role === 'ComboBox' ||
      (!!field &&
        option.x >= field.x &&
        option.y >= field.y &&
        option.x + option.width <= field.x + field.width &&
        option.y + option.height <= field.y + field.height))

  return { windowsChoice: true, windowsChoiceVisible: visible }
}

const PAGE_TEXT = new Set([
  'AXStaticText',
  'AXHeading',
  'AXTable',
  'AXRow',
  'AXCell',
  'AXHeaderItem',
])
const spacing = (text: string) => text.replace(/\s+/gu, ' ').trim()
const sameText = (label: unknown, value: unknown) =>
  typeof label === 'string' && typeof value === 'string' && spacing(label) === spacing(value)
const FILE_CAPTIONS = new Map([
  ['FileNameControlHost', 'SaveDialogLabel'],
  ['1148', '1090'],
])

function fileNames(result: Row) {
  const names = new Map<number, string>()

  if (!Array.isArray(result.elements)) return names
  const captions = [
    ...result.elements,
    ...(Array.isArray(result.observations) ? result.observations : []),
  ].filter((row: Row | null) => row?.role === 'AXStaticText')

  for (const row of result.elements as (Row | null)[]) {
    if (row?.role !== 'AXComboBox' || typeof row.automation_id !== 'string') continue
    const captionId = FILE_CAPTIONS.get(row.automation_id)
    const { label, value, element_index, parent_index } = row

    if (
      !captionId ||
      typeof element_index !== 'number' ||
      typeof label !== 'string' ||
      sameText(label, value)
    )
      continue
    if (
      captions.some(
        (caption: Row) =>
          caption.automation_id === captionId &&
          caption.parent_index === parent_index &&
          caption.label === label,
      )
    )
      names.set(element_index, label)
  }

  return names
}

export function windowsPagePresentation(
  result: Row,
  nodes: AxSnapshot['nodes'],
  { browser, hasSite }: { browser: boolean; hasSite: boolean },
): WindowsPagePresentation {
  if (result.windowsRead !== true) return {}
  const writable = new Set<number>()
  const editableControls = new Set<number>()
  const hideLabel = new Set<number>()
  const namedChoices = new Set<number>()

  for (const row of Array.isArray(result.elements) ? result.elements : []) {
    const index: unknown = row?.element_index
    const actions: unknown[] = Array.isArray(row?.actions) ? row.actions : []

    if (typeof index !== 'number' || row.role === 'AXWebArea') continue
    const rich =
      row.role === 'AXGroup' && (actions.includes('set_value') || actions.includes('text'))
    const spin = row.role === 'AXIncrementor'

    if (rich || spin) editableControls.add(index)
    if (rich || spin || actions.includes('set_value')) writable.add(index)
    if (((rich || spin) && sameText(row.label, row.value)) || (rich && row.value == null))
      hideLabel.add(index)
    if (
      row.role === 'AXRadioButton' &&
      actions.includes('select') &&
      typeof row.label === 'string' &&
      !sameText(row.label, row.value) &&
      row.label !== row.automation_id
    )
      namedChoices.add(index)
  }
  const windowsEditing = {
    writable: editableControls,
    hideLabel,
    namedChoices,
    fileNames: browser ? new Map<number, string>() : fileNames(result),
  }

  if (!browser || !hasSite) return { windowsEditing }
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const insidePage = (row: Row) => {
    let parent = row.parent_index

    for (let depth = 0; typeof parent === 'number' && depth < 64; depth++) {
      const node = byIndex.get(parent)

      if (!node) return false
      if (node.role === 'AXWebArea') return true
      if (
        FIELDS.has(node.role) ||
        node.role === 'AXSecureTextField' ||
        node.role === 'AXIncrementor' ||
        writable.has(node.index)
      )
        return false
      parent = node.parent_index
    }

    return false
  }
  const labels = (value: unknown, shown: (row: Row) => boolean) =>
    Array.isArray(value)
      ? value.slice(0, 10_000).flatMap((raw: Row | null) => {
          if (!raw || raw.in_web_content !== true || !shown(raw) || !insidePage(raw)) return []
          const { label, value, automation_id } = raw

          return typeof label === 'string' && !sameText(label, value) && label !== automation_id
            ? [label.slice(0, 2048)]
            : []
        })
      : []
  const pageText = [
    ...labels(
      result.observations,
      (row) => typeof row.role === 'string' && PAGE_TEXT.has(row.role),
    ),
    ...labels(
      result.elements,
      (row) =>
        row.is_password === false &&
        row.enabled !== false &&
        typeof row.role === 'string' &&
        FIELDS.has(row.role),
    ),
  ]

  return { windowsEditing, ...(pageText.length && { pageText }) }
}

export const namedAsMac = (window: Row | null) =>
  process.platform === 'win32' ? windowsAx(window) : window
