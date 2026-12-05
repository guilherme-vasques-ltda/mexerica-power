// Files an agent could run from a skill. They are shown to the person before an
// install or an update; nothing in a pack runs when it is installed.

const SCRIPT_EXTENSIONS = new Set(
  (
    'sh bash zsh fish ksh command ps1 psm1 bat cmd vbs py pyw rb pl php lua r js mjs cjs ts mts cts ' +
    'jsx tsx go swift jar exe dll so dylib bin msi deb rpm appimage apk wasm'
  ).split(' '),
)

const extension = (path: string) => {
  const name = path.split('/').at(-1) ?? ''
  const dot = name.lastIndexOf('.')

  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

const startsWith = (data: Uint8Array, bytes: number[]) =>
  data.byteLength >= bytes.length && bytes.every((byte, i) => data[i] === byte)

const MAGIC = [
  [0x23, 0x21], // #!
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0x4d, 0x5a], // MZ (Windows)
  [0xcf, 0xfa, 0xed, 0xfe], // Mach-O 64
  [0xce, 0xfa, 0xed, 0xfe], // Mach-O 32
  [0xca, 0xfe, 0xba, 0xbe], // Mach-O universal, Java class
  [0x00, 0x61, 0x73, 0x6d], // WebAssembly
]

/** A script or binary by its name or its first bytes. */
export function isExecutableFile(path: string, data: Uint8Array): boolean {
  return SCRIPT_EXTENSIONS.has(extension(path)) || MAGIC.some((magic) => startsWith(data, magic))
}

/** Executable files among `paths`, which are relative to `folder` inside `files`. */
export function executablesAmong(
  files: Map<string, Uint8Array>,
  folder: string,
  paths: Iterable<string>,
): string[] {
  const prefix = folder ? `${folder}/` : ''

  return [...paths]
    .filter((path) => {
      const data = files.get(prefix + path)

      return data !== undefined && isExecutableFile(path, data)
    })
    .sort((a, b) => a.localeCompare(b))
}

/** Every executable file in a skill folder, relative to it. */
export function executablesIn(files: Map<string, Uint8Array>, folder: string): string[] {
  const prefix = folder ? `${folder}/` : ''

  return executablesAmong(
    files,
    folder,
    [...files.keys()]
      .filter((path) => path.startsWith(prefix))
      .map((path) => path.slice(prefix.length)),
  )
}
