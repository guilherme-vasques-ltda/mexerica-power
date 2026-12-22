import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = (nome) => fileURLToPath(new URL(nome, import.meta.url))
const solto = (programa, args, opcoes = {}) => {
  const filho = spawn(programa, args, { detached: true, stdio: 'ignore', ...opcoes })

  filho.on('error', () => {})
  filho.unref()

  return filho
}
const silencioso = (programa, args) => {
  try {
    return execFileSync(programa, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}
const achar = (...candidatos) => candidatos.find((candidato) => existsSync(candidato))

function linux() {
  const calc = achar(
    '/usr/lib/libreoffice/program/soffice.bin',
    '/opt/libreoffice/program/soffice.bin',
  )

  return {
    editor: { executable: '/usr/bin/mousepad' },
    editorNome: 'mousepad',
    abrirEditor: () => ({ name: '/usr/bin/mousepad' }),
    calc: [{ executable: calc }],
    soffice: '/usr/bin/soffice',
    navegadores: ['/usr/lib/chromium/chromium', '/opt/google/chrome/chrome'].map((executable) => ({
      executable,
    })),
    mod: 'ctrl',
    salvarComo: true,
    papelDoNome: /edit|entry|^text$|text ?field/i,
    campoDoNome: /name|nome/i,
    alvo(registro) {
      const roteiro = `${registro}.sh`

      writeFileSync(
        roteiro,
        `stty -icanon -echo min 1 time 0\nprintf '\\033[?1000h'\necho pronta >> ${registro}\nexec cat >> ${registro}\n`,
      )
      return solto('xterm', ['-T', 'ALVO', '-geometry', '50x15+700+400', '-e', `bash ${roteiro}`])
    },
    aFrente: () => silencioso('wmctrl', ['-a', 'ALVO']),
    foto: (arquivo) => silencioso('scrot', ['-o', arquivo]),
    matarEditor: () => silencioso('pkill', ['-9', 'mousepad']),
    fecharPlanilha: () => silencioso('pkill', ['-9', 'soffice']),
  }
}

function mac(pasta) {
  const office = '/Applications/LibreOffice.app'
  const id = (app) =>
    silencioso('defaults', ['read', `${app}/Contents/Info`, 'CFBundleIdentifier']).trim()
  const alvo = path.join(pasta, 'alvo')

  silencioso('defaults', [
    ...['write', 'com.apple.TextEdit', 'NSQuitAlwaysKeepsWindows', '-bool', 'false'],
  ])
  return {
    editor: { bundle_id: 'com.apple.TextEdit' },
    editorNome: 'textedit',
    abrirEditor: (arquivo) => ({ bundle_id: 'com.apple.TextEdit', urls: [arquivo] }),
    calc: existsSync(office) ? [{ bundle_id: id(office) }] : [],
    soffice: `${office}/Contents/MacOS/soffice`,
    navegadores: ['com.google.Chrome', 'com.microsoft.edgemac'].map((bundle_id) => ({ bundle_id })),
    mod: 'cmd',
    celulas: true,
    salvarComo: false,
    alvo(registro) {
      execFileSync('swiftc', [aqui('alvo.swift'), '-o', alvo], { stdio: 'inherit' })

      return solto(alvo, [registro])
    },
    aFrente: () =>
      silencioso('osascript', [
        '-e',
        'tell application "System Events" to set frontmost of process "alvo" to true',
      ]),
    foto: (arquivo) => silencioso('screencapture', ['-x', arquivo]),
    matarEditor: () => {
      silencioso('pkill', ['-9', 'TextEdit'])
      // Or TextEdit reopens what the killed one had on screen.
      for (const resto of ['Autosave Information', 'Saved Application State'])
        rmSync(path.join(homedir(), 'Library/Containers/com.apple.TextEdit/Data/Library', resto), {
          recursive: true,
          force: true,
        })
    },
    fecharPlanilha: () => silencioso('pkill', ['-9', 'soffice']),
  }
}

const PS = ['-NoProfile', '-ExecutionPolicy', 'Bypass']

function windows() {
  const raiz = process.env.SystemRoot ?? 'C:\\Windows'
  const bloco = path.join(raiz, 'System32', 'notepad.exe')
  const office = 'C:\\Program Files\\LibreOffice\\program'

  return {
    editor: { executable: bloco },
    editorNome: 'notepad',
    abrirEditor: () => ({ path: bloco }),
    calc: ['soffice.bin', 'soffice.exe']
      .map((nome) => path.join(office, nome))
      .filter((arquivo) => existsSync(arquivo))
      .map((executable) => ({ executable })),
    soffice: path.join(office, 'soffice.com'),
    navegadores: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ]
      .filter((arquivo) => existsSync(arquivo))
      .map((executable) => ({ executable })),
    mod: 'ctrl',
    salvarComo: true,
    papelDoNome: /^edit$/i,
    campoDoNome: /file name|nome do arquivo/i,
    porJanela: true,
    alvo(registro) {
      const saida = openSync(`${registro}.erros`, 'a')

      // PowerShell leaves at once when it starts detached, with no console.
      return solto(
        'powershell',
        [...PS, '-STA', '-File', aqui('alvo.ps1'), '-Registro', registro],
        {
          detached: false,
          stdio: ['ignore', saida, saida],
        },
      )
    },
    aFrente: () =>
      silencioso('powershell', [
        ...PS,
        '-Command',
        "(New-Object -ComObject WScript.Shell).AppActivate('ALVO')",
      ]),
    foto: (arquivo) =>
      silencioso('powershell', [
        ...PS,
        '-Command',
        `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $t=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object Drawing.Bitmap $t.Width,$t.Height; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save('${arquivo}')`,
      ]),
    matarEditor: () => silencioso('taskkill', ['/F', '/IM', 'notepad.exe']),
    fecharPlanilha: () => silencioso('taskkill', ['/F', '/IM', 'soffice.bin']),
  }
}

/** What changes between systems: the apps, their identities, the save shortcut and the target. */
export function sistema(pasta) {
  if (process.platform === 'win32') return windows()

  return process.platform === 'darwin' ? mac(pasta) : linux()
}

const perfil = (pasta) =>
  `-env:UserInstallation=file://${process.platform === 'win32' ? '/' : ''}${pasta.replaceAll('\\', '/')}`

function converter(so, pasta, arquivo, formato) {
  const saida = path.join(pasta, 'convertido')

  mkdirSync(saida, { recursive: true })
  execFileSync(
    so.soffice,
    [
      perfil(path.join(pasta, 'lo-conversao')),
      ...['--headless', '--convert-to', formato, '--outdir', saida, arquivo],
    ],
    { stdio: 'ignore', timeout: 180_000 },
  )

  return path.join(saida, `${path.parse(arquivo).name}.${formato}`)
}

/** An empty spreadsheet on disk, so saving it opens no dialog. */
export function planilhaVazia(so, pasta) {
  const csv = path.join(pasta, 'conta.csv')

  writeFileSync(csv, '\n')

  return converter(so, pasta, csv, 'ods')
}

export const lerPlanilha = (so, pasta, arquivo) =>
  readFileSync(converter(so, pasta, arquivo, 'csv'), 'utf8')

export function abrirPlanilha(so, pasta, arquivo) {
  solto(so.soffice.replace(/\.com$/, '.exe'), [
    perfil(path.join(pasta, 'lo-tela')),
    ...['--calc', '--norestore', '--nologo', '--nofirststartwizard', arquivo],
  ])
}
