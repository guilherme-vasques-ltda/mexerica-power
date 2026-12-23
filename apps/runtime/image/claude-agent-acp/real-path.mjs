/**
 * Mexerica: a permission request for a file also says where that file really is, links followed.
 * The server lets a scheduled automation use a folder its owner allowed only by this path, never by
 * the one the model wrote. Nothing is said when it cannot be resolved, and the server then refuses.
 */
export async function mexericaRealPath(toolName, input, cwd, { fs, path }) {
  if (!['Read', 'Write', 'Edit'].includes(toolName)) return
  const file = input?.file_path

  if (typeof file !== 'string' || !file || file.startsWith('~') || file.includes('\0')) return
  let base = path.resolve(cwd, file)
  const missing = []

  for (;;) {
    try {
      return path.join(await fs.realpath(base), ...missing)
    } catch (error) {
      if (error?.code !== 'ENOENT') return
      // A link to nothing is not a missing file: writing to it creates its target somewhere else.
      if (
        await fs.lstat(base).then(
          () => true,
          (reason) => reason?.code !== 'ENOENT',
        )
      )
        return
      const parent = path.dirname(base)

      if (parent === base) return
      missing.unshift(path.basename(base))
      base = parent
    }
  }
}

export function patchClaudeRealPath(source) {
  const anchor = '            const permissionOptions = buildClaudePermissionOptions({\n'

  if (source.split(anchor).length !== 2)
    throw new Error('Expected one Claude permission request to say the real path in.')

  return `${mexericaRealPath.toString()}\n${source.replace(
    anchor,
    () => `            const mexericaFile = await mexericaRealPath(toolName, toolInput, session.cwd, { fs, path });
            if (mexericaFile) {
                presentation.toolCall._meta = { ...presentation.toolCall._meta, "mexerica/realPath": mexericaFile };
            }
${anchor}`,
  )}`
}
