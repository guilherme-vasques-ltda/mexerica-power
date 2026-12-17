// MEP-1018: whether a conversation's project folder exists on this computer, asked before the
// conversation moves here. Only the answer leaves: never the folder's contents.
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const MAX_PATH = 4096

export async function folderExistsReply(path: unknown): Promise<string> {
  if (
    typeof path !== 'string' ||
    path.length > MAX_PATH ||
    path.includes('\0') ||
    !isAbsolute(path)
  )
    return JSON.stringify({ error: 'invalid_path' })
  const exists = await stat(path).then(
    (entry) => entry.isDirectory(),
    () => false,
  )

  return JSON.stringify({ exists })
}
