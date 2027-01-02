import { spawnSync } from 'node:child_process'
import {
  constants,
  createDecipheriv,
  createHash,
  generateKeyPairSync,
  privateDecrypt,
} from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as sleep } from 'node:timers/promises'

const candidate = '55f06fd1da944a978a2fd6ae00b4025efd0699f4'
const archiveDigest = '878e3d5bf27cfffde9eadc39c2fb848f08c7de54e2e36dcae7289896abaa099e'
const installerDigest = '02a1555c4513e2ac76102af970c3498b9f02737972f0e4078ca45b78919ecd2e'
const installerName = 'Mexerica-Windows-x64.exe'

export function openChoiceOffer(message, privateKey, pins) {
  const [wrapped, iv, tag, encrypted] = message
    .split('.')
    .map((part) => Buffer.from(part, 'base64url'))
  const key = privateDecrypt(
    { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    wrapped,
  )
  const cipher = createDecipheriv('aes-256-gcm', key, iv)
  cipher.setAuthTag(tag)
  const data = JSON.parse(Buffer.concat([cipher.update(encrypted), cipher.final()]))
  const url = new URL(data.url)
  if (
    data.head !== pins.head ||
    data.archive !== pins.archive ||
    data.installer !== pins.installer ||
    !/^[a-f0-9]{48}$/u.test(data.ready) ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !(
      /^[a-z0-9-]+\.blob\.core\.windows\.net$/u.test(url.hostname) ||
      url.hostname === 'objects.githubusercontent.com'
    )
  )
    throw new Error('Offer does not match the approved package')
  return data
}

async function offer(board) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const mine = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  const posted = await fetch(board, {
    method: 'POST',
    body: 'k ' + mine,
    signal: AbortSignal.timeout(10_000),
  })
  if (!posted.ok) throw new Error('Could not request the package')
  for (const expires = Date.now() + 240_000; Date.now() < expires; await sleep(3000)) {
    const body = await fetch(`${board}/json?poll=1&since=6m`, {
      signal: AbortSignal.timeout(10_000),
    })
      .then((res) => res.text())
      .catch(() => '')
    for (const line of body.trim().split('\n')) {
      try {
        const { message } = JSON.parse(line)
        if (!message?.startsWith('i ')) continue
        return openChoiceOffer(message.slice(2), privateKey, {
          head: candidate,
          archive: archiveDigest,
          installer: installerDigest,
        })
      } catch {}
    }
  }
  throw new Error('No verified package offer')
}

async function sha(file) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export async function installChoice(out) {
  if (
    process.platform !== 'win32' ||
    !/^[a-f0-9]{40}$/u.test(process.env.GITHUB_SHA ?? '') ||
    !/^[a-f0-9]{64}$/u.test(archiveDigest) ||
    !/^[a-f0-9]{64}$/u.test(installerDigest)
  )
    throw new Error('Use the disposable Windows run')
  const board = 'https://ntfy.sh/desktop-proof-package-' + process.env.GITHUB_SHA
  const data = await offer(board)
  const archive = path.join(out, 'package.zip')
  const exe = path.join(out, installerName)
  const payload = await fetch(data.url, { redirect: 'error', signal: AbortSignal.timeout(210_000) })
  if (!payload.ok || !payload.body) throw new Error('Could not download the package')
  await pipeline(Readable.fromWeb(payload.body), fs.createWriteStream(archive, { flags: 'wx' }))
  if ((await sha(archive)) !== archiveDigest) throw new Error('Incorrect package archive')
  const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe')
  const contents = spawnSync(tar, ['-tf', archive], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  })
  if (contents.status !== 0 || contents.stdout.trim() !== installerName)
    throw new Error('Package archive has unexpected files')
  if (
    spawnSync(tar, ['-xf', archive, '-C', out], { timeout: 45_000, windowsHide: true }).status !==
      0 ||
    !fs.lstatSync(exe).isFile() ||
    (await sha(exe)) !== installerDigest
  )
    throw new Error('Incorrect installer contents')
  if (spawnSync(exe, ['/S'], { stdio: 'ignore', timeout: 120_000, windowsHide: true }).status !== 0)
    throw new Error('Could not install the candidate')
  const installed = path.join(process.env.LOCALAPPDATA, 'Programs', 'Mexerica', 'Mexerica.exe')
  if (!fs.existsSync(installed)) throw new Error('Installed app is missing')
  fs.unlinkSync(archive)
  fs.unlinkSync(exe)
  const ack = await fetch(board, {
    method: 'POST',
    body: 'ready ' + data.ready,
    signal: AbortSignal.timeout(10_000),
  })
  if (!ack.ok) throw new Error('Could not announce installation')
  return { installed, head: data.head }
}
