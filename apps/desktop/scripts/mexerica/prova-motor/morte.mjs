// O processo do Agente morre à força com a chave aberta: em quanto tempo ela sai do computador.
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const todos = () =>
  process.platform === 'win32'
    ? JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'], { encoding: 'utf8', maxBuffer: 1 << 26 })).map((p) => ({ pid: p.ProcessId, pai: p.ParentProcessId, cmd: p.CommandLine ?? '' }))
    : execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map((m) => ({ pid: +m[1], pai: +m[2], cmd: m[3] }))

/** O adaptador é filho direto do openab do Claude Code; a CLI, filha do adaptador. */
function agente() {
  const ps = todos(), filhos = (pais) => ps.filter((p) => pais.some((q) => q.pid === p.pai))
  const raiz = ps.filter((p) => /openab(\.exe)?"?\s+run\b/.test(p.cmd) && /claude-code/.test(p.cmd))
  const adaptador = filhos(raiz).filter((p) => !/conhost/i.test(p.cmd)); const cli = filhos(adaptador).filter((p) => !/conhost/i.test(p.cmd))
  return { adaptador, cli }
}

export default async (g) => {
  const { wait, note } = g
  await g.poe('shared', true)
  const tempos = { adaptador: [], cli: [] }, curto = (l) => l.map((p) => p.pid + ' ' + p.cmd.slice(0, 160)).join(' | ')
  for (let n = 0; n < 20; n++) {
    const alvo = n % 2 ? 'cli' : 'adaptador'
    const x = await g.pede(g.dele, 'E2E_WAIT_RELEASE'); if (!x.r.path || !existsSync(x.r.path)) { note('não abriu ' + JSON.stringify(x.r)); break }
    const mortos = agente()[alvo]; if (n < 2) note(alvo + ': ' + curto(mortos)); if (!mortos.length) { note('sem processo ' + alvo + ' ' + curto(todos().filter((p) => /openab|claude/i.test(p.cmd)))); break }
    for (const { pid } of mortos) try { process.kill(pid, 'SIGKILL') } catch (e) { note('matar ' + e.code) }
    const t0 = Date.now(); while (existsSync(x.r.path) && Date.now() - t0 < 60_000) await wait(25)
    tempos[alvo].push(existsSync(x.r.path) ? 'ficou' : Date.now() - t0); await wait(6000)
  }
  const tudo = [...tempos.adaptador, ...tempos.cli]
  g.certo(`morte à força, em ms: adaptador ${tempos.adaptador}; cli ${tempos.cli}`, tudo.length === 20 && tudo.every((t) => t <= 10_000), tempos)
  note('linhas presas: ' + (await g.linhas()).length)
}
