import { createLaunch } from '../art/launch'

const cast = ['base', 'developer', 'designer', 'colheitor', 'marketing', 'vendas']
const poses = ['livre-1', 'trabalhando-1', 'trabalhando-2']

// Only static, bundled artwork. Never resolve an address from a Bot proposal.
async function artwork() {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI)
  const images = new Map<string, HTMLImageElement>()
  const files = new Map([
    ['claro', 'logo/mascote-claro.png'],
    ['escuro', 'logo/mascote-escuro.png'],
    ['fruta', 'logo/mexerica-simbolo.svg'],
  ])

  for (const role of cast)
    for (const pose of ['acenar', 'comemorar'])
      files.set(`${role}-${pose}`, `figurinhas/${role}/${pose}.png`)
  for (const pose of poses) files.set(`lume-${pose}`, `mexeriquinhas/designer/256/${pose}.webp`)

  await Promise.all([
    displayFont(),
    document.fonts.load('1000 80px "Nunito Variable"', 'Ação.'),
    ...Array.from(files, async ([key, src]) => {
      const image = new Image()

      image.src = new URL('mexerica/' + src, base).href
      await image.decode()
      images.set(key, image)
    }),
  ])

  return images
}

let loaded: ReturnType<typeof artwork> | undefined

export async function launchPainter() {
  loaded ??= artwork().catch((error: unknown) => {
    loaded = undefined
    throw error
  })

  // Each preview/export owns its own paper cache.
  return createLaunch(await loaded)
}

let display: Promise<FontFace> | undefined

export async function displayFont() {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI)

  display ??= new FontFace(
    'Fraunces',
    'url("' + new URL('motion/fraunces.woff2', base).href + '")',
    { weight: '100 900' },
  )
    .load()
    .catch((error: unknown) => {
      display = undefined
      throw error
    })
  document.fonts.add(await display)
}

export async function sambaFonts() {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI)

  await Promise.all(
    ['Anton', 'Archivo'].map(async (font) => {
      const family = 'Samba ' + font

      if (Array.from(document.fonts).some((f) => f.family === family && f.status === 'loaded'))
        return
      const url = new URL('motion/samba-' + font.toLowerCase() + '.woff2', base)
      const face = new FontFace(family, 'url("' + url.href + '")')

      document.fonts.add(await face.load())
    }),
  )
}
