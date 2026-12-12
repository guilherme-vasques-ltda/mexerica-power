#!/usr/bin/env node
// Envia um AAB assinado a faixa interna da Play (conta de servico so pelo nome da variavel).
// Uso: enviar-play.mjs --check | --enviar <arquivo.aab> [--notas "..."]
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const PACKAGE = 'computer.mexerica.android'
const TRACK = 'internal'
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3'
const UPLOAD = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3'

function serviceAccount() {
  const raw = process.env.MEXERICA_GOOGLE_PLAY_SERVICE_ACCOUNT_JSON

  if (!raw) throw new Error('Falta a variavel MEXERICA_GOOGLE_PLAY_SERVICE_ACCOUNT_JSON')
  const json = JSON.parse(raw)

  if (!json.client_email || !json.private_key)
    throw new Error('JSON da conta de servico incompleto')

  return json
}

const b64url = (v) => Buffer.from(v).toString('base64url')

async function accessToken() {
  const { client_email, private_key } = serviceAccount()
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({
      iss: client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )}`
  const signer = createSign('RSA-SHA256')

  signer.update(unsigned)
  const assertion = `${unsigned}.${signer.sign(private_key).toString('base64url')}`
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  const body = await res.json().catch(() => ({}))

  if (!res.ok || !body.access_token) {
    throw new Error(
      `Token da conta de servico recusado (HTTP ${res.status}): ${body.error_description ?? body.error ?? ''}`,
    )
  }

  return body.access_token
}

let token = ''

async function api(path, init = {}) {
  const res = await fetch(`${API}/applications/${PACKAGE}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const text = await res.text()
  const body = text ? JSON.parse(text) : {}

  if (!res.ok) {
    const err = body.error ?? {}
    const detail = (err.details ?? [])
      .map((d) => d.errorMessage ?? d.reason ?? '')
      .filter(Boolean)
      .join('; ')

    const suffix = detail ? ` (${detail})` : ''

    throw new Error(
      `Play API ${init.method ?? 'GET'} ${path.split('?')[0]} HTTP ${res.status}: ${err.message ?? ''}${suffix}`,
    )
  }

  return body
}

async function aabVersionCode(bytes) {
  // Best effort: o chamador pode passar --version-code; sem ele, procuramos o
  // inteiro no manifesto binario decodificado como texto.
  const text = bytes.toString('latin1')
  const match = text.match(/versionCode\D*(\d{4,})/)

  return match ? Number(match[1]) : null
}

async function uploadBundle(editId, bytes) {
  const init = await fetch(
    `${UPLOAD}/applications/${PACKAGE}/edits/${editId}/bundles?uploadType=resumable`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-upload-content-type': 'application/octet-stream',
        'x-upload-content-length': String(bytes.length),
      },
      body: '{}',
    },
  )
  const location = init.headers.get('location')

  if (!init.ok || !location) throw new Error(`Inicio do upload recusado (HTTP ${init.status})`)
  const put = await fetch(location, {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) },
    body: bytes,
  })
  const body = await put.json().catch(() => ({}))

  if (!put.ok)
    throw new Error(`Upload do AAB recusado (HTTP ${put.status}): ${body.error?.message ?? ''}`)

  return body.versionCode
}

function printTrack(track) {
  const releases = track.releases ?? []

  if (!releases.length) {
    console.log(`faixa ${TRACK}: nenhuma release`)

    return
  }
  for (const r of releases) {
    console.log(
      `faixa ${TRACK}: versao ${r.versionCodes?.join(',')} status=${r.status} nome=${r.name ?? '-'}`,
    )
  }
}

async function main() {
  const args = process.argv.slice(2)
  const mode = args[0]
  const file = mode === '--enviar' ? args[1] : null
  const flag = (name) => {
    const i = args.indexOf(name)

    return i >= 0 ? args[i + 1] : null
  }
  const notes = flag('--notas') ?? 'Barra nova, Sessões de bots, busca e agenda'
  const versionCodeArg = flag('--version-code')

  token = await accessToken()
  const edit = await api('/edits', { method: 'POST', body: '{}' })
  const editId = edit.id

  try {
    const track = await api(`/edits/${editId}/tracks/${TRACK}`)

    printTrack(track)
    const released = new Set(
      (track.releases ?? []).flatMap((r) => (r.versionCodes ?? []).map(Number)),
    )

    if (mode === '--check') {
      const bundles = await api(`/edits/${editId}/bundles`).catch(() => ({ bundles: [] }))

      for (const b of bundles.bundles ?? [])
        console.log(`bundle conhecido: versionCode=${b.versionCode}`)
      console.log('(nada foi alterado)')

      return
    }
    if (mode !== '--enviar' || !file)
      throw new Error('Uso: --check ou --enviar <arquivo.aab> [--notas "..."] [--version-code N]')

    const bytes = readFileSync(file)
    const versionCode = versionCodeArg ? Number(versionCodeArg) : await aabVersionCode(bytes)

    if (!versionCode) throw new Error('Nao consegui ler o versionCode do AAB; passe --version-code')

    if (released.has(versionCode)) {
      console.log(`versionCode ${versionCode} ja esta na faixa ${TRACK}; nada enviado`)

      return
    }

    const bundles = await api(`/edits/${editId}/bundles`).catch(() => ({ bundles: [] }))
    const known = (bundles.bundles ?? []).some((b) => Number(b.versionCode) === versionCode)

    if (!known) {
      const uploaded = await uploadBundle(editId, bytes)

      console.log(`AAB enviado: versionCode=${uploaded}`)
      if (Number(uploaded) !== versionCode)
        throw new Error(`Play devolveu versionCode ${uploaded}, esperado ${versionCode}`)
    } else {
      console.log(`bundle ${versionCode} ja existia; publicando sem reenviar`)
    }

    await api(`/edits/${editId}/tracks/${TRACK}`, {
      method: 'PATCH',
      body: JSON.stringify({
        releases: [
          {
            name: String(versionCode),
            versionCodes: [versionCode],
            status: 'completed',
            releaseNotes: [{ language: 'pt-BR', text: notes }],
          },
        ],
      }),
    })
    await api(`/edits/${editId}:validate`, { method: 'POST', body: '{}' })
    await api(`/edits/${editId}:commit`, { method: 'POST', body: '{}' })
    console.log(`commit ok: faixa ${TRACK} com versionCode ${versionCode} (status completed)`)

    const verify = await api('/edits', { method: 'POST', body: '{}' }).catch(() => null)

    if (verify) {
      const after = await api(`/edits/${verify.id}/tracks/${TRACK}`).catch(() => null)

      if (after) printTrack(after)
      await api(`/edits/${verify.id}`, { method: 'DELETE' }).catch(() => {})
    }
  } finally {
    await api(`/edits/${editId}`, { method: 'DELETE' }).catch(() => {})
  }
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
