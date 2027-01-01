// Writes each package's files.json from its skills folder: the app bundle carries only imported
// modules. Run `node electron/mexerica/bot-packages/pack.ts` in apps/desktop after changing a skill.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const packages = new URL('./packages/', import.meta.url)
// Skills several packages use, kept once: a manifest lists one and its package has no such folder.
const common = new URL('./comum-redes/', import.meta.url)

/** The files under one skills folder, each with its path from `base`. */
function filesUnder(base: URL, folder: string) {
  const prefix = fileURLToPath(base).replaceAll('\\', '/').length

  return readdirSync(new URL(folder, base), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/')

      return [file.slice(prefix), file] as const
    })
}

/** Every file under the package's skills folders, by its path in the ZIP. */
export function packageFiles(id: string): Record<string, string> {
  const root = new URL(`${id}/`, packages)
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8')) as {
    bots: { skills: { directory: string }[] }[]
  }
  const shared = manifest.bots[0]!.skills.map(({ directory }) => directory).filter(
    (folder) => !existsSync(new URL(folder, root)),
  )

  return Object.fromEntries(
    [...filesUnder(root, 'skills/'), ...shared.flatMap((folder) => filesUnder(common, folder))]
      .map(([path, file]) => {
        // The Motion CLI ships as skill text, outside the Desktop build and its code formatters.
        const packed =
          id === 'mexerica-motion' && path.startsWith('skills/estudio/motor/')
            ? path.replace(/\.(m?js|html|py)\.txt$/u, '.$1')
            : path

        return [packed, file] as const
      })
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, file]) => [path, readFileSync(file, 'utf8').replaceAll('\r\n', '\n')]),
  )
}

export const packageIds = () =>
  readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'en'))

/** The one-line description of every skill, by its manifest directory. */
export function packageDescriptions(id: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(packageFiles(id)).flatMap(([path, text]) => {
      if (!/^skills\/[^/]+\/SKILL\.md$/u.test(path)) return []

      const description =
        text
          .split('\n')
          .find((line) => line.startsWith('description:'))
          ?.slice('description:'.length)
          .trim() ?? ''

      return [[path.slice(0, -'/SKILL.md'.length), description]]
    }),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const descriptions: Record<string, Record<string, string>> = {}

  for (const id of packageIds()) {
    writeFileSync(
      new URL(`${id}/files.json`, packages),
      `${JSON.stringify(packageFiles(id), null, 2)}\n`,
    )
    descriptions[id] = packageDescriptions(id)
  }
  writeFileSync(
    new URL('./descriptions.json', import.meta.url),
    `${JSON.stringify(descriptions, null, 2)}\n`,
  )
}
