// The fonts a drawn screen may use: the ones the app already ships, all under the SIL Open Font
// License, embedded as `data:` since the screen has no network.
import { readFile } from 'node:fs/promises'
import path from 'node:path'

/** `nunito` is the package's folder; `motion` holds the video fonts of `public/motion`. */
export type FontFolders = { nunito: string; motion: string }

const MOTION = [
  { family: 'Fraunces', file: 'fraunces.woff2', weight: '100 900' },
  { family: 'Anton', file: 'samba-anton.woff2', weight: '400' },
  { family: 'Archivo Black', file: 'samba-archivo.woff2', weight: '400' },
]

const data = async (file: string) =>
  `data:font/woff2;base64,${(await readFile(file)).toString('base64')}`

async function nunito(folder: string) {
  const css = await readFile(path.join(folder, 'index.css'), 'utf8')
  const files = [...new Set(css.match(/\.\/files\/[\w.-]+\.woff2/gu))]
  const urls = await Promise.all(files.map((file) => data(path.join(folder, file))))
  const embedded = files.reduce((text, file, at) => text.replaceAll(file, urls[at]!), css)

  // Its package names it "Nunito Variable"; a page asking for "Nunito" gets the same font.
  return embedded + embedded.replaceAll("'Nunito Variable'", "'Nunito'")
}

export async function embeddedFonts(folders: FontFolders): Promise<string> {
  const faces = await Promise.all(
    MOTION.map(
      async ({ family, file, weight }) =>
        `@font-face{font-family:'${family}';font-weight:${weight};font-display:block;src:url(${await data(path.join(folders.motion, file))}) format('woff2')}`,
    ),
  )

  return (await nunito(folders.nunito)).replaceAll('swap', 'block') + faces.join('')
}
