import { storageSnapshot } from './test-fixtures/projects/storage-snapshot.ts'
import config from './vite.projects-preview.config.mjs'

export default async function storagePreview() {
  return { ...config, define: { __STORAGE_PREVIEW__: JSON.stringify(await storageSnapshot()) } }
}
