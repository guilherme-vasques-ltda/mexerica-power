// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { net, protocol } from 'electron'

import { isDev } from './env.ts'
import { skybergaEnabled } from './mexerica/skyberga/entry.ts'
import { SKYBERGA_CROP_PROTOCOL } from './mexerica/skyberga/settings-ipc.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export type ResolvedAppAsset = { ok: true; filePath: string } | { ok: false; status: 400 | 403 }
export type ResolvedRealAppAsset =
  { ok: true; filePath: string } | { ok: false; status: 400 | 403 | 404 }

export function resolveAppAssetPath(distRoot: string, rawUrl: string): ResolvedAppAsset {
  let url: URL

  try {
    url = new URL(rawUrl)
  } catch {
    return { ok: false, status: 400 }
  }

  if (url.protocol !== 'app:') return { ok: false, status: 400 }

  let decodedPath: string

  try {
    decodedPath = decodeURIComponent(url.pathname)
  } catch {
    return { ok: false, status: 400 }
  }

  if (decodedPath.includes('\0')) return { ok: false, status: 403 }

  const normalizedPath = decodedPath.replace(/\\/g, '/')
  const reqPath = normalizedPath === '/' || normalizedPath === '' ? '/index.html' : normalizedPath
  const root = path.resolve(distRoot)
  const rootPrefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  const candidate = path.resolve(root, `.${reqPath}`)
  const target = candidate === root ? path.join(root, 'index.html') : candidate

  if (!target.startsWith(rootPrefix)) {
    return { ok: false, status: 403 }
  }

  return { ok: true, filePath: target }
}

export async function resolveRealAppAssetPath(
  distRoot: string,
  rawUrl: string,
): Promise<ResolvedRealAppAsset> {
  const resolved = resolveAppAssetPath(distRoot, rawUrl)

  if (!resolved.ok) return resolved

  let realRoot: string
  let realTarget: string

  try {
    realRoot = await fs.realpath(distRoot)
    realTarget = await fs.realpath(resolved.filePath)
  } catch {
    return { ok: false, status: 404 }
  }

  const realRootPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`

  if (!realTarget.startsWith(realRootPrefix)) {
    return { ok: false, status: 403 }
  }

  try {
    const stat = await fs.stat(realTarget)

    if (stat.isDirectory()) return { ok: false, status: 404 }
  } catch {
    return { ok: false, status: 404 }
  }

  return { ok: true, filePath: realTarget }
}

export function registerAppScheme(enabled = skybergaEnabled()) {
  protocol.registerSchemesAsPrivileged([
    ...(enabled ? [SKYBERGA_CROP_PROTOCOL] : []),
    {
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        // Keep compiled scripts between launches, as Chromium does for http(s);
        // without it every launch recompiles the whole renderer bundle.
        codeCache: true,
      },
    },
  ])
}

export function registerAppProtocolHandler(distRoot = path.resolve(__dirname, '..', 'dist')) {
  if (isDev) return

  serveAppAssets(protocol, distRoot)
}

// The isolated panel has its own partition and never inherits the default session.
export function serveAppAssets(
  target: Pick<typeof protocol, 'handle'>,
  distRoot = path.resolve(__dirname, '..', 'dist'),
) {
  target.handle('app', async (req) => {
    const resolved = await resolveRealAppAssetPath(distRoot, req.url)

    if (!resolved.ok) {
      let body = 'bad request'

      if (resolved.status === 403) body = 'forbidden'
      else if (resolved.status === 404) body = `not found: ${req.url}`

      return new Response(body, { status: resolved.status })
    }
    try {
      return await net.fetch(pathToFileURL(resolved.filePath).href)
    } catch (e) {
      console.error('[protocol]', req.url, e)

      return new Response(`not found: ${req.url}`, { status: 404 })
    }
  })
}
