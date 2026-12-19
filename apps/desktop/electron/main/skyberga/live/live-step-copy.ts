// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- one catalog: the step words of all 10 app locales */
import { redactAxLabel } from '../../mexerica/skyberga/decision-redaction.ts'
import type { Locale } from './live-indicator-copy.ts'
import type { ToolRefusal } from './live-transport.ts'

export type LiveDoing =
  'click' | 'right_click' | 'type' | 'scroll' | 'point' | 'show' | 'find' | 'check'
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
