import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'

import type { FileHandle } from 'node:fs/promises'

const upstream = {
  rg: {
    repository: 'BurntSushi/ripgrep',
    version: '16.0.0',
    tag: '16.0.0',
    licenses: ['COPYING', 'LICENSE-MIT', 'UNLICENSE'],
  },
  fd: {
    repository: 'sharkdp/fd',
    version: '10.5.2',
    tag: 'v10.5.2',
    licenses: ['LICENSE-MIT', 'LICENSE-APACHE'],
  },
} as const

function asset(
  tool: keyof typeof upstream,
  triple: string,
  archiveSha256: string,
  sha256: string,
  size: number,
) {
  const source = upstream[tool]
  const windows = triple.includes('-windows-')
  const folder = `${tool === 'rg' ? 'ripgrep' : 'fd'}-${source.tag}-${triple}`
  const archive = `${folder}${windows ? '.zip' : '.tar.gz'}`

  return {
    tool,
    version: source.version,
    licenses: source.licenses,
    file: windows ? `${tool}.exe` : tool,
    folder,
    archive,
    url: `https://github.com/${source.repository}/releases/download/${source.tag}/${archive}`,
    archiveSha256,
    sha256,
    size,
  } as const
}

export const searchAssets = {
  'darwin-arm64': [
    asset(
      'rg',
      'aarch64-apple-darwin',
      '5a145656d5067144001bfce6648767fd3254599aa736f1ffdb7fb907760b8ca1',
      'de3a7aa933fb5f2ddfcbf6043b4276fe59d0df08bc91d9003e64050e834e4b24',
      3833536,
    ),
    asset(
      'fd',
      'aarch64-apple-darwin',
      '81bf98a16d3d7230e4a9123fcede243d71ea31a577113476ed43f1cdf4773162',
      'e913dd665759feeb4572896c87b8052e6d55989e35a412c1dd9ce60e1e0e5791',
      3003760,
    ),
  ],
  'darwin-x64': [
    asset(
      'rg',
      'x86_64-apple-darwin',
      'aa9183b0e0bfac03c5818895ad18b75001c402d230063898abfe5a58cd413caa',
      'dabb6baa856f1c84690d87485618f536d13412fab097057390cce46988832cb4',
      4223912,
    ),
    asset(
      'fd',
      'x86_64-apple-darwin',
      '0f02e6000a8c896cd254cf4dccc7da1e604e77a32c6783609eed5e4cb07785e3',
      '3060edfa6cc9e2c240e96b2d766ef8050d9b56e1325a32fe41991614dd5ced20',
      3252896,
    ),
  ],
  'linux-arm64': [
    asset(
      'rg',
      'aarch64-unknown-linux-musl',
      '374f1886be881e8e8683d7107278f7af1b6017fda75eb97de71f5783f42b0110',
      'f2d163ba909715818890c754b4faef6cff0d67025b503577a4700f8177b8dc12',
      4371944,
    ),
    asset(
      'fd',
      'aarch64-unknown-linux-musl',
      '63ea52cb31586e6d98efa2f06d73d542f16c7d0c4af0f07b579aaf9714cf907a',
      '3f27a82f32ccbaef516abca257bc026ea5011ff4f25e2c20a31318be5e0f0dd7',
      3519888,
    ),
  ],
  'linux-x64': [
    asset(
      'rg',
      'x86_64-unknown-linux-musl',
      '54268ab4643c00a290a29b0086066d64b3f56236dd805ec64629a86f9bd29fd0',
      'a60f4ad2206cb0234c077d9789231fd8a0f9895ff2e2dbbb3d2c944dc14b2613',
      5220648,
    ),
    asset(
      'fd',
      'x86_64-unknown-linux-musl',
      '7e2d07fa2b8807642aaec67b7e2972a9fbe4db26fcb340a7372392db42b26694',
      'bd664fa3c5c4919234adf2b489c4b7ec47282e8e926c012e3f67112cf9f8c182',
      4237440,
    ),
  ],
  'win32-arm64': [
    asset(
      'rg',
      'aarch64-pc-windows-msvc',
      '3302ede09745d33ca2b287bf3c6434c54cb35c3b408a7d3a265939961add5a1a',
      'ce4647f65e8b7470eff4915df928d4a1760b5f6ed0a35e24d3b1e28b5db61eb9',
      3816448,
    ),
    asset(
      'fd',
      'aarch64-pc-windows-msvc',
      '0ee570ad513e6e1909642dbd79bf7177cf3457652e912c27726582c0f49df86e',
      '8e5732b4e5c435074840c9c947d5c12c8286df968a062761f5de1cdecb697675',
      3481088,
    ),
  ],
  'win32-x64': [
    asset(
      'rg',
      'x86_64-pc-windows-msvc',
      'f418ae83e63046a94a7b5f3a44bf3a169f66e689164856ecee02547131c73931',
      'a140ac0ec5346e6aa59e13bdb09f001237632bafcede54c13b885e08efcecf64',
      4074496,
    ),
    asset(
      'fd',
      'x86_64-pc-windows-msvc',
      '7edac75ef96b7e9a01ebb251a21ee86ea365a09adcfb865f1ec3346a906153b6',
      '2fe8ed92c57e0d1b3a84b66cf69ec8fac15330d0012147a64b4be521bbddfa83',
      4163584,
    ),
  ],
} as const

export const searchBundleFolder = 'search-binaries'

export function searchTarget(platform: string, arch: string) {
  const target = `${platform}-${arch}`

  if (!Object.hasOwn(searchAssets, target)) throw new Error('Unsupported search target')

  return searchAssets[target as keyof typeof searchAssets]
}

async function checkDirectory(directory: string) {
  if (!(await lstat(directory)).isDirectory() || (await realpath(directory)) !== directory)
    throw new Error('Invalid search directory')
}

async function binaryDigest(file: FileHandle, size: number) {
  const bytes = Buffer.alloc(size + 1)
  let offset = 0

  while (offset < bytes.length) {
    const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)

    if (bytesRead === 0) break
    offset += bytesRead
  }
  if (offset !== size) return null

  return createHash('sha256').update(bytes.subarray(0, size)).digest('hex')
}

async function checkBinary(filename: string, spec: ReturnType<typeof asset>) {
  const before = await lstat(filename)

  if (!before.isFile() || before.size !== spec.size)
    throw new Error(`Invalid search binary: ${spec.file}`)

  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const file = await open(filename, flags)

  try {
    const stat = await file.stat()

    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size !== spec.size
    )
      throw new Error(`Invalid search binary: ${spec.file}`)
    if (process.platform !== 'win32' && !(stat.mode & 0o111))
      throw new Error(`Search binary is not executable: ${spec.file}`)

    if ((await binaryDigest(file, spec.size)) !== spec.sha256)
      throw new Error(`Invalid search binary digest: ${spec.file}`)

    const after = await lstat(filename)

    if (
      !after.isFile() ||
      after.dev !== stat.dev ||
      after.ino !== stat.ino ||
      after.ctimeMs !== stat.ctimeMs
    )
      throw new Error(`Search binary changed during verification: ${spec.file}`)
  } finally {
    await file.close()
  }
}

/** Verify both binaries under trusted package resources. Do not execute them. */
export async function verifySearchBinaries(
  directory: string,
  platform: string = process.platform,
  arch: string = process.arch,
) {
  const [rg, fd] = searchTarget(platform, arch)
  const bundle = path.join(await realpath(directory), searchBundleFolder)
  const target = path.join(bundle, `${platform}-${arch}`)

  await checkDirectory(bundle)
  await checkDirectory(target)

  const paths = { rg: path.join(target, rg.file), fd: path.join(target, fd.file) }

  await checkBinary(paths.rg, rg)
  await checkBinary(paths.fd, fd)
  await checkDirectory(target)

  return paths
}
