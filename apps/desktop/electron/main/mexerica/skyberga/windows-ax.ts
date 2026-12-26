// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The driver names Windows controls by their UI Automation type. The rules of Skyberga read the
// names of the Mac, so the window is translated here once. `Control.Role` in skyberga-windows.cs matches it.
type Row = Record<string, unknown>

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

function roleOf({ role, is_password, automation_id, actions }: Row) {
  if (typeof role !== 'string') return role
  if (is_password === true) return 'AXSecureTextField'
  if (role === 'Document') return automation_id === 'RootWebArea' ? 'AXWebArea' : 'AXTextArea'
  // Only a field of several lines scrolls.
  if (role === 'Edit' && Array.isArray(actions) && actions.includes('scroll')) return 'AXTextArea'

  return ROLES[role] ?? `AX${role}`
}

const rows = (value: unknown, change: (row: Row) => Row) =>
  Array.isArray(value)
    ? value.map((row: unknown) => (row && typeof row === 'object' ? change(row as Row) : row))
    : value

/** The same window, in the names of the Mac. */
export function windowsAx(window: Row | null): Row | null {
  return (
    window && {
      ...window,
      elements: rows(window.elements, (row) => ({
        ...row,
        role: roleOf(row),
        // The driver leaves out the silent containers on top, so their children start the tree.
        ...(row.parent_index === undefined ? { depth: 0 } : {}),
      })),
      observations: rows(window.observations, (row) => ({ ...row, role: roleOf(row) })),
    }
  )
}

export const namedAsMac = (window: Row | null) =>
  process.platform === 'win32' ? windowsAx(window) : window
