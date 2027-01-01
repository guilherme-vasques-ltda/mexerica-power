export const URL = globalThis.URL
export const URLSearchParams = globalThis.URLSearchParams
export const fileURLToPath = (url: string | URL) => new globalThis.URL(url).pathname
export const pathToFileURL = (path: string) => new globalThis.URL(`file://${path}`)
export default { URL, URLSearchParams, fileURLToPath, pathToFileURL }
