import { bookScript } from '../../src/mexerica/motion/book'
import { openProject } from '../../src/mexerica/motion/media/project'
import { parseProduction } from '../../src/mexerica/motion/production'

import type { Project } from '../../src/mexerica/motion/production'

// A separately distributed, optional ZIP keeps the audio out of the bundle.
async function bookPreview(): Promise<Project> {
  try {
    const response = await fetch('./Vertical.zip', { signal: AbortSignal.timeout(10000) })

    if (response.ok) {
      const zip = await openProject(new File([await response.blob()], 'Vertical.zip'))

      if (zip.plan.estilo === 'encaixe') return zip
    }
  } catch {
    // The conversation explains how to open the project even without the ZIP.
  }

  return { plan: parseProduction(bookScript()), files: new Map() }
}

async function fixture(): Promise<Project | undefined> {
  const loaders = import.meta.glob<string>('./samples/*.b64', {
    query: '?raw',
    import: 'default',
  })
  const params = new URLSearchParams(location.search)

  if (params.has('samba')) return
  if (params.has('book')) return bookPreview()
  const launch = params.has('launch')
  const name = launch ? 'lancamento' : 'pulso'
  const path = `./samples/${name}.b64`

  if (!Object.hasOwn(loaders, path) || params.has('simple')) {
    if (launch) return { plan: parseProduction({ estilo: 'lancamento' }), files: new Map() }

    return
  }
  const data = await loaders[path]()
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))

  return openProject(new File([bytes], `${name}.zip`))
}

export const project = await fixture()
