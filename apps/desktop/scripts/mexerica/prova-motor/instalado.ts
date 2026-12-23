// The installed app, signed in to a server that lives only here, on loopback. It answers no account
// question; it takes the device tunnel and opens on it the same streams the real server opens.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Socket } from 'node:net'
import path from 'node:path'

type Mensagem = { t: string; id?: string; result?: { isError?: boolean; content: { text?: string }[]; structuredContent?: Record<string, unknown> } }
type Quadro = { t: string; s?: string; d?: string; status?: Record<string, unknown>; reason?: string }

const texto = (dado: string) => {
  const corpo = Buffer.from(dado)
  const n = corpo.length
  const topo =
    n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.alloc(10)

  if (n >= 65536) {
    topo[0] = 0x81
    topo[1] = 127
    topo.writeBigUInt64BE(BigInt(n), 2)
  }

  return Buffer.concat([topo, corpo])
}

/** Reads client frames, whole messages only; control frames are answered or dropped. */
function leitorDeQuadros(socket: Socket, aoTexto: (dado: string) => void) {
  let guardado = Buffer.alloc(0)
  let partes: Buffer[] = []

  socket.on('data', (pedaco: Buffer) => {
    guardado = Buffer.concat([guardado, pedaco])
    for (;;) {
      if (guardado.length < 2) return
      let n = guardado[1]! & 127
      let i = 2

      if (n === 126) {
        if (guardado.length < 4) return
        n = guardado.readUInt16BE(2)
        i = 4
      } else if (n === 127) {
        if (guardado.length < 10) return
        n = Number(guardado.readBigUInt64BE(2))
        i = 10
      }
      if (guardado.length < i + 4 + n) return
      const mascara = guardado.subarray(i, i + 4)
      const corpo = Buffer.from(guardado.subarray(i + 4, i + 4 + n))

      for (let k = 0; k < n; k += 1) corpo[k]! ^= mascara[k % 4]!
      const tipo = guardado[0]! & 15
      const fim = (guardado[0]! & 128) !== 0

      guardado = guardado.subarray(i + 4 + n)
      if (tipo === 8) return void socket.end()
      if (tipo === 9) socket.write(Buffer.concat([Buffer.from([0x8a, corpo.length]), corpo]))
      if (tipo > 2) continue
      partes.push(corpo)
      if (!fim) continue
      const inteiro = Buffer.concat(partes)

      partes = []
      if (tipo !== 2) aoTexto(inteiro.toString('utf8'))
    }
  })
}

export type Instalado = {
  status: () => Record<string, unknown> | undefined
  /** One call on its own stream, as the server makes it. */
  pedir: (purpose: 'cua' | 'browser', call: Record<string, unknown>) => Promise<NonNullable<Mensagem['result']>>
  fechar: () => void
}

export async function abrirInstalado(programa: string, argumentos: string[], pasta: string): Promise<Instalado> {
  const casa = path.join(pasta, 'conta')
  const pedidos = new Set<string>()
  const abertos = new Map<string, (quadro: Quadro) => void>()
  let tunel: Socket | undefined
  let status: Record<string, unknown> | undefined
  let vez = 0
  const servidor = createServer((req, res) => {
    pedidos.add(`${req.method} ${req.url?.split('?')[0]}`)
    if (req.url?.startsWith('/agent/devices') && req.method === 'PUT')
      return void res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    const caminho = req.url?.split('?')[0] ?? ''
    const eu = { id: 'prova-1', name: 'Prova', username: 'prova', email: 'prova@example.invalid' }
    const equipe = { id: 't1', name: 'Prova', slug: 'prova', ownerId: 'prova-1', role: 'owner', createdAt: '2026-01-01T00:00:00.000Z' }
    const respostas: Record<string, unknown> = { '/auth/me': eu, '/teams': { teams: [equipe] } }

    if (req.method === 'GET' && respostas[caminho])
      return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(respostas[caminho]))
    if (caminho === '/auth/legal-consent') return void res.writeHead(404).end()
    res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":{"code":"proof","message":"proof"}}')
  })

  servidor.on('upgrade', (req, socket: Socket) => {
    pedidos.add(`WS ${req.url}`)
    if (!req.url?.includes('/runtime-tunnel')) return void socket.end('HTTP/1.1 503 Unavailable\r\n\r\n')
    const aceite = createHash('sha1')
      .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64')

    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\n\r\n`)
    tunel = socket
    const pulso = setInterval(() => socket.write(texto('{"t":"ping","every":5000}')), 5000)

    socket.on('error', () => {})
    socket.on('close', () => clearInterval(pulso))
    leitorDeQuadros(socket, (dado) => {
      const quadro = JSON.parse(dado) as Quadro

      if (quadro.t === 'status') status = quadro.status
      if (quadro.s) abertos.get(quadro.s)?.(quadro)
    })
  })
  await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  const { port } = servidor.address() as { port: number }
  const api = `http://127.0.0.1:${port}`

  mkdirSync(casa, { recursive: true })
  writeFileSync(
    path.join(casa, 'desktop.yaml'),
    `token: proof-token\napi: ${api}\nuser: Prova\nusername: prova\nuserInfo:\n  id: prova-1\n  name: Prova\n  username: prova\n  email: prova@example.invalid\n`,
    { mode: 0o600 },
  )
  const registro = path.join(pasta, 'app-instalado.log')
  const saida = openSync(registro, 'w')
  const app = spawn(programa, argumentos, {
    env: { ...process.env, MEXERICA_API_URL: api, NUPHOS_CLI_CONFIG: path.join(casa, 'cli.yaml'), ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', saida, saida],
  })
  const fechar = () => {
    app.kill()
    tunel?.destroy()
    servidor.close()
    writeFileSync(path.join(pasta, 'pedidos.txt'), [...pedidos].join('\n'))
  }
  const prazo = Date.now() + 120_000

  closeSync(saida)
  while (!status) {
    if (Date.now() > prazo || app.exitCode !== null) {
      fechar()
      throw new Error(`no tunnel (exit ${String(app.exitCode)}) ${[...pedidos].join(', ')}\n${readFileSync(registro, 'utf8').slice(-3000)}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  return {
    status: () => status,
    fechar,
    pedir: (purpose, call) =>
      new Promise((resolve, reject) => {
        const s = `p${++vez}`
        const enviar = (quadro: Quadro) => tunel?.write(texto(JSON.stringify(quadro)))
        const acabar = () => {
          clearTimeout(limite)
          abertos.delete(s)
        }
        const limite = setTimeout(() => {
          acabar()
          reject(new Error(`no answer in 90 s: ${JSON.stringify(call).slice(0, 200)}`))
        }, 90_000)

        abertos.set(s, (quadro) => {
          if (quadro.t === 'close') {
            acabar()
            reject(new Error(`closed: ${quadro.reason ?? ''}`))
          }
          if (quadro.t !== 'data' || !quadro.d) return
          const mensagem = JSON.parse(quadro.d) as Mensagem

          if (mensagem.t === 'elicit') enviar({ t: 'data', s, d: JSON.stringify({ t: 'elicit-reply', id: mensagem.id, accept: false }) })
          if (mensagem.t !== 'result' || !mensagem.result) return
          acabar()
          resolve(mensagem.result)
        })
        enviar({ t: 'open', s, purpose } as Quadro)
        enviar({ t: 'data', s, d: JSON.stringify({ t: 'call', ...call }) })
      }),
  }
}
