// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const secretField =
  /\b(?:password|passwd|passphrase|pin|senha|secret|segredo|api[ _-]?key|token|authorization|chave)\b/giu

function redactNamedSecrets(text: string): string {
  let result = ''
  let cursor = 0

  for (const match of text.matchAll(secretField)) {
    if (match.index < cursor) continue

    result += text.slice(cursor, match.index) + '[redacted]'
    const remainder = text.slice(match.index + match[0].length)
    const suffix = remainder
      .trimStart()
      .replace(/^(?:[:=]|is(?=\s)|é(?=\s))/iu, '')
      .trimStart()
    const value = /^["'][^"']*["']|^\S+/u.exec(suffix)?.[0] ?? ''

    cursor = match.index + match[0].length + remainder.length - suffix.length + value.length
  }

  return result + text.slice(cursor)
}

export function redactAxLabel(text: string): string {
  const clean = text
    .normalize('NFKC')
    .slice(0, 2048)
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')

  return redactNamedSecrets(clean)
    .replace(/\b(?:bearer\s+)?eyJ[\w-]+(?:\.[\w-]+){1,2}\b/gi, '[redacted]')
    .replace(
      /\b(?:bearer\s+)?(?:sk|ghp|gho|xox[baprs]|AIza|AKIA|mcp)[_-]?[\w-]{12,}\b/gi,
      '[redacted]',
    )
    .split(/(\s+)/u)
    .map((word) =>
      word.includes('@') && word.includes('.', word.indexOf('@') + 1) ? '[redacted]' : word,
    )
    .join('')
    .replace(
      /(?<![\p{L}\p{N}])\p{Nd}{1,4}[-./]\p{Nd}{1,2}[-./]\p{Nd}{1,4}(?!\p{Nd})/gu,
      '[redacted]',
    )
    .replace(/(?:\+?\p{Nd}[ .()-]?){7,}/gu, '[redacted]')
    .replace(/\b[A-Za-z0-9_=-]{24,}\b/g, '[redacted]')
    .replace(/\b(?:https?:\/\/|file:\/\/)\S+/gi, '[redacted]')
    .trim()
    .slice(0, 160)
}

// Outbound labels come only from this fixed vocabulary. Pattern matching alone cannot
// distinguish a person's name, a spelled-out date or a street address from a UI label.
const functionalLabels = new Set([
  'add',
  'back',
  'cancel',
  'close',
  'confirm',
  'continue',
  'copy',
  'delete',
  'done',
  'download',
  'edit',
  'export',
  'filter',
  'help',
  'import',
  'menu',
  'next',
  'no',
  'ok',
  'open',
  'paste',
  'previous',
  'redo',
  'refresh',
  'remove',
  'reset',
  'retry',
  'save',
  'save as',
  'search',
  'select',
  'select all',
  'send',
  'settings',
  'share',
  'sign in',
  'sign out',
  'sort',
  'submit',
  'undo',
  'upload',
  'yes',
  'abrir',
  'adicionar',
  'ajuda',
  'anterior',
  'apagar',
  'avançar',
  'baixar',
  'buscar',
  'cancelar',
  'colar',
  'compartilhar',
  'concluir',
  'configurações',
  'confirmar',
  'continuar',
  'copiar',
  'editar',
  'entrar',
  'enviar',
  'excluir',
  'exportar',
  'fechar',
  'filtrar',
  'importar',
  'menu',
  'não',
  'ordenar',
  'pesquisar',
  'próximo',
  'refazer',
  'remover',
  'salvar',
  'salvar como',
  'selecionar',
  'sim',
  'tentar novamente',
  'voltar',
])

export function exportAxLabel(text: string): string {
  const clean = redactAxLabel(text).toLowerCase().replace(/\s+/gu, ' ')

  return functionalLabels.has(clean) ? clean : clean ? '[redacted]' : ''
}
const exportableRoles = new Set([
  'AXButton',
  'AXCheckBox',
  'AXComboBox',
  'AXDisclosureTriangle',
  'AXImage',
  'AXIncrementor',
  'AXLink',
  'AXMenu',
  'AXMenuBar',
  'AXMenuBarItem',
  'AXMenuButton',
  'AXMenuItem',
  'AXPopUpButton',
  'AXRadioButton',
  'AXRadioGroup',
  'AXScrollBar',
  'AXSegmentedControl',
  'AXSlider',
  'AXSwitch',
  'AXTab',
  'AXTabGroup',
  'AXToggle',
  'AXToolbar',
  'AXWindow',
])

export const isExportableRole = (role: string) => exportableRoles.has(role)
