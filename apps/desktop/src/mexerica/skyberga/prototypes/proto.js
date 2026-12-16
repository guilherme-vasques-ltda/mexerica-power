// Protótipos do Skyberga (Onda A): monta o HUD e o cenário macOS. Não é código de produção.

const BERGA = '../../../../../../brand/assets/mexeriquinhas/berga/128/'
const SIMBOLO = '../../../../../../brand/assets/logo/03-simbolo/svg/'
const ICONE_APP = '../../../../../../brand/assets/logo/05-icone-app/macos/icone-macos-256.png'

/** `ic('mic')`: o ícone do Lucide em linha. */
function ic(name, style = '') {
  const body = window.SKY_ICONS[name]
  if (!body) throw new Error(`Ícone ausente: ${name}`)
  return `<span class="ic" style="${style}"><svg viewBox="0 0 24 24">${body}</svg></span>`
}

/**
 * Teclas desenhadas como ícone, para o protótipo sair igual em qualquer sistema. Em produção o
 * `Kbd` de components/ui/kbd.tsx escreve os símbolos do macOS (⌃ ⇧ ⌘ ⌥ ↵) com a fonte do sistema.
 */
const KEY_ICONS = {
  '⌃': 'chevron-up',
  '⇧': 'arrow-big-up',
  '⌘': 'command',
  '⌥': 'option',
  '↵': 'corner-down-left',
}
const kbd = (...keys) =>
  keys
    .map(
      (key) =>
        `<span class="kbd" aria-label="${key}">${KEY_ICONS[key] ? ic(KEY_ICONS[key]) : key}</span>`,
    )
    .join(' ')

/** O atalho padrão de Apontar e Pedir: segurar Control + Shift. */
const CHORD = kbd('⌃', '⇧')

const SOURCES = {
  cloud: `<span class="chip" title="Origem do Jev: Mexerica Cloud">${ic('cloud')}Mexerica Cloud</span>`,
  byok: `<span class="chip" title="Origem do Jev: chave própria">${ic('key-round')}Chave própria</span>`,
  'byok-down': `<span class="chip danger" title="Origem do Jev: chave própria, sem resposta">${ic('key-round')}Chave própria</span>`,
}

function modeToggle(mode, disabled) {
  return `<span class="seg${disabled ? ' disabled' : ''}" role="radiogroup" aria-label="Modo do Skyberga">
    <span class="${mode === 'show' ? 'on-soft' : ''}">${ic('eye')}Mostre-me</span>
    <span class="${mode === 'act' ? 'on-solid' : ''}">${ic('mouse-pointer-click')}Agir</span>
  </span>`
}

function wave() {
  const bars = [5, 11, 7, 14, 9, 4, 12, 6]
  return `<span class="wave">${bars.map((h) => `<i style="height:${h}px"></i>`).join('')}</span>`
}

/**
 * Um HUD completo. `state` é um dos sete estados do SessionSnapshot, ou `error`.
 * `body` é o miolo do estado (cartão de aprovação, pausa, erro); sem ele o HUD fica só cabeçalho + composer.
 */
function hud({
  theme = 'dark',
  state,
  mascot = 'livre-1',
  title,
  sub,
  mode = 'show',
  modeDisabled = false,
  source = 'cloud',
  body = '',
  input = 'Peça ou pergunte…',
  typed = false,
  listening = false,
  focused = false,
  stop = 'Parar',
}) {
  const send = typed && !listening ? 'send ready' : 'send'
  return `<section class="hud theme-${theme}" data-state="${state}" role="region" aria-label="Skyberga">
    <header class="hud-head">
      <span class="hud-avatar"><img src="${BERGA}${mascot}.webp" alt="" /><i class="hud-dot"></i></span>
      <div class="hud-titles" role="status">
        <div class="hud-title">${title}</div>
        <div class="hud-sub">${sub}</div>
      </div>
      <span class="btn secondary hud-stop">${stop === 'Parar' ? '<i></i>' : ''}${stop}</span>
    </header>
    <div class="hud-line"></div>
    ${body ? `<div class="hud-body">${body}</div>` : ''}
    <div class="hud-composer${focused ? ' focused' : ''}">
      <div class="hud-input${typed ? ' has-text' : ''}">${listening ? wave() : ''}<span>${input}${focused ? '<i class="caret"></i>' : ''}</span></div>
      <div class="hud-tools">
        ${modeToggle(mode, modeDisabled)}
        ${SOURCES[source]}
        <span class="grow"></span>
        <span class="icon-btn${listening ? ' live' : ''}" title="Segure para falar">${ic('mic')}</span>
        <span class="icon-btn ${send}">${ic('arrow-up')}</span>
      </div>
    </div>
  </section>`
}

/** O cartão de aprovação descartável de 20 s. */
function approvalCard({ focused, left = 14 }) {
  return `<div class="card${focused ? ' focused' : ''}" role="group" tabindex="0" aria-label="Aprovação: clicar em Enviar pedido, no Safari">
    <div class="card-title">
      <span class="badge">${ic('mouse-pointer-click')}</span>
      <span>Clicar em <span class="target">Enviar pedido</span><small>${focused ? 'Cartão em foco. Enter aprova, Esc recusa.' : 'O Skyberga pede para agir uma vez.'}</small></span>
    </div>
    <dl>
      <dt>App</dt><dd><i class="appdot" style="background:linear-gradient(160deg,#4fb3f6,#1a6fe0)"></i>Safari</dd>
      <dt>Janela</dt><dd>Finalizar compra · Loja Laranjal</dd>
      <dt>Alvo</dt><dd>Botão “Enviar pedido”, no rodapé do formulário</dd>
      <dt>Ação</dt><dd><span class="args mono">clique esquerdo · 1 vez · sem teclas</span></dd>
    </dl>
    <div class="countdown" role="timer" aria-label="Expira em ${left} segundos">
      <span class="track"><span class="fill" style="width:${(left / 20) * 100}%"></span></span>
      <span class="tnum">Expira em ${left} s</span>
    </div>
    <div class="actions">
      <span class="btn primary">Aprovar uma vez${focused ? kbd('↵') : ''}</span>
      <span class="btn secondary">Recusar${focused ? kbd('esc') : ''}</span>
    </div>
    ${focused ? '' : `<div class="note">${ic('keyboard')}<span>${kbd('⌃', '⇧', 'Espaço')} traz o foco. Sem foco, Enter não aprova.</span></div>`}
  </div>`
}

/** Um aviso com título, texto e ações: pausa, erro, política. */
function notice({ tone, icon, title, text, actions = '', note = '' }) {
  return `<div class="card" style="--tone: var(--status-${tone})" role="${tone === 'danger' ? 'alert' : 'group'}">
    <div class="card-title"><span class="badge">${ic(icon)}</span><span>${title}</span></div>
    <p>${text}</p>
    ${actions ? `<div class="actions">${actions}</div>` : ''}
    ${note ? `<div class="note">${note}</div>` : ''}
  </div>`
}

function menubar(app, menus) {
  return `<div class="menubar">
    ${ic('apple', 'width:15px;height:15px;margin-top:-2px')}
    <b>${app}</b>${menus.map((menu) => `<span>${menu}</span>`).join('')}
    <span class="grow"></span>
    <img class="tray" src="${SIMBOLO}mexerica-simbolo-branco.svg" alt="" />
    ${ic('wifi')}${ic('battery-full', 'width:22px;height:18px')}${ic('search', 'width:14px;height:14px')}
    <span>Seg. 14 de dez.&nbsp;&nbsp;14:32</span>
  </div>`
}

function dock() {
  const apps = [
    ['linear-gradient(160deg,#5ac8fa,#2a7bf0)', 1, 'layout-grid'],
    ['linear-gradient(160deg,#4fb3f6,#1a6fe0)', 1, 'scan-eye'],
    ['linear-gradient(160deg,#63d977,#22a843)', 0, 'message-square'],
    ['linear-gradient(160deg,#fafafb,#d8dbe2)', 0, 'book-open', '#5b5e66'],
    ['linear-gradient(160deg,#ffd35c,#f2a51e)', 0, 'pencil-line'],
    ['linear-gradient(160deg,#6fdc8c,#1fa35c)', 1, 'table'],
    ['linear-gradient(160deg,#ff7a70,#e0352b)', 0, 'star'],
    ['linear-gradient(160deg,#b58cf5,#6c43d6)', 0, 'sparkles'],
  ]
  return `<div class="dock">
    ${apps.map(([bg, run, icon, color]) => `<i class="${run ? 'run' : ''}" style="background:${bg}">${ic(icon, color ? `color:${color}` : '')}</i>`).join('')}
    <i class="run" style="box-shadow:none"><img src="${ICONE_APP}" alt="Mexerica" /></i>
    <i class="sep"></i>
    <i style="background:linear-gradient(160deg,#8e9199,#5b5e66)">${ic('trash-2')}</i>
  </div>`
}

/** Troca cada `<i data-i="nome">` pelo ícone. */
function inlineIcons(root = document) {
  for (const el of root.querySelectorAll('i[data-i]')) {
    el.outerHTML = ic(el.dataset.i, el.getAttribute('style') ?? '')
  }
}

/**
 * Desenha o anel do overlay em volta de `el`, com o rótulo ao lado. As medidas são as do
 * UI_SPEC: folga de 6 pt, rótulo a 12 pt do anel, bico apontando para o alvo.
 */
function ringAround(
  layer,
  el,
  {
    pad = 6,
    label = '',
    n = '',
    icon = '',
    place = 'below',
    align = 'start',
    dashed = false,
    beak = 18,
  } = {},
) {
  const host = layer.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  const x = box.left - host.left - pad
  const y = box.top - host.top - pad
  const w = box.width + pad * 2
  const h = box.height + pad * 2
  const ring = document.createElement('div')
  ring.className = `ov-ring${dashed ? ' dashed' : ''}`
  ring.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`
  layer.append(ring)
  if (!label) return ring
  const tag = document.createElement('div')
  tag.className = `ov-label${place === 'above' ? ' up' : ''}`
  tag.innerHTML = `<span class="n">${icon ? ic(icon) : n}</span>${label}`
  layer.append(tag)
  // `align: 'end'` encosta o rótulo na borda direita do anel, para não cobrir o que está à direita.
  const left = align === 'end' ? x + w - tag.offsetWidth : x
  tag.style.setProperty('--beak', `${align === 'end' ? tag.offsetWidth - beak - 12 : beak}px`)
  const top = place === 'above' ? y - 5 - 12 - 32 : y + h + 5 + 12
  tag.style.left = `${left}px`
  tag.style.top = `${top}px`
  return ring
}

/** O ponteiro do macOS, para o cenário. */
function macCursor(x, y) {
  return `<svg style="position:absolute;left:${x}px;top:${y}px;z-index:9;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))" width="18" height="26" viewBox="0 0 18 26"><path d="M1.5 1.5v19.2l4.6-4.3 3.3 7.6 3-1.3-3.2-7.4h6.3z" fill="#000" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>`
}
