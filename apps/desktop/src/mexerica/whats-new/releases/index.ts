import type { ReleaseNews } from '../news.ts'

type Loader = () => Promise<{ default: unknown }>

// One line per version (docs/releases/README.md). Each is its own chunk, inside the app.
const loaders: Record<string, Loader> = {
  '0.185.0': () => import('./0.185.0.json'),
  '0.186.0': () => import('./0.186.0.json'),
  '0.186.1': () => import('./0.186.1.json'),
  '0.187.1': () => import('./0.187.1.json'),
  '0.187.2': () => import('./0.187.2.json'),
  '0.188.0': () => import('./0.188.0.json'),
  '0.188.1': () => import('./0.188.1.json'),
}

export const NEWS_VERSIONS = Object.keys(loaders)

/** `scripts/release-news.ts` checks the shape of every file before a build. */
export const loadReleaseNews = async (version: string) =>
  (await loaders[version]()).default as ReleaseNews
