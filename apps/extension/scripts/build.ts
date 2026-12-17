// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const extRoot = resolve(here, '..')
const repoRoot = resolve(extRoot, '../..')
const staticDir = join(extRoot, 'static')
const distDir = join(extRoot, 'dist')
const iconsDir = join(distDir, 'icons')
const makeZip = process.argv.includes('--zip')

rmSync(distDir, { recursive: true, force: true })
mkdirSync(iconsDir, { recursive: true })

const entrypoints = [
  join(extRoot, 'src/background.ts'),
  join(extRoot, 'src/panel.ts'),
  join(extRoot, 'src/options.ts'),
  join(extRoot, 'src/onboarding.ts'),
  join(extRoot, 'src/mic.ts'),
]

const build = await Bun.build({
  entrypoints,
  outdir: distDir,
  target: 'browser',
  format: 'esm',
  minify: makeZip,
  sourcemap: makeZip ? 'none' : 'inline',
})

if (!build.success) {
  for (const log of build.logs) console.error(log)
  process.exit(1)
}

// Content script registered dynamically on x.com/twitter.com must be a standalone classic script.
const contentBuild = await Bun.build({
  entrypoints: [join(extRoot, 'src/content/x-mentions-content.ts')],
  outdir: distDir,
  target: 'browser',
  format: 'iife',
  minify: makeZip,
  sourcemap: makeZip ? 'none' : 'inline',
})

if (!contentBuild.success) {
  for (const log of contentBuild.logs) console.error(log)
  process.exit(1)
}

cpSync(staticDir, distDir, { recursive: true })

const manifestPath = join(distDir, 'manifest.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>

if (makeZip) {
  // Chrome Web Store rejects manifests with a pinned unpacked `key`.
  delete manifest.key
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

// Extract exact 16, 32, 48, 128 PNG icons from official brand/assets/logo assets.
function extractPngFromIco(icoPath: string, size: number): Uint8Array | null {
  if (!existsSync(icoPath)) return null
  const buf = readFileSync(icoPath)
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const count = view.getUint16(4, true)

  for (let i = 0; i < count; i++) {
    const entryOffset = 6 + i * 16
    const w = view.getUint8(entryOffset) || 256
    const h = view.getUint8(entryOffset + 1) || 256
    const bytes = view.getUint32(entryOffset + 8, true)
    const offset = view.getUint32(entryOffset + 12, true)

    if (w === size && h === size && buf[offset] === 0x89 && buf[offset + 1] === 0x50) {
      return new Uint8Array(buf.subarray(offset, offset + bytes))
    }
  }

  return null
}

const icoPath = join(repoRoot, 'brand/assets/logo/05-icone-app/windows/mexerica.ico')
const iconSources: Record<string, { size: number; files: string[] }> = {
  'icon-16.png': {
    size: 16,
    files: [
      join(repoRoot, 'brand/assets/logo/06-web-e-redes/favicon-16.png'),
      join(repoRoot, 'brand/assets/logo/05-icone-app/macos/icone-macos-16.png'),
    ],
  },
  'icon-32.png': {
    size: 32,
    files: [
      join(repoRoot, 'brand/assets/logo/06-web-e-redes/favicon-32.png'),
      join(repoRoot, 'brand/assets/logo/05-icone-app/macos/icone-macos-32.png'),
    ],
  },
  'icon-48.png': {
    size: 48,
    files: [],
  },
  'icon-128.png': {
    size: 128,
    files: [join(repoRoot, 'brand/assets/logo/05-icone-app/macos/icone-macos-128.png')],
  },
}

for (const [name, spec] of Object.entries(iconSources)) {
  const src = spec.files.find((p) => existsSync(p))

  if (src) {
    cpSync(src, join(iconsDir, name))
    continue
  }
  const extracted = extractPngFromIco(icoPath, spec.size)

  if (!extracted) {
    console.error(`Missing brand icon source for ${name} (${spec.size}x${spec.size})`)
    process.exit(1)
  }
  writeFileSync(join(iconsDir, name), extracted)
}

// Copy official Mexerica vector lockups and mascot for onboarding, login, and panel headers.
const brandDir = join(distDir, 'brand')

mkdirSync(brandDir, { recursive: true })
const brandAssets: Record<string, string> = {
  'logo-light.svg': join(repoRoot, 'brand/assets/logo/02-logo-plana/svg/mexerica-logo-claro.svg'),
  'logo-dark.svg': join(repoRoot, 'brand/assets/logo/02-logo-plana/svg/mexerica-logo-escuro.svg'),
  'mascote.png': join(repoRoot, 'brand/assets/logo/04-mascote/mexerica-mascote-256.png'),
}

for (const [targetName, srcPath] of Object.entries(brandAssets)) {
  if (!existsSync(srcPath)) {
    console.error(`Missing brand asset: ${srcPath}`)
    process.exit(1)
  }
  cpSync(srcPath, join(brandDir, targetName))
}

// Bundle crisp 128px WebP faces for Berga and all 22 Mexeriquinhas (~176 KB total).
const mexCatalog = JSON.parse(
  readFileSync(join(repoRoot, 'packages/mexeriquinhas/src/catalog.json'), 'utf8'),
) as { arts: string[] }
const mexOutDir = join(brandDir, 'mexeriquinhas')

mkdirSync(mexOutDir, { recursive: true })
for (const art of mexCatalog.arts) {
  const srcPath = join(repoRoot, 'brand/assets/mexeriquinhas', art, '128/livre-1.webp')

  if (!existsSync(srcPath)) {
    console.error(`Missing Mexeriquinha art asset: ${srcPath}`)
    process.exit(1)
  }
  cpSync(srcPath, join(mexOutDir, `${art}.webp`))
}

if (makeZip) {
  const version = typeof manifest.version === 'string' ? manifest.version : '1.0.0'
  const zipPath = join(extRoot, `mexerica-chrome-extension-${version}.zip`)

  rmSync(zipPath, { force: true })
  const zipResult = spawnSync(
    'python3',
    [
      '-c',
      `import os, zipfile, sys
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            full = os.path.join(root, f)
            zf.write(full, os.path.relpath(full, src))
`,
      distDir,
      zipPath,
    ],
    { stdio: 'inherit' },
  )

  if (zipResult.status !== 0) process.exit(zipResult.status ?? 1)
  console.log(`Built Chrome Web Store package: ${zipPath}`)
} else {
  console.log(`Built unpacked extension in: ${distDir}`)
}
