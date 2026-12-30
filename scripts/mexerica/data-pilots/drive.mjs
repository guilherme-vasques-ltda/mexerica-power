const folderType = 'application/vnd.google-apps.folder'
const shortcutType = 'application/vnd.google-apps.shortcut'
const operations = new Set(['list', 'open', 'count'])
const identity = ['teamId', 'agentId', 'connectionId', 'folderId', 'revision']
const denied = { state: 'denied' }

/** Proves each object against fresh Drive metadata. Adapters here are synthetic and read-only. */
export function createDriveFolderProof({ scope, loadPolicy, head, children, body }) {
  const live = async () => {
    const current = await loadPolicy(scope)

    return (
      current?.active === true &&
      identity.every((key) => typeof scope[key] === 'string' && current[key] === scope[key])
    )
  }

  async function inFolder(id, root) {
    const seen = new Set()
    let current = id
    let requested

    while (typeof current === 'string' && !seen.has(current) && seen.size < 20) {
      seen.add(current)
      if (current === root.id) return requested ?? root
      const file = await head(current, scope)
      const mimeType = typeof file?.mimeType === 'string' ? file.mimeType.trim() : ''

      if (
        file?.id !== current ||
        file.trashed !== false ||
        !mimeType ||
        mimeType !== file.mimeType ||
        mimeType.toLowerCase() === shortcutType ||
        Object.hasOwn(file, 'shortcutDetails') ||
        file.driveId !== root.driveId ||
        (requested && file.mimeType !== folderType) ||
        !Array.isArray(file.parents) ||
        file.parents.length !== 1
      )
        return

      requested ??= file
      current = file.parents[0]
    }
  }

  return async ({ operation, id }) => {
    if (!operations.has(operation)) return denied

    try {
      if (!(await live())) return denied
      const root = await head(scope.folderId, scope)

      if (
        root?.id !== scope.folderId ||
        root.trashed !== false ||
        root.mimeType !== folderType ||
        Object.hasOwn(root, 'shortcutDetails')
      )
        return denied
      const selected = await inFolder(id, root)

      if (!selected || !(await live())) return denied
      if (operation === 'open') {
        if (selected.mimeType === folderType) return denied
        const data = await body(id, scope)

        if (!(await inFolder(id, root)) || !(await live())) return denied

        return { state: 'allowed', data }
      }
      if (selected.mimeType !== folderType) return denied
      const listing = await children(id, scope)

      if (listing?.complete !== true || !Array.isArray(listing.ids)) return denied
      const files = []

      for (const candidate of new Set(listing.ids)) {
        const proved = await inFolder(candidate, root)

        if (proved?.parents?.[0] === id) files.push({ id: proved.id, name: proved.name })
      }
      if (!(await inFolder(id, root)) || !(await live())) return denied

      return { state: 'allowed', data: operation === 'count' ? files.length : files }
    } catch {
      return denied
    }
  }
}
