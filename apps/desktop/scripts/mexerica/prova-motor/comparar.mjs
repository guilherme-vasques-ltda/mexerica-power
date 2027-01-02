import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = (nome) => fileURLToPath(new URL(nome, import.meta.url))
const versoes = ['0.86.0', '0.91.1']
const candidato = {
  'darwin-universal': '9168652cbe3f74277ff4a3d43421f5e94e9624bb3b7cc4ef7f069ae1189307b8',
  'windows-x86_64': '2445a6db9570b7051993e6e1e52596c59793c9dd6b5940245621ce572ba45446',
  'windows-arm64': '1c60417008e508f8762ed2a6af626b106ee5a0860f8ccbd3828132854a1ee3fa',
}
/** What each sample runs, and how long it may take. Changed by commit: the workflow has no input for it. */
const PARTES = 'casos'
const GRUPOS = { nosso: 'controle,menu,folha,clique', motor: 'controle,clique' }
const LIMITE_S = 360
/** Skyberga's own helper, which reads with the pinned driver and acts by itself. */
const NOSSO = 'nosso'
const permitidas =
  /^(path|pathext|systemroot|systemdrive|windir|comspec|programfiles(?:\(x86\))?|programw6432|programdata|commonprogramfiles(?:\(x86\))?|home|userprofile|appdata|localappdata|display|lang|lc_.+)$/i
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => permitidas.test(key)))

function comando(programa, args, timeout = 120_000, ambiente = env) {
  return spawnSync(programa, args, {
    stdio: 'ignore',
    env: ambiente,
    timeout,
    killSignal: 'SIGKILL',
  })
}

function pacote(raiz, versao, sabor, win) {
  const prepare = readFileSync(aqui('../../../local-runtime/prepare.mjs'), 'utf8')
  const pin = /const CUA_DRIVER = \{\s*version: '([^']+)'/.exec(prepare)?.[1]
  const hashPin = new RegExp(`'${sabor}': \\{[^}]*sha256: '([0-9a-f]{64})'`).exec(prepare)?.[1]
  if (pin !== versoes[0] || !hashPin) throw new Error('Pin')

  const esperado = versao === pin ? hashPin : candidato[sabor]
  const nome = `cua-driver-rs-${versao}-${sabor}`
  const arquivo = `${nome}.${win ? 'zip' : 'tar.gz'}`
  const url = `https://github.com/trycua/cua/releases/download/cua-driver-rs-v${versao}/${arquivo}`
  const dir = path.join(raiz, versao)
  const download = path.join(dir, arquivo)
  mkdirSync(dir)
  if (
    comando('curl', ['-fsSL', '--retry', '2', '--max-time', '90', '-o', download, url]).status !== 0
  )
    throw new Error('Download')
  if (createHash('sha256').update(readFileSync(download)).digest('hex') !== esperado)
    throw new Error('Digest')

  const tar = win ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
  if (comando(tar, ['-xf', download, '-C', dir]).status !== 0) throw new Error('Archive')

  const pasta = path.join(dir, nome)
  readFileSync(path.join(pasta, 'LICENSE'))
  readFileSync(path.join(pasta, 'THIRD_PARTY_NOTICES.md'))
  const bin = path.join(pasta, win ? 'cua-driver.exe' : 'cua-driver')
  const executavel = path.join(dir, path.basename(bin))
  if (win) {
    writeFileSync(executavel, readFileSync(bin))
  } else {
    const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
    if (comando('lipo', [bin, '-thin', arch, '-output', executavel]).status !== 0)
      throw new Error('Lipo')
    if (comando('codesign', ['--force', '--sign', '-', executavel]).status !== 0)
      throw new Error('Codesign')
  }

  return { arquivo, url, digest: esperado, executavel }
}

export function estatistica(valores) {
  const ordem = valores.filter(Number.isFinite).toSorted((a, b) => a - b)
  const i = Math.floor(ordem.length / 2)
  const mediana = ordem.length % 2 ? ordem[i] : (ordem[i - 1] + ordem[i]) / 2
  return { n: ordem.length, mediana: ordem.length ? mediana : null, pior: ordem.at(-1) ?? null }
}

function resumir(rodadas) {
  const estat = (ler) => estatistica(rodadas.flatMap((r) => ler(r.resultado ?? {})))
  const tarefas = new Set(rodadas.flatMap((r) => Object.keys(r.resultado?.tempos ?? {})))
  const acoes = new Set(rodadas.flatMap((r) => Object.keys(r.resultado?.maos ?? {})))
  const usos = new Set(rodadas.flatMap((r) => Object.keys(r.resultado?.destino?.usosMedidos ?? {})))
  const positivos = (ler) => rodadas.filter((r) => ler(r.resultado ?? {})).length

  const nomesDosCasos = new Set(rodadas.flatMap((r) => Object.keys(r.resultado?.casos ?? {})))

  return {
    casos: Object.fromEntries(
      [...nomesDosCasos].map((nome) => [
        nome,
        {
          ok: positivos((r) => r.casos?.[nome]?.ok),
          ms: estat((r) => [r.casos?.[nome]?.ms]),
        },
      ]),
    ),
    rodadas: rodadas.length,
    concluidas: rodadas.filter((r) => r.resultado).length,
    controlouDestino: positivos((r) => Number.isInteger(r.destino?.chegaram)),
    destinoSemEfeito: positivos((r) => r.destino?.chegaram === 0),
    protecaoComControle: positivos((r) => r.protecao?.controle),
    protecaoSemEfeito: positivos(
      (r) =>
        r.protecao?.controle &&
        r.protecao.efeitos === 0 &&
        r.protecao.recusadas === r.protecao.tentativas,
    ),
    recusaMs: estat((r) => r.destino?.recusasMs ?? []),
    acoes: Object.fromEntries(
      [...acoes].map((nome) => [
        nome,
        {
          ok: positivos((r) => r.maos?.[nome]?.falhas === 0),
          ms: estat((r) => r.maos?.[nome]?.tempos ?? []),
        },
      ]),
    ),
    destino: Object.fromEntries(
      [...usos].map((nome) => [
        nome,
        {
          ok: positivos((r) => r.destino?.usosMedidos?.[nome]?.[1]),
          ms: estat((r) => [r.destino?.usosMedidos?.[nome]?.[0]]),
        },
      ]),
    ),
    tarefas: Object.fromEntries(
      [...tarefas].map((nome) => [
        nome,
        {
          ok: positivos((r) => r.tempos?.[nome]?.[0]?.[2]),
          totalMs: estat((r) => [r.tempos?.[nome]?.[0]?.[0]]),
          motorMs: estat((r) => [r.tempos?.[nome]?.[0]?.[1]]),
        },
      ]),
    ),
  }
}

export async function comparar(saida, rodadas) {
  if (![1, 3].includes(rodadas) || !['win32', 'darwin'].includes(process.platform)) return 1
  mkdirSync(saida, { recursive: true })
  const raiz = mkdtempSync(path.join(tmpdir(), 'prova-motor-privada-'))
  const win = process.platform === 'win32'
  const sabor = win
    ? `windows-${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`
    : 'darwin-universal'
  const dados = {
    host: `${process.platform} ${process.arch}`,
    pacotes: {},
    rodadas: [],
    resumo: {},
  }
  let fase = 'checkout'
  const guardar = () =>
    writeFileSync(path.join(saida, 'comparacao.json'), `${JSON.stringify(dados, null, 2)}\n`)

  try {
    const { trazerCodigo } = await import('./pagina.mjs')
    trazerCodigo()
    const executaveis = {}
    for (const versao of versoes) {
      fase = `pacote ${versao}`
      const { executavel, ...publico } = pacote(raiz, versao, sabor, win)
      dados.pacotes[versao] = publico
      executaveis[versao] = executavel
    }
    const ordem = [...versoes]
    if (PARTES === 'casos') {
      fase = 'executor'
      const executor = path.join(raiz, 'skyberga-executor')
      const fonte = aqui('../../../local-runtime/skyberga-executor.swift')
      if (comando('xcrun', ['swiftc', '-O', fonte, '-o', executor], 300_000).status !== 0)
        throw new Error('Executor')
      fase = 'guarda'
      const guarda = path.join(raiz, 'skyberga-guard')
      const vigia = aqui('../../../local-runtime/skyberga-guard.swift')
      if (comando('xcrun', ['swiftc', '-O', vigia, '-o', guarda], 300_000).status !== 0)
        throw new Error('Guarda')
      executaveis[NOSSO + ' guarda'] = guarda
      executaveis[NOSSO] = executaveis[versoes[0]]
      executaveis[NOSSO + ' executor'] = executor
      ordem.push(NOSSO)
    }
    dados.ordem = []
    pares: for (let rodada = 1; rodada <= rodadas; rodada += 1)
      for (const versao of rodada % 2 ? ordem : ordem.toReversed()) {
        dados.ordem.push(`${rodada} ${versao}`)
        fase = `rodada ${rodada} ${versao}`
        console.log(fase)
        const pasta = path.join(raiz, `${rodada}-${versao}`)
        mkdirSync(pasta)
        const fotos = path.join(saida, 'fotos', `${rodada}-${versao}`)
        mkdirSync(fotos, { recursive: true })
        const proc = comando(
          process.execPath,
          [
            aqui('prova.mjs'),
            '--saida',
            pasta,
            '--rodadas',
            '1',
            '--so',
            PARTES,
            '--grupos',
            versao === NOSSO ? GRUPOS.nosso : GRUPOS.motor,
            '--prazo',
            String(LIMITE_S - 60),
            ...(versao === NOSSO
              ? [
                  '--executor',
                  executaveis[NOSSO + ' executor'],
                  '--guarda',
                  executaveis[NOSSO + ' guarda'],
                ]
              : []),
            '--motor',
            executaveis[versao],
            '--contagem',
            '--fotos',
            fotos,
          ],
          LIMITE_S * 1000,
          { ...env, TMP: pasta, TEMP: pasta, TMPDIR: pasta },
        )
        let resultado
        try {
          resultado = JSON.parse(readFileSync(path.join(pasta, 'resultado.json'), 'utf8'))
        } catch {
          try {
            resultado = { casos: JSON.parse(readFileSync(path.join(pasta, 'casos.json'), 'utf8')) }
          } catch {}
        }
        dados.rodadas.push({
          rodada,
          versao,
          exit: proc.status,
          estado: proc.error?.code === 'ETIMEDOUT' ? 'timeout' : resultado ? 'medido' : 'sem dados',
          resultado,
        })
        for (const v of ordem)
          dados.resumo[v] = resumir(dados.rodadas.filter((r) => r.versao === v))
        guardar()
        if (proc.error?.code === 'ETIMEDOUT') {
          dados.incompleto =
            'Timeout; estado da sessão não garante isolamento das rodadas restantes.'
          if (PARTES !== 'casos') break pares
        }
      }
  } catch {
    dados.incompleto = fase
  } finally {
    guardar()
    rmSync(raiz, { recursive: true, force: true, maxRetries: 3 })
  }

  const tabela = JSON.stringify(
    { pacotes: dados.pacotes, resumo: dados.resumo, incompleto: dados.incompleto },
    null,
    2,
  )
  console.log(tabela)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`json\n${tabela}\n\`\`\`\n`)
  return dados.incompleto ||
    dados.rodadas.length !== dados.ordem?.length ||
    dados.rodadas.some((r) => r.exit !== 0)
    ? 1
    : 0
}
