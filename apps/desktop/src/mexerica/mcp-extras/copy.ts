import { locale } from '../../i18n'

import type { Locale } from '../../i18n'

export type McpExtrasCopy = {
  elicitationTitle: string
  externalServerHint: string
  externalUrlNotice: string
  openHttpsLink: string
  submitForm: string
  decline: string
  moreWaiting: string
  requiredFieldError: string
  invalidNumberError: string
  invalidOptionError: string
  selectOption: string
  promptBadge: string
  promptDialogTitle: string
  promptNotice: string
  previewButton: string
  insertButton: string
  cancelButton: string
  loadingPreview: string
  omittedBlocks: string
  truncatedOutput: string
  missingRequiredArgs: string
  argTooLong: string
  previewEmpty: string
}

const en: McpExtrasCopy = {
  elicitationTitle: 'Input requested by MCP server',
  externalServerHint: 'This request comes from an external MCP server. Review before responding.',
  externalUrlNotice: 'External HTTPS link. It will only open in your browser if you click below.',
  openHttpsLink: 'Open HTTPS link & continue',
  submitForm: 'Submit',
  decline: 'Decline',
  moreWaiting: 'more requests waiting',
  requiredFieldError: 'Please fill in all required fields.',
  invalidNumberError: 'Enter a valid number.',
  invalidOptionError: 'Select a valid option.',
  selectOption: 'Select…',
  promptBadge: 'MCP',
  promptDialogTitle: 'MCP Prompt',
  promptNotice: 'Content comes from an external MCP server. Review before sending.',
  previewButton: 'Preview',
  insertButton: 'Insert into message',
  cancelButton: 'Cancel',
  loadingPreview: 'Loading preview…',
  omittedBlocks: 'Non-text blocks omitted:',
  truncatedOutput: 'Prompt output truncated to 20,000 characters.',
  missingRequiredArgs: 'Fill in all required arguments.',
  argTooLong: 'Argument exceeds 2,000 characters.',
  previewEmpty: 'Click Preview to expand this prompt.',
}

const ptBR: McpExtrasCopy = {
  elicitationTitle: 'Informação solicitada pelo servidor MCP',
  externalServerHint: 'Esta solicitação vem de um servidor MCP externo. Revise antes de responder.',
  externalUrlNotice: 'Link HTTPS externo. Só será aberto no navegador se você clicar abaixo.',
  openHttpsLink: 'Abrir link HTTPS e continuar',
  submitForm: 'Enviar',
  decline: 'Recusar',
  moreWaiting: 'mais solicitações aguardando',
  requiredFieldError: 'Preencha todos os campos obrigatórios.',
  invalidNumberError: 'Informe um número válido.',
  invalidOptionError: 'Selecione uma opção válida.',
  selectOption: 'Selecionar…',
  promptBadge: 'MCP',
  promptDialogTitle: 'Prompt MCP',
  promptNotice: 'O conteúdo vem de um servidor MCP externo. Revise antes de enviar.',
  previewButton: 'Visualizar',
  insertButton: 'Inserir na mensagem',
  cancelButton: 'Cancelar',
  loadingPreview: 'Carregando visualização…',
  omittedBlocks: 'Blocos não textuais omitidos:',
  truncatedOutput: 'Saída do prompt truncada em 20.000 caracteres.',
  missingRequiredArgs: 'Preencha todos os argumentos obrigatórios.',
  argTooLong: 'Argumento excede 2.000 caracteres.',
  previewEmpty: 'Clique em Visualizar para expandir este prompt.',
}

const copyByLocale: Record<Locale, McpExtrasCopy> = {
  en,
  'pt-BR': ptBR,
  es: {
    ...en,
    elicitationTitle: 'Información solicitada por el servidor MCP',
    externalServerHint:
      'Esta solicitud proviene de un servidor MCP externo. Revísala antes de responder.',
    externalUrlNotice: 'Enlace HTTPS externo. Solo se abrirá en tu navegador si haces clic abajo.',
    openHttpsLink: 'Abrir enlace HTTPS y continuar',
    submitForm: 'Enviar',
    decline: 'Rechazar',
    promptNotice: 'El contenido proviene de un servidor MCP externo. Revísalo antes de enviar.',
    previewButton: 'Vista previa',
    insertButton: 'Insertar en el mensaje',
    cancelButton: 'Cancelar',
  },
  fr: {
    ...en,
    elicitationTitle: 'Saisie demandée par le serveur MCP',
    externalServerHint:
      'Cette demande provient d’un serveur MCP externe. Vérifiez avant de répondre.',
    externalUrlNotice:
      'Lien HTTPS externe. Il ne s’ouvrira dans votre navigateur que si vous cliquez ci-dessous.',
    openHttpsLink: 'Ouvrir le lien HTTPS et continuer',
    submitForm: 'Envoyer',
    decline: 'Refuser',
    promptNotice: 'Ce contenu provient d’un serveur MCP externe. Relisez avant d’envoyer.',
    previewButton: 'Aperçu',
    insertButton: 'Insérer dans le message',
    cancelButton: 'Annuler',
  },
  id: {
    ...en,
    submitForm: 'Kirim',
    decline: 'Tolak',
    previewButton: 'Pratinjau',
    insertButton: 'Sisipkan ke pesan',
    cancelButton: 'Batal',
  },
  ja: {
    ...en,
    submitForm: '送信',
    decline: '拒否',
    previewButton: 'プレビュー',
    insertButton: 'メッセージに挿入',
    cancelButton: 'キャンセル',
  },
  ko: {
    ...en,
    submitForm: '제출',
    decline: '거절',
    previewButton: '미리보기',
    insertButton: '메시지에 삽입',
    cancelButton: '취소',
  },
  th: {
    ...en,
    submitForm: 'ส่ง',
    decline: 'ปฏิเสธ',
    previewButton: 'ดูตัวอย่าง',
    insertButton: 'แทรกลงในข้อความ',
    cancelButton: 'ยกเลิก',
  },
  'zh-CN': {
    ...en,
    submitForm: '提交',
    decline: '拒绝',
    previewButton: '预览',
    insertButton: '插入到消息',
    cancelButton: '取消',
  },
  'zh-TW': {
    ...en,
    submitForm: '送出',
    decline: '拒絕',
    previewButton: '預覽',
    insertButton: '插入到訊息',
    cancelButton: '取消',
  },
}

export const mcpExtrasCopy = (): McpExtrasCopy => copyByLocale[locale]
