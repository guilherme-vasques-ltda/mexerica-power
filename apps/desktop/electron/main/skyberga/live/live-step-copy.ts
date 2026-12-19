// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- one catalog: the step words of all 10 app locales */
import { redactAxLabel } from '../../mexerica/skyberga/decision-redaction.ts'
import type { Locale } from './live-indicator-copy.ts'
import type { ToolRefusal } from './live-transport.ts'
import type { LiveDirectStep } from '../../mexerica/skyberga/live-actions.ts'

export type LiveDoing =
  | 'click'
  | 'right_click'
  | 'type'
  | 'scroll'
  | 'point'
  | 'show'
  | 'find'
  | 'check'
  | LiveDirectStep['action']
/** What a Live tool is doing or how it ended, before it becomes words in the panel's step line. */
export type LiveStepLine =
  | { kind: 'doing'; doing: LiveDoing; label: string }
  | { kind: 'done' }
  | { kind: 'failed'; reason: ToolRefusal }

type StepWords = {
  doing: Record<LiveDoing, string>
  done: string
  failed: Record<ToolRefusal, string>
}

// The words of the step line, in every app locale. Kept here, with Skyberga, so the shared
// locale files stay as they come. Typing never shows the text typed.
export const LIVE_STEP_COPY: Record<Locale, StepWords> = {
  en: {
    doing: {
      click: 'Clicking {label}',
      right_click: 'Opening the menu of {label}',
      type: 'Typing…',
      scroll: 'Scrolling {label}',
      point: 'Pointing…',
      show: 'Showing {label}',
      find: 'Looking for {label}',
      check: 'Checking {label}',
      keys: 'Pressing {label}',
      window_scroll: 'Scrolling…',
      open_app: 'Opening {label}',
      switch_app: 'Switching to {label}',
      open_url: 'Opening website…',
    },
    done: 'Done',
    failed: {
      invalid_request: 'That request could not be understood.',
      already_handled: 'That was already done.',
      busy: 'Another action is still running.',
      live_paused: 'Live is paused.',
      screen_unavailable: 'The window in front cannot be seen right now.',
      actions_disabled: 'Acting is turned off in the settings.',
      show_mode: 'This session only shows. Switch it to Act.',
      not_found: 'That control is not on the screen.',
      cancelled: 'Cancelled.',
      approval_expired: 'Nobody approved it in time.',
      protected_app: 'This app or field is protected.',
      person_busy: 'You are using the mouse or keyboard.',
      target_changed: 'The window changed before the action.',
      failed: 'It did not work.',
      act_only: 'Keys and scrolling only in Act mode.',
      locked: 'I stopped: this is a payment or Vault screen. This part is yours.',
    },
  },
  'pt-BR': {
    doing: {
      click: 'Clicando em {label}',
      right_click: 'Abrindo o menu de {label}',
      type: 'Digitando…',
      scroll: 'Rolando {label}',
      point: 'Apontando…',
      show: 'Mostrando {label}',
      find: 'Procurando {label}',
      check: 'Conferindo {label}',
      keys: 'Apertando {label}',
      window_scroll: 'Rolando…',
      open_app: 'Abrindo {label}',
      switch_app: 'Indo para {label}',
      open_url: 'Abrindo site…',
    },
    done: 'Pronto',
    failed: {
      invalid_request: 'Não deu para entender esse pedido.',
      already_handled: 'Isso já foi feito.',
      busy: 'Outra ação ainda está em andamento.',
      live_paused: 'O Live está pausado.',
      screen_unavailable: 'Não dá para ver a janela da frente agora.',
      actions_disabled: 'Agir está desligado nos ajustes.',
      show_mode: 'Esta sessão só mostra. Mude para Agir.',
      not_found: 'Esse controle não está na tela.',
      cancelled: 'Cancelado.',
      approval_expired: 'Ninguém aprovou a tempo.',
      protected_app: 'Este app ou campo é protegido.',
      person_busy: 'Você está usando o mouse ou o teclado.',
      target_changed: 'A janela mudou antes da ação.',
      failed: 'Não deu certo.',
      act_only: 'Teclas e rolagem só no modo Agir.',
      locked: 'Parei: é uma tela de pagamento ou do Cofre. Essa parte é com você.',
    },
  },
  es: {
    doing: {
      click: 'Haciendo clic en {label}',
      right_click: 'Abriendo el menú de {label}',
      type: 'Escribiendo…',
      scroll: 'Desplazando {label}',
      point: 'Señalando…',
      show: 'Mostrando {label}',
      find: 'Buscando {label}',
      check: 'Comprobando {label}',
      keys: 'Pulsando {label}',
      window_scroll: 'Desplazando…',
      open_app: 'Abriendo {label}',
      switch_app: 'Cambiando a {label}',
      open_url: 'Abriendo sitio…',
    },
    done: 'Listo',
    failed: {
      invalid_request: 'No se pudo entender esa petición.',
      already_handled: 'Eso ya se hizo.',
      busy: 'Otra acción sigue en curso.',
      live_paused: 'Live está en pausa.',
      screen_unavailable: 'Ahora no se ve la ventana de delante.',
      actions_disabled: 'Actuar está desactivado en los ajustes.',
      show_mode: 'Esta sesión solo muestra. Cámbiala a Actuar.',
      not_found: 'Ese control no está en la pantalla.',
      cancelled: 'Cancelado.',
      approval_expired: 'Nadie lo aprobó a tiempo.',
      protected_app: 'Esta app o este campo está protegido.',
      person_busy: 'Estás usando el ratón o el teclado.',
      target_changed: 'La ventana cambió antes de la acción.',
      failed: 'No funcionó.',
      act_only: 'Teclas y desplazamiento solo en el modo Actuar.',
      locked: 'Me detuve: es una pantalla de pago o del Cofre. Esta parte es tuya.',
    },
  },
  fr: {
    doing: {
      click: 'Clic sur {label}',
      right_click: 'Ouverture du menu de {label}',
      type: 'Saisie…',
      scroll: 'Défilement de {label}',
      point: 'Pointage…',
      show: 'Affichage de {label}',
      find: 'Recherche de {label}',
      check: 'Vérification de {label}',
      keys: 'Appui sur {label}',
      window_scroll: 'Défilement…',
      open_app: 'Ouverture de {label}',
      switch_app: 'Passage à {label}',
      open_url: 'Ouverture du site…',
    },
    done: 'Terminé',
    failed: {
      invalid_request: 'Cette demande n’a pas pu être comprise.',
      already_handled: 'C’est déjà fait.',
      busy: 'Une autre action est encore en cours.',
      live_paused: 'Live est en pause.',
      screen_unavailable: 'La fenêtre au premier plan n’est pas visible pour le moment.',
      actions_disabled: 'Agir est désactivé dans les réglages.',
      show_mode: 'Cette session ne fait que montrer. Passez-la en Agir.',
      not_found: 'Ce contrôle n’est pas à l’écran.',
      cancelled: 'Annulé.',
      approval_expired: 'Personne ne l’a approuvé à temps.',
      protected_app: 'Cette app ou ce champ est protégé.',
      person_busy: 'Vous utilisez la souris ou le clavier.',
      target_changed: 'La fenêtre a changé avant l’action.',
      failed: 'Cela n’a pas fonctionné.',
      act_only: 'Touches et défilement seulement en mode Agir.',
      locked:
        'Je me suis arrêté : c’est un écran de paiement ou du Coffre. Cette partie est pour vous.',
    },
  },
  'zh-TW': {
    doing: {
      click: '正在點按 {label}',
      right_click: '正在打開 {label} 的選單',
      type: '正在輸入…',
      scroll: '正在捲動 {label}',
      point: '正在指出…',
      show: '正在顯示 {label}',
      find: '正在尋找 {label}',
      check: '正在確認 {label}',
      keys: '正在按下 {label}',
      window_scroll: '正在捲動…',
      open_app: '正在打開 {label}',
      switch_app: '正在切換到 {label}',
      open_url: '正在打開網站…',
    },
    done: '完成',
    failed: {
      invalid_request: '無法理解這個請求。',
      already_handled: '這已經做過了。',
      busy: '另一個動作仍在進行中。',
      live_paused: 'Live 已暫停。',
      screen_unavailable: '目前看不到最前面的視窗。',
      actions_disabled: '設定中已關閉「執行」。',
      show_mode: '這個工作階段只會顯示。請切換到「執行」。',
      not_found: '畫面上沒有這個控制項。',
      cancelled: '已取消。',
      approval_expired: '沒有人及時核准。',
      protected_app: '這個 App 或欄位受到保護。',
      person_busy: '你正在使用滑鼠或鍵盤。',
      target_changed: '視窗在動作前已改變。',
      failed: '沒有成功。',
      act_only: '按鍵和捲動只能在「執行」模式使用。',
      locked: '我停下來了：這是付款或保險箱畫面。這部分請你來。',
    },
  },
  'zh-CN': {
    doing: {
      click: '正在点击 {label}',
      right_click: '正在打开 {label} 的菜单',
      type: '正在输入…',
      scroll: '正在滚动 {label}',
      point: '正在指出…',
      show: '正在显示 {label}',
      find: '正在查找 {label}',
      check: '正在确认 {label}',
      keys: '正在按下 {label}',
      window_scroll: '正在滚动…',
      open_app: '正在打开 {label}',
      switch_app: '正在切换到 {label}',
      open_url: '正在打开网站…',
    },
    done: '完成',
    failed: {
      invalid_request: '无法理解这个请求。',
      already_handled: '这已经做过了。',
      busy: '另一个操作仍在进行中。',
      live_paused: 'Live 已暂停。',
      screen_unavailable: '现在看不到最前面的窗口。',
      actions_disabled: '设置中已关闭“执行”。',
      show_mode: '这个会话只做展示。请切换到“执行”。',
      not_found: '屏幕上没有这个控件。',
      cancelled: '已取消。',
      approval_expired: '没有人及时批准。',
      protected_app: '这个应用或字段受保护。',
      person_busy: '你正在使用鼠标或键盘。',
      target_changed: '窗口在操作前已改变。',
      failed: '没有成功。',
      act_only: '按键和滚动只能在“执行”模式使用。',
      locked: '我停下来了：这是付款或保险箱页面。这部分请你来。',
    },
  },
  ja: {
    doing: {
      click: '{label} をクリック中',
      right_click: '{label} のメニューを開いています',
      type: '入力中…',
      scroll: '{label} をスクロール中',
      point: '指し示しています…',
      show: '{label} を表示中',
      find: '{label} を探しています',
      check: '{label} を確認中',
      keys: '{label} を押しています',
      window_scroll: 'スクロール中…',
      open_app: '{label} を開いています',
      switch_app: '{label} に切り替えています',
      open_url: 'サイトを開いています…',
    },
    done: '完了',
    failed: {
      invalid_request: 'この依頼を理解できませんでした。',
      already_handled: 'それはもう済んでいます。',
      busy: '別の操作がまだ実行中です。',
      live_paused: 'Live は一時停止中です。',
      screen_unavailable: '今は手前のウインドウが見えません。',
      actions_disabled: '設定で実行モードがオフになっています。',
      show_mode: 'このセッションは表示のみです。実行モードに切り替えてください。',
      not_found: 'そのコントロールは画面にありません。',
      cancelled: 'キャンセルしました。',
      approval_expired: '時間内に承認されませんでした。',
      protected_app: 'このアプリまたは欄は保護されています。',
      person_busy: 'マウスかキーボードを使用中です。',
      target_changed: '操作の前にウインドウが変わりました。',
      failed: 'うまくいきませんでした。',
      act_only: 'キー操作とスクロールは実行モードでのみ使えます。',
      locked: '停止しました：支払いまたは保管庫の画面です。ここはあなたが操作してください。',
    },
  },
  ko: {
    doing: {
      click: '{label} 클릭 중',
      right_click: '{label} 메뉴 여는 중',
      type: '입력 중…',
      scroll: '{label} 스크롤 중',
      point: '가리키는 중…',
      show: '{label} 표시 중',
      find: '{label} 찾는 중',
      check: '{label} 확인 중',
      keys: '{label} 누르는 중',
      window_scroll: '스크롤 중…',
      open_app: '{label} 여는 중',
      switch_app: '{label}(으)로 전환 중',
      open_url: '사이트 여는 중…',
    },
    done: '완료',
    failed: {
      invalid_request: '이 요청을 이해하지 못했습니다.',
      already_handled: '이미 처리했습니다.',
      busy: '다른 작업이 아직 진행 중입니다.',
      live_paused: 'Live가 일시 중지되었습니다.',
      screen_unavailable: '지금은 앞쪽 창이 보이지 않습니다.',
      actions_disabled: '설정에서 실행이 꺼져 있습니다.',
      show_mode: '이 세션은 보여 주기만 합니다. 실행으로 바꿔 주세요.',
      not_found: '그 컨트롤이 화면에 없습니다.',
      cancelled: '취소했습니다.',
      approval_expired: '제때 승인되지 않았습니다.',
      protected_app: '이 앱이나 입력란은 보호되어 있습니다.',
      person_busy: '마우스나 키보드를 사용하고 있습니다.',
      target_changed: '작업 전에 창이 바뀌었습니다.',
      failed: '잘 되지 않았습니다.',
      act_only: '키 입력과 스크롤은 실행 모드에서만 됩니다.',
      locked: '멈췄습니다: 결제 또는 금고 화면입니다. 이 부분은 직접 해 주세요.',
    },
  },
  th: {
    doing: {
      click: 'กำลังคลิก {label}',
      right_click: 'กำลังเปิดเมนูของ {label}',
      type: 'กำลังพิมพ์…',
      scroll: 'กำลังเลื่อน {label}',
      point: 'กำลังชี้…',
      show: 'กำลังแสดง {label}',
      find: 'กำลังหา {label}',
      check: 'กำลังตรวจ {label}',
      keys: 'กำลังกด {label}',
      window_scroll: 'กำลังเลื่อน…',
      open_app: 'กำลังเปิด {label}',
      switch_app: 'กำลังสลับไปที่ {label}',
      open_url: 'กำลังเปิดเว็บไซต์…',
    },
    done: 'เสร็จแล้ว',
    failed: {
      invalid_request: 'ไม่เข้าใจคำขอนี้',
      already_handled: 'ทำไปแล้ว',
      busy: 'ยังมีอีกการทำงานหนึ่งที่กำลังทำอยู่',
      live_paused: 'Live หยุดชั่วคราวอยู่',
      screen_unavailable: 'ตอนนี้มองไม่เห็นหน้าต่างด้านหน้า',
      actions_disabled: 'การลงมือทำถูกปิดอยู่ในการตั้งค่า',
      show_mode: 'เซสชันนี้แสดงเท่านั้น โปรดเปลี่ยนเป็นลงมือทำ',
      not_found: 'ไม่มีตัวควบคุมนั้นบนหน้าจอ',
      cancelled: 'ยกเลิกแล้ว',
      approval_expired: 'ไม่มีใครอนุมัติทันเวลา',
      protected_app: 'แอปหรือช่องนี้ได้รับการปกป้อง',
      person_busy: 'คุณกำลังใช้เมาส์หรือแป้นพิมพ์',
      target_changed: 'หน้าต่างเปลี่ยนไปก่อนลงมือทำ',
      failed: 'ไม่สำเร็จ',
      act_only: 'กดปุ่มและเลื่อนได้เฉพาะในโหมดลงมือทำ',
      locked: 'หยุดแล้ว: นี่คือหน้าชำระเงินหรือหน้าตู้นิรภัย ส่วนนี้คุณต้องทำเอง',
    },
  },
  id: {
    doing: {
      click: 'Mengeklik {label}',
      right_click: 'Membuka menu {label}',
      type: 'Mengetik…',
      scroll: 'Menggulir {label}',
      point: 'Menunjuk…',
      show: 'Menampilkan {label}',
      find: 'Mencari {label}',
      check: 'Memeriksa {label}',
      keys: 'Menekan {label}',
      window_scroll: 'Menggulir…',
      open_app: 'Membuka {label}',
      switch_app: 'Beralih ke {label}',
      open_url: 'Membuka situs…',
    },
    done: 'Selesai',
    failed: {
      invalid_request: 'Permintaan itu tidak dapat dipahami.',
      already_handled: 'Itu sudah dilakukan.',
      busy: 'Tindakan lain masih berjalan.',
      live_paused: 'Live sedang dijeda.',
      screen_unavailable: 'Jendela di depan tidak terlihat sekarang.',
      actions_disabled: 'Bertindak dimatikan di pengaturan.',
      show_mode: 'Sesi ini hanya menunjukkan. Ubah ke Bertindak.',
      not_found: 'Kontrol itu tidak ada di layar.',
      cancelled: 'Dibatalkan.',
      approval_expired: 'Tidak ada yang menyetujui tepat waktu.',
      protected_app: 'Aplikasi atau kolom ini dilindungi.',
      person_busy: 'Anda sedang memakai mouse atau keyboard.',
      target_changed: 'Jendela berubah sebelum tindakan.',
      failed: 'Tidak berhasil.',
      act_only: 'Tombol dan gulir hanya di mode Bertindak.',
      locked: 'Saya berhenti: ini layar pembayaran atau Brankas. Bagian ini untuk Anda.',
    },
  },
}

/** Code points of a control's name the step line keeps. */
const LABEL_MAX = 60

/** The step line in the app locale. A label passes the same redaction as an outbound AX label. */
export function liveStepText(line: LiveStepLine, locale: Locale): string {
  const words = LIVE_STEP_COPY[locale] ?? LIVE_STEP_COPY.en

  if (line.kind === 'done') return words.done
  if (line.kind === 'failed') return words.failed[line.reason]
  const label = Array.from(redactAxLabel(line.label)).slice(0, LABEL_MAX).join('').trim()
  const template = words.doing[line.doing]

  return label ? template.replace('{label}', () => label) : template.replace('{label}', '').trim()
}

const KEY_SIGNS: Record<string, string> = {
  cmd: '⌘',
  opt: '⌥',
  ctrl: '⌃',
  shift: '⇧',
  return: '↩',
  enter: '↩',
  tab: '⇥',
  escape: '⎋',
  delete: '⌫',
  backspace: '⌫',
  forwarddelete: '⌦',
  space: '␣',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
}

/** The step line of a direct step: the keys as signs, the app as named, never the address. */
export function directLine(step: LiveDirectStep): LiveStepLine {
  const label =
    step.action === 'keys'
      ? step.keys
          .split('+')
          .map((part) => KEY_SIGNS[part] ?? part.toUpperCase())
          .join('')
      : step.action === 'open_app' || step.action === 'switch_app'
        ? step.app
        : ''

  return { kind: 'doing', doing: step.action, label }
}
