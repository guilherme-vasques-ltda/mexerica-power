// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- one catalog: the step words of all 10 app locales */
import { basename } from 'node:path'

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
  | 'draw'
  | 'show'
  | 'find'
  | 'check'
  | 'make'
  | Exclude<
      LiveDirectStep['action'],
      | 'menu'
      | 'name_text'
      | 'move_file'
      | 'find_files'
      | 'read_file'
      | 'write_file'
      | 'mac_setting'
      | 'switch_window'
      | 'see_window'
      | 'click_seen'
    >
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
      make: 'Creating {label}',
      scroll: 'Scrolling {label}',
      point: 'Pointing…',
      draw: 'Drawing…',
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
      apps_off: 'Acting needs “Open and use apps” on, in Computer settings.',
      show_mode: 'This session only shows. Switch it to Act.',
      not_found: 'That control is not on the screen.',
      app_unsure:
        'I am not sure which app that is. Open it yourself and I will carry on from there.',
      cancelled: 'Cancelled.',
      approval_expired: 'Nobody approved it in time.',
      protected_app: 'This app or field is protected.',
      macos_asks:
        'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.',
      person_busy: 'You are using the mouse or keyboard.',
      target_changed: 'The window was not as expected.',
      unconfirmed: 'I could not confirm it worked.',
      failed: 'It did not work.',
      act_only: 'Keys and scrolling only in Act mode.',
      locked:
        'I stopped: this is a payment, the Vault or a message with something I can’t show you. This part is yours.',
    },
  },
  'pt-BR': {
    doing: {
      click: 'Clicando em {label}',
      right_click: 'Abrindo o menu de {label}',
      type: 'Digitando…',
      make: 'Criando {label}',
      scroll: 'Rolando {label}',
      point: 'Apontando…',
      draw: 'Desenhando…',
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
      apps_off: 'Para agir, ligue “Abrir e usar apps” em Configurações do computador.',
      show_mode: 'Esta sessão só mostra. Mude para Agir.',
      not_found: 'Esse controle não está na tela.',
      app_unsure: 'Não tenho certeza de qual app é esse. Abra você e eu continuo dali.',
      cancelled: 'Cancelado.',
      approval_expired: 'Ninguém aprovou a tempo.',
      protected_app: 'Este app ou campo é protegido.',
      macos_asks:
        'O macOS está perguntando se o Mexerica pode controlar o System Events. Responda você e peça de novo.',
      person_busy: 'Você está usando o mouse ou o teclado.',
      target_changed: 'A janela não estava como o esperado.',
      unconfirmed: 'Não consegui confirmar se deu certo.',
      failed: 'Não deu certo.',
      act_only: 'Teclas e rolagem só no modo Agir.',
      locked:
        'Parei: é um pagamento, o Cofre ou uma mensagem com algo que não consigo mostrar. Essa parte é com você.',
    },
  },
  es: {
    doing: {
      click: 'Haciendo clic en {label}',
      right_click: 'Abriendo el menú de {label}',
      type: 'Escribiendo…',
      make: 'Creando {label}',
      scroll: 'Desplazando {label}',
      point: 'Señalando…',
      draw: 'Dibujando…',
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
      apps_off:
        'Para actuar, activa “Abrir y usar aplicaciones” en Configuración de la computadora.',
      show_mode: 'Esta sesión solo muestra. Cámbiala a Actuar.',
      not_found: 'Ese control no está en la pantalla.',
      app_unsure: 'No sé con certeza qué app es. Ábrela tú y yo sigo desde ahí.',
      cancelled: 'Cancelado.',
      approval_expired: 'Nadie lo aprobó a tiempo.',
      protected_app: 'Esta app o este campo está protegido.',
      macos_asks:
        'macOS pregunta si Mexerica puede controlar System Events. Respóndelo tú y vuelve a pedírmelo.',
      person_busy: 'Estás usando el ratón o el teclado.',
      target_changed: 'La ventana no estaba como se esperaba.',
      unconfirmed: 'No pude confirmar que funcionara.',
      failed: 'No funcionó.',
      act_only: 'Teclas y desplazamiento solo en el modo Actuar.',
      locked:
        'Me detuve: es un pago, el Cofre o un mensaje con algo que no puedo mostrarte. Esta parte es tuya.',
    },
  },
  fr: {
    doing: {
      click: 'Clic sur {label}',
      right_click: 'Ouverture du menu de {label}',
      type: 'Saisie…',
      make: 'Création de {label}',
      scroll: 'Défilement de {label}',
      point: 'Pointage…',
      draw: 'Dessin en cours…',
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
      apps_off:
        'Pour agir, activez « Ouvrir et utiliser des applications » dans Paramètres de l’ordinateur.',
      show_mode: 'Cette session ne fait que montrer. Passez-la en Agir.',
      not_found: 'Ce contrôle n’est pas à l’écran.',
      app_unsure:
        'Je ne sais pas avec certitude de quelle app il s’agit. Ouvrez-la et je continue.',
      cancelled: 'Annulé.',
      approval_expired: 'Personne ne l’a approuvé à temps.',
      protected_app: 'Cette app ou ce champ est protégé.',
      macos_asks:
        'macOS demande si Mexerica peut contrôler System Events. Répondez vous-même, puis redemandez-moi.',
      person_busy: 'Vous utilisez la souris ou le clavier.',
      target_changed: 'La fenêtre n’était pas comme prévu.',
      unconfirmed: 'Je n’ai pas pu confirmer le résultat.',
      failed: 'Cela n’a pas fonctionné.',
      act_only: 'Touches et défilement seulement en mode Agir.',
      locked:
        'Je me suis arrêté : c’est un paiement, le Coffre ou un message avec un élément que je ne peux pas vous montrer. Cette partie est pour vous.',
    },
  },
  'zh-TW': {
    doing: {
      click: '正在點按 {label}',
      right_click: '正在打開 {label} 的選單',
      type: '正在輸入…',
      make: '正在建立 {label}',
      scroll: '正在捲動 {label}',
      point: '正在指出…',
      draw: '正在繪圖…',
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
      apps_off: '要執行動作，請在「電腦設定」中開啟「開啟並使用應用程式」。',
      show_mode: '這個工作階段只會顯示。請切換到「執行」。',
      not_found: '畫面上沒有這個控制項。',
      app_unsure: '我不確定這是哪個 App。請你自己打開，我再接著做。',
      cancelled: '已取消。',
      approval_expired: '沒有人及時核准。',
      protected_app: '這個 App 或欄位受到保護。',
      macos_asks:
        'macOS 正在詢問是否允許 Mexerica 控制 System Events。請您自己回答，然後再說一次。',
      person_busy: '你正在使用滑鼠或鍵盤。',
      target_changed: '視窗與預期不同。',
      unconfirmed: '我無法確認是否成功。',
      failed: '沒有成功。',
      act_only: '按鍵和捲動只能在「執行」模式使用。',
      locked: '我停下來了：這是付款、保險箱，或訊息中有我無法顯示的內容。這部分請你來。',
    },
  },
  'zh-CN': {
    doing: {
      click: '正在点击 {label}',
      right_click: '正在打开 {label} 的菜单',
      type: '正在输入…',
      make: '正在创建 {label}',
      scroll: '正在滚动 {label}',
      point: '正在指出…',
      draw: '正在绘制…',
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
      apps_off: '要执行操作，请在“电脑设置”中打开“打开并使用应用”。',
      show_mode: '这个会话只做展示。请切换到“执行”。',
      not_found: '屏幕上没有这个控件。',
      app_unsure: '我不确定这是哪个应用。请你自己打开，我再接着做。',
      cancelled: '已取消。',
      approval_expired: '没有人及时批准。',
      protected_app: '这个应用或字段受保护。',
      macos_asks:
        'macOS 正在询问是否允许 Mexerica 控制 System Events。请您自己回答，然后再说一次。',
      person_busy: '你正在使用鼠标或键盘。',
      target_changed: '窗口与预期不一致。',
      unconfirmed: '我无法确认是否成功。',
      failed: '没有成功。',
      act_only: '按键和滚动只能在“执行”模式使用。',
      locked: '我停下来了：这是付款、保险箱，或消息中有我无法显示的内容。这部分请你来。',
    },
  },
  ja: {
    doing: {
      click: '{label} をクリック中',
      right_click: '{label} のメニューを開いています',
      type: '入力中…',
      make: '{label} を作成中',
      scroll: '{label} をスクロール中',
      point: '指し示しています…',
      draw: '描いています…',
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
      apps_off:
        '操作するには、「コンピューターの設定」で「アプリを開いて使う」をオンにしてください。',
      show_mode: 'このセッションは表示のみです。実行モードに切り替えてください。',
      not_found: 'そのコントロールは画面にありません。',
      app_unsure: 'どのアプリか確信が持てません。ご自身で開いていただければ、続きを行います。',
      cancelled: 'キャンセルしました。',
      approval_expired: '時間内に承認されませんでした。',
      protected_app: 'このアプリまたは欄は保護されています。',
      macos_asks:
        'macOS が、Mexerica に System Events の制御を許可するか確認しています。ご自身で答えてから、もう一度頼んでください。',
      person_busy: 'マウスかキーボードを使用中です。',
      target_changed: 'ウインドウが想定と違っていました。',
      unconfirmed: 'うまくいったか確認できませんでした。',
      failed: 'うまくいきませんでした。',
      act_only: 'キー操作とスクロールは実行モードでのみ使えます。',
      locked:
        '停止しました：支払い、保管庫、または表示できない内容を含むメッセージです。ここはあなたが操作してください。',
    },
  },
  ko: {
    doing: {
      click: '{label} 클릭 중',
      right_click: '{label} 메뉴 여는 중',
      type: '입력 중…',
      make: '{label} 만드는 중',
      scroll: '{label} 스크롤 중',
      point: '가리키는 중…',
      draw: '그리는 중…',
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
      apps_off: '실행하려면 컴퓨터 설정에서 ‘앱 열고 사용하기’를 켜 주세요.',
      show_mode: '이 세션은 보여 주기만 합니다. 실행으로 바꿔 주세요.',
      not_found: '그 컨트롤이 화면에 없습니다.',
      app_unsure: '어떤 앱인지 확실하지 않습니다. 직접 열어 주시면 이어서 하겠습니다.',
      cancelled: '취소했습니다.',
      approval_expired: '제때 승인되지 않았습니다.',
      protected_app: '이 앱이나 입력란은 보호되어 있습니다.',
      macos_asks:
        'macOS가 Mexerica의 System Events 제어를 허용할지 묻고 있습니다. 직접 답한 다음 다시 요청하세요.',
      person_busy: '마우스나 키보드를 사용하고 있습니다.',
      target_changed: '창이 예상과 달랐습니다.',
      unconfirmed: '잘 되었는지 확인하지 못했습니다.',
      failed: '잘 되지 않았습니다.',
      act_only: '키 입력과 스크롤은 실행 모드에서만 됩니다.',
      locked:
        '멈췄습니다: 결제나 금고 화면이거나, 보여 드릴 수 없는 내용이 든 메시지입니다. 이 부분은 직접 해 주세요.',
    },
  },
  th: {
    doing: {
      click: 'กำลังคลิก {label}',
      right_click: 'กำลังเปิดเมนูของ {label}',
      type: 'กำลังพิมพ์…',
      make: 'กำลังสร้าง {label}',
      scroll: 'กำลังเลื่อน {label}',
      point: 'กำลังชี้…',
      draw: 'กำลังวาด…',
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
      apps_off: 'หากต้องการลงมือทำ ให้เปิด “เปิดและใช้แอป” ในการตั้งค่าคอมพิวเตอร์',
      show_mode: 'เซสชันนี้แสดงเท่านั้น โปรดเปลี่ยนเป็นลงมือทำ',
      not_found: 'ไม่มีตัวควบคุมนั้นบนหน้าจอ',
      app_unsure: 'ไม่แน่ใจว่าเป็นแอปไหน เปิดแอปเองก่อน แล้วจะทำต่อให้',
      cancelled: 'ยกเลิกแล้ว',
      approval_expired: 'ไม่มีใครอนุมัติทันเวลา',
      protected_app: 'แอปหรือช่องนี้ได้รับการปกป้อง',
      macos_asks:
        'macOS กำลังถามว่าจะให้ Mexerica ควบคุม System Events ได้หรือไม่ โปรดตอบเอง แล้วขออีกครั้ง',
      person_busy: 'คุณกำลังใช้เมาส์หรือแป้นพิมพ์',
      target_changed: 'หน้าต่างไม่เป็นอย่างที่คาดไว้',
      unconfirmed: 'ยืนยันไม่ได้ว่าสำเร็จหรือไม่',
      failed: 'ไม่สำเร็จ',
      act_only: 'กดปุ่มและเลื่อนได้เฉพาะในโหมดลงมือทำ',
      locked:
        'หยุดแล้ว: นี่คือการชำระเงิน ตู้นิรภัย หรือข้อความที่มีสิ่งที่แสดงให้คุณดูไม่ได้ ส่วนนี้คุณต้องทำเอง',
    },
  },
  id: {
    doing: {
      click: 'Mengeklik {label}',
      right_click: 'Membuka menu {label}',
      type: 'Mengetik…',
      make: 'Membuat {label}',
      scroll: 'Menggulir {label}',
      point: 'Menunjuk…',
      draw: 'Menggambar…',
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
      apps_off: 'Untuk bertindak, nyalakan “Buka dan gunakan aplikasi” di Pengaturan komputer.',
      show_mode: 'Sesi ini hanya menunjukkan. Ubah ke Bertindak.',
      not_found: 'Kontrol itu tidak ada di layar.',
      app_unsure: 'Saya tidak yakin aplikasi mana itu. Buka sendiri, lalu saya lanjutkan.',
      cancelled: 'Dibatalkan.',
      approval_expired: 'Tidak ada yang menyetujui tepat waktu.',
      protected_app: 'Aplikasi atau kolom ini dilindungi.',
      macos_asks:
        'macOS bertanya apakah Mexerica boleh mengontrol System Events. Jawab sendiri, lalu minta lagi.',
      person_busy: 'Anda sedang memakai mouse atau keyboard.',
      target_changed: 'Jendelanya tidak seperti yang diperkirakan.',
      unconfirmed: 'Saya tidak bisa memastikan hasilnya.',
      failed: 'Tidak berhasil.',
      act_only: 'Tombol dan gulir hanya di mode Bertindak.',
      locked:
        'Saya berhenti: ini pembayaran, Brankas, atau pesan berisi sesuatu yang tidak bisa saya tampilkan. Bagian ini untuk Anda.',
    },
  },
  'es-AR': {
    doing: {
      click: 'Haciendo clic en {label}',
      right_click: 'Abriendo el menú de {label}',
      type: 'Escribiendo…',
      make: 'Creando {label}',
      scroll: 'Desplazando {label}',
      point: 'Señalando…',
      draw: 'Dibujando…',
      show: 'Mostrando {label}',
      find: 'Buscando {label}',
      check: 'Revisando {label}',
      keys: 'Pulsando {label}',
      window_scroll: 'Desplazando…',
      open_app: 'Abriendo {label}',
      switch_app: 'Cambiando a {label}',
      open_url: 'Abriendo sitio…',
    },
    done: 'Listo',
    failed: {
      invalid_request: 'No se pudo entender ese pedido.',
      already_handled: 'Eso ya se hizo.',
      busy: 'Otra acción sigue en curso.',
      live_paused: 'Live está en pausa.',
      screen_unavailable: 'Ahora no se ve la ventana de adelante.',
      actions_disabled: 'Actuar está desactivado en los ajustes.',
      apps_off:
        'Para actuar, activá “Abrir y usar aplicaciones” en Configuración de la computadora.',
      show_mode: 'Esta sesión solo muestra. Cambiala a Actuar.',
      not_found: 'Ese control no está en la pantalla.',
      app_unsure: 'No sé con certeza qué app es. Abrila vos y yo sigo desde ahí.',
      cancelled: 'Cancelado.',
      approval_expired: 'Nadie lo aprobó a tiempo.',
      protected_app: 'Esta app o este campo está protegido.',
      macos_asks:
        'macOS pregunta si Mexerica puede controlar System Events. Respondelo vos y volvé a pedírmelo.',
      person_busy: 'Estás usando el mouse o el teclado.',
      target_changed: 'La ventana no estaba como se esperaba.',
      unconfirmed: 'No pude confirmar si funcionó.',
      failed: 'No funcionó.',
      act_only: 'Teclas y desplazamiento solo en el modo Actuar.',
      locked:
        'Frené: es un pago, la Bóveda o un mensaje con algo que no puedo mostrarte. Esta parte es tuya.',
    },
  },
  'pt-PT': {
    doing: {
      click: 'A clicar em {label}',
      right_click: 'A abrir o menu de {label}',
      type: 'A escrever…',
      make: 'A criar {label}',
      scroll: 'A deslocar {label}',
      point: 'A apontar…',
      draw: 'A desenhar…',
      show: 'A mostrar {label}',
      find: 'A procurar {label}',
      check: 'A verificar {label}',
      keys: 'A premir {label}',
      window_scroll: 'A deslocar…',
      open_app: 'A abrir {label}',
      switch_app: 'A mudar para {label}',
      open_url: 'A abrir site…',
    },
    done: 'Concluído',
    failed: {
      invalid_request: 'Não foi possível compreender esse pedido.',
      already_handled: 'Isso já foi feito.',
      busy: 'Outra ação ainda está em curso.',
      live_paused: 'O Live está em pausa.',
      screen_unavailable: 'Não é possível ver a janela da frente agora.',
      actions_disabled: 'Agir está desativado nas definições.',
      apps_off: 'Para agir, ative “Abrir e usar apps” em Definições do computador.',
      show_mode: 'Esta sessão apenas mostra. Mude para Agir.',
      not_found: 'Esse controlo não está no ecrã.',
      app_unsure: 'Não tenho a certeza de que app se trata. Abra-a e eu continuo a partir daí.',
      cancelled: 'Cancelado.',
      approval_expired: 'Ninguém aprovou a tempo.',
      protected_app: 'Esta app ou campo está protegido.',
      macos_asks:
        'O macOS está a perguntar se o Mexerica pode controlar o System Events. Responda você e peça de novo.',
      person_busy: 'Está a usar o rato ou o teclado.',
      target_changed: 'A janela não estava como o esperado.',
      unconfirmed: 'Não consegui confirmar se resultou.',
      failed: 'Não funcionou.',
      act_only: 'Teclas e deslocamento apenas no modo Agir.',
      locked:
        'Parei: é um pagamento, o Cofre ou uma mensagem com algo que não consigo mostrar. Esta parte é consigo.',
    },
  },
  hi: {
    doing: {
      click: '{label} पर क्लिक हो रहा है',
      right_click: '{label} का मेनू खोला जा रहा है',
      type: 'टाइप हो रहा है…',
      make: '{label} बनाया जा रहा है',
      scroll: '{label} स्क्रॉल हो रहा है',
      point: 'दिखाया जा रहा है…',
      draw: 'चित्र बना रहा है…',
      show: '{label} दिखा रहा है',
      find: '{label} खोजा जा रहा है',
      check: '{label} जाँचा जा रहा है',
      keys: '{label} दबाया जा रहा है',
      window_scroll: 'स्क्रॉल हो रहा है…',
      open_app: '{label} खुल रहा है',
      switch_app: '{label} पर जा रहे हैं',
      open_url: 'वेबसाइट खुल रही है…',
    },
    done: 'हो गया',
    failed: {
      invalid_request: 'उस अनुरोध को समझा नहीं जा सका।',
      already_handled: 'वह पहले ही हो चुका है।',
      busy: 'एक और कार्रवाई अभी चल रही है।',
      live_paused: 'Live रुका हुआ है।',
      screen_unavailable: 'सामने वाली विंडो अभी दिखाई नहीं दे रही।',
      actions_disabled: 'सेटिंग्स में काम करना बंद है।',
      apps_off: 'काम करने के लिए, कंप्यूटर सेटिंग्स में “ऐप्स खोलें और उपयोग करें” चालू करें।',
      show_mode: 'यह सत्र केवल दिखाता है। इसे काम करें मोड में बदलें।',
      not_found: 'वह नियंत्रण स्क्रीन पर नहीं है।',
      app_unsure: 'मुझे पक्का नहीं पता कि यह कौन-सा ऐप है। इसे आप खोलें, फिर मैं आगे बढ़ूँगा।',
      cancelled: 'रद्द किया गया।',
      approval_expired: 'समय पर किसी ने मंज़ूरी नहीं दी।',
      protected_app: 'यह ऐप या फ़ील्ड सुरक्षित है।',
      macos_asks:
        'macOS पूछ रहा है कि क्या Mexerica, System Events को नियंत्रित कर सकता है। इसका जवाब आप दें, फिर मुझसे दोबारा कहें।',
      person_busy: 'आप माउस या कीबोर्ड का उपयोग कर रहे हैं।',
      target_changed: 'विंडो वैसी नहीं थी जैसी अपेक्षित थी।',
      unconfirmed: 'मैं पक्का नहीं कर पाया कि यह हुआ या नहीं।',
      failed: 'यह काम नहीं किया।',
      act_only: 'कुंजियाँ और स्क्रॉल केवल काम करें मोड में।',
      locked:
        'मैं रुक गया: यह भुगतान, वॉल्ट या ऐसा संदेश है जिसमें कुछ है जो मैं आपको दिखा नहीं सकता। यह हिस्सा आपका है।',
    },
  },
  it: {
    doing: {
      click: 'Clic su {label}',
      right_click: 'Apertura del menu di {label}',
      type: 'Scrittura…',
      make: 'Creazione di {label}',
      scroll: 'Scorrimento di {label}',
      point: 'Indicazione…',
      draw: 'Sto disegnando…',
      show: 'Visualizzazione di {label}',
      find: 'Ricerca di {label}',
      check: 'Verifica di {label}',
      keys: 'Pressione di {label}',
      window_scroll: 'Scorrimento…',
      open_app: 'Apertura di {label}',
      switch_app: 'Passaggio a {label}',
      open_url: 'Apertura del sito…',
    },
    done: 'Fatto',
    failed: {
      invalid_request: 'Impossibile comprendere la richiesta.',
      already_handled: 'È già stato fatto.',
      busy: 'Un’altra azione è ancora in corso.',
      live_paused: 'Live è in pausa.',
      screen_unavailable: 'La finestra in primo piano non è visibile ora.',
      actions_disabled: 'Agisci è disattivato nelle impostazioni.',
      apps_off: 'Per agire, attiva «Apri e usa le app» in Impostazioni del computer.',
      show_mode: 'Questa sessione mostra soltanto. Passa ad Agisci.',
      not_found: 'Quel controllo non è sullo schermo.',
      app_unsure: 'Non so con certezza quale app sia. Aprila tu e io continuo da lì.',
      cancelled: 'Annullato.',
      approval_expired: 'Nessuno ha approvato in tempo.',
      protected_app: 'Questa app o questo campo è protetto.',
      macos_asks:
        'macOS chiede se Mexerica può controllare System Events. Rispondi tu, poi chiedimelo di nuovo.',
      person_busy: 'Stai usando il mouse o la tastiera.',
      target_changed: 'La finestra non era come previsto.',
      unconfirmed: 'Non ho potuto confermare il risultato.',
      failed: 'Non ha funzionato.',
      act_only: 'Tasti e scorrimento solo in modalità Agisci.',
      locked:
        'Mi sono fermato: è un pagamento, la Cassaforte o un messaggio con qualcosa che non posso mostrarti. Tocca a te.',
    },
  },
  bn: {
    doing: {
      click: '{label}-এ ক্লিক করা হচ্ছে',
      right_click: '{label}-এর মেনু খোলা হচ্ছে',
      type: 'টাইপ করা হচ্ছে…',
      make: '{label} তৈরি করা হচ্ছে',
      scroll: '{label} স্ক্রল করা হচ্ছে',
      point: 'দেখানো হচ্ছে…',
      draw: 'আঁকা হচ্ছে…',
      show: '{label} দেখানো হচ্ছে',
      find: '{label} খোঁজা হচ্ছে',
      check: '{label} যাচাই করা হচ্ছে',
      keys: '{label} চাপা হচ্ছে',
      window_scroll: 'স্ক্রল করা হচ্ছে…',
      open_app: '{label} খোলা হচ্ছে',
      switch_app: '{label}-এ যাওয়া হচ্ছে',
      open_url: 'ওয়েবসাইট খোলা হচ্ছে…',
    },
    done: 'সম্পন্ন',
    failed: {
      invalid_request: 'অনুরোধটি বোঝা যায়নি।',
      already_handled: 'এটি আগেই করা হয়েছে।',
      busy: 'আরেকটি কাজ এখনো চলছে।',
      live_paused: 'Live স্থগিত আছে।',
      screen_unavailable: 'সামনের উইন্ডোটি এখন দেখা যাচ্ছে না।',
      actions_disabled: 'সেটিংসে কাজ করা বন্ধ আছে।',
      apps_off: 'কাজ করতে, কম্পিউটার সেটিংসে “অ্যাপগুলি খুলুন এবং ব্যবহার করুন” চালু করুন।',
      show_mode: 'এই সেশন শুধু দেখায়। কাজ করুন মোডে যান।',
      not_found: 'ওই কন্ট্রোলটি স্ক্রিনে নেই।',
      app_unsure: 'এটি কোন অ্যাপ, আমি নিশ্চিত নই। আপনি নিজে খুলুন, তারপর আমি এগিয়ে যাব।',
      cancelled: 'বাতিল হয়েছে।',
      approval_expired: 'সময়ের মধ্যে কেউ অনুমোদন করেননি।',
      protected_app: 'এই অ্যাপ বা ক্ষেত্রটি সুরক্ষিত।',
      macos_asks:
        'macOS জানতে চাইছে Mexerica System Events নিয়ন্ত্রণ করতে পারবে কি না। উত্তরটা আপনি দিন, তারপর আমাকে আবার বলুন।',
      person_busy: 'আপনি মাউস বা কীবোর্ড ব্যবহার করছেন।',
      target_changed: 'উইন্ডোটি প্রত্যাশামতো ছিল না।',
      unconfirmed: 'কাজটি হয়েছে কি না নিশ্চিত করতে পারিনি।',
      failed: 'এটি কাজ করেনি।',
      act_only: 'কী ও স্ক্রল শুধু কাজ করুন মোডে।',
      locked:
        'আমি থেমে গেছি: এটি পেমেন্ট, ভল্ট বা এমন একটি বার্তা যাতে এমন কিছু আছে যা আমি দেখাতে পারি না। এই অংশটুকু আপনার।',
    },
  },
  ru: {
    doing: {
      click: 'Нажатие на {label}',
      right_click: 'Открытие меню {label}',
      type: 'Ввод текста…',
      make: 'Создаю {label}',
      scroll: 'Прокрутка {label}',
      point: 'Указываю…',
      draw: 'Рисую…',
      show: 'Показываю {label}',
      find: 'Поиск {label}',
      check: 'Проверка {label}',
      keys: 'Нажатие {label}',
      window_scroll: 'Прокрутка…',
      open_app: 'Открытие {label}',
      switch_app: 'Переход к {label}',
      open_url: 'Открытие сайта…',
    },
    done: 'Готово',
    failed: {
      invalid_request: 'Не удалось понять этот запрос.',
      already_handled: 'Это уже сделано.',
      busy: 'Другое действие ещё выполняется.',
      live_paused: 'Live на паузе.',
      screen_unavailable: 'Переднее окно сейчас не видно.',
      actions_disabled: 'Действия отключены в настройках.',
      apps_off:
        'Чтобы действовать, включите «Открывайте и используйте приложения» в настройках компьютера.',
      show_mode: 'Эта сессия только показывает. Переключитесь в режим «Действовать».',
      not_found: 'Этого элемента нет на экране.',
      app_unsure: 'Я не уверен, какое это приложение. Откройте его сами, и я продолжу.',
      cancelled: 'Отменено.',
      approval_expired: 'Никто не успел подтвердить.',
      protected_app: 'Это приложение или поле защищено.',
      macos_asks:
        'macOS спрашивает, может ли Mexerica управлять System Events. Ответьте сами и попросите меня снова.',
      person_busy: 'Вы пользуетесь мышью или клавиатурой.',
      target_changed: 'Окно выглядело не так, как ожидалось.',
      unconfirmed: 'Не удалось подтвердить результат.',
      failed: 'Не сработало.',
      act_only: 'Клавиши и прокрутка доступны только в режиме «Действовать».',
      locked:
        'Я остановился: это оплата, Хранилище или сообщение с тем, что я не могу показать. Дальше — вы.',
    },
  },
  ur: {
    doing: {
      click: '{label} پر کلک ہو رہا ہے',
      right_click: '{label} کا مینو کھل رہا ہے',
      type: 'ٹائپ ہو رہا ہے…',
      make: '{label} بنایا جا رہا ہے',
      scroll: '{label} اسکرول ہو رہا ہے',
      point: 'اشارہ ہو رہا ہے…',
      draw: 'بنایا جا رہا ہے…',
      show: '{label} دکھا رہا ہے',
      find: '{label} تلاش ہو رہا ہے',
      check: '{label} چیک ہو رہا ہے',
      keys: '{label} دبایا جا رہا ہے',
      window_scroll: 'اسکرول ہو رہا ہے…',
      open_app: '{label} کھل رہا ہے',
      switch_app: '{label} پر جا رہا ہے',
      open_url: 'ویب سائٹ کھل رہی ہے…',
    },
    done: 'ہو گیا',
    failed: {
      invalid_request: 'اس درخواست کو سمجھا نہیں جا سکا۔',
      already_handled: 'یہ پہلے ہی ہو چکا ہے۔',
      busy: 'ایک اور عمل ابھی جاری ہے۔',
      live_paused: 'Live رکا ہوا ہے۔',
      screen_unavailable: 'سامنے والی ونڈو ابھی نظر نہیں آ رہی۔',
      actions_disabled: 'ترتیبات میں عمل کرنا بند ہے۔',
      apps_off: 'عمل کرنے کے لیے، کمپیوٹر کی ترتیبات میں “ایپس کھولیں اور استعمال کریں” آن کریں۔',
      show_mode: 'یہ سیشن صرف دکھاتا ہے۔ اسے عمل کریں پر بدلیں۔',
      not_found: 'وہ کنٹرول اسکرین پر نہیں ہے۔',
      app_unsure: 'مجھے یقین نہیں کہ یہ کون سی ایپ ہے۔ آپ خود کھولیں، پھر میں آگے بڑھوں گا۔',
      cancelled: 'منسوخ کر دیا گیا۔',
      approval_expired: 'وقت پر کسی نے منظوری نہیں دی۔',
      protected_app: 'یہ ایپ یا فیلڈ محفوظ ہے۔',
      macos_asks:
        'macOS پوچھ رہا ہے کہ کیا Mexerica، System Events کو کنٹرول کر سکتا ہے۔ اس کا جواب آپ دیں، پھر مجھ سے دوبارہ کہیں۔',
      person_busy: 'آپ ماؤس یا کی بورڈ استعمال کر رہے ہیں۔',
      target_changed: 'ونڈو توقع کے مطابق نہیں تھی۔',
      unconfirmed: 'میں تصدیق نہیں کر سکا کہ یہ کام ہوا یا نہیں۔',
      failed: 'یہ کام نہیں کیا۔',
      act_only: 'بٹن اور اسکرول صرف عمل کریں موڈ میں۔',
      locked:
        'میں رک گیا: یہ ادائیگی، والٹ یا ایسا پیغام ہے جس میں کچھ ایسا ہے جو میں آپ کو دکھا نہیں سکتا۔ یہ حصہ آپ کا ہے۔',
    },
  },
  gn: {
    doing: {
      click: 'Ojeklika {label}',
      right_click: 'Ojepe’a {label} menú',
      type: 'Ojehaihína…',
      make: 'Ojapohína {label}',
      scroll: 'Oñemongu’e {label}',
      point: 'Ojehechaukahína…',
      draw: 'Ahaʼãnga hína…',
      show: 'Ojehechauka {label}',
      find: 'Ojeheka {label}',
      check: 'Ojehechajey {label}',
      keys: 'Ojejopy {label}',
      window_scroll: 'Oñemongu’ehína…',
      open_app: 'Ojepe’a {label}',
      switch_app: 'Ohasa {label}-pe',
      open_url: 'Ojepe’a sitio…',
    },
    done: 'Oĩma',
    failed: {
      invalid_request: 'Ndaikatúi oñentende upe jerure.',
      already_handled: 'Upe ojejapóma.',
      busy: 'Ambue tembiapo oiko gueteri.',
      live_paused: 'Live opyta.',
      screen_unavailable: 'Ventana tenondegua ndojehechái ko’ágã.',
      actions_disabled: 'Ejapo ogue ñemohendápe.',
      apps_off: 'Ejapo hag̃ua, emyandy “Eipe’a ha eipuru umi aplicación” Computadora ñembohekópe.',
      show_mode: 'Ko ñemongeta ohechaukánte. Emoambue Ejapópe.',
      not_found: 'Upe tembiporu ndaipóri pantállape.',
      app_unsure: 'Ndaikuaaporãi mba’e app-pa upéva. Embojuruja nde ha che asegíta upégui.',
      cancelled: 'Ojejoko.',
      approval_expired: 'Avave nomoneĩri ára rire.',
      protected_app: 'Ko app térã renda oñangareko.',
      macos_asks:
        'macOS oporandu ikatúpa Mexerica oñangareko System Events rehe. Embohovái nde voi, upéi ejerure jey chéve.',
      person_busy: 'Reipuruhína mouse térã teklado.',
      target_changed: 'Ventana ndaha’éi oñeha’arõháicha.',
      unconfirmed: 'Ndaikatúi amoañete osẽporãpa.',
      failed: 'Ndoikói.',
      act_only: 'Tekla ha ñemongu’e Ejapo módope añoite.',
      locked:
        'Apyta: kóva ñehepyme’ẽ, Ryru térã marandu oguerekóva mba’e ndaikatúiva ahechauka ndéve. Ko vore ne mba’e.',
    },
  },
  de: {
    doing: {
      click: 'Klicke auf {label}',
      right_click: 'Öffne das Menü von {label}',
      type: 'Tippt…',
      make: '{label} wird erstellt',
      scroll: 'Scrollt {label}',
      point: 'Zeigt…',
      draw: 'Zeichnet…',
      show: 'Zeigt {label}',
      find: 'Sucht {label}',
      check: 'Prüft {label}',
      keys: 'Drückt {label}',
      window_scroll: 'Scrollt…',
      open_app: 'Öffnet {label}',
      switch_app: 'Wechselt zu {label}',
      open_url: 'Öffnet Website…',
    },
    done: 'Fertig',
    failed: {
      invalid_request: 'Diese Anfrage wurde nicht verstanden.',
      already_handled: 'Das wurde bereits erledigt.',
      busy: 'Eine andere Aktion läuft noch.',
      live_paused: 'Live ist pausiert.',
      screen_unavailable: 'Das vordere Fenster ist gerade nicht sichtbar.',
      actions_disabled: 'Handeln ist in den Einstellungen deaktiviert.',
      apps_off:
        'Zum Handeln „Öffnen und verwendest du Apps“ in den Computereinstellungen einschalten.',
      show_mode: 'Diese Sitzung zeigt nur. Wechsle zu Handeln.',
      not_found: 'Dieses Element ist nicht auf dem Bildschirm.',
      app_unsure:
        'Ich bin nicht sicher, welche App das ist. Öffne sie selbst, dann mache ich weiter.',
      cancelled: 'Abgebrochen.',
      approval_expired: 'Niemand hat rechtzeitig zugestimmt.',
      protected_app: 'Diese App oder dieses Feld ist geschützt.',
      macos_asks:
        'macOS fragt, ob Mexerica System Events steuern darf. Antworte selbst und bitte mich dann noch einmal.',
      person_busy: 'Du nutzt gerade Maus oder Tastatur.',
      target_changed: 'Das Fenster war nicht wie erwartet.',
      unconfirmed: 'Ich konnte nicht bestätigen, ob es geklappt hat.',
      failed: 'Hat nicht geklappt.',
      act_only: 'Tasten und Scrollen nur im Modus Handeln.',
      locked:
        'Ich habe gestoppt: Das ist eine Zahlung, der Tresor oder eine Nachricht mit etwas, das ich dir nicht zeigen kann. Das übernimmst du.',
    },
  },
  pl: {
    doing: {
      click: 'Klikanie {label}',
      right_click: 'Otwieranie menu {label}',
      type: 'Pisanie…',
      make: 'Tworzenie {label}',
      scroll: 'Przewijanie {label}',
      point: 'Wskazywanie…',
      draw: 'Rysuję…',
      show: 'Pokazywanie {label}',
      find: 'Szukanie {label}',
      check: 'Sprawdzanie {label}',
      keys: 'Naciskanie {label}',
      window_scroll: 'Przewijanie…',
      open_app: 'Otwieranie {label}',
      switch_app: 'Przełączanie na {label}',
      open_url: 'Otwieranie strony…',
    },
    done: 'Gotowe',
    failed: {
      invalid_request: 'Nie udało się zrozumieć tej prośby.',
      already_handled: 'To już zostało zrobione.',
      busy: 'Inne działanie wciąż trwa.',
      live_paused: 'Live jest wstrzymany.',
      screen_unavailable: 'Okno na wierzchu jest teraz niewidoczne.',
      actions_disabled: 'Działanie jest wyłączone w ustawieniach.',
      apps_off: 'Aby działać, włącz „Otwieraj i korzystaj z aplikacji” w Ustawieniach komputera.',
      show_mode: 'Ta sesja tylko pokazuje. Przełącz na Działaj.',
      not_found: 'Tego elementu nie ma na ekranie.',
      app_unsure: 'Nie mam pewności, która to aplikacja. Otwórz ją, a ja będę kontynuować.',
      cancelled: 'Anulowano.',
      approval_expired: 'Nikt nie zatwierdził na czas.',
      protected_app: 'Ta aplikacja lub pole jest chronione.',
      macos_asks:
        'macOS pyta, czy Mexerica może sterować System Events. Odpowiedz samodzielnie, a potem poproś mnie ponownie.',
      person_busy: 'Używasz myszy lub klawiatury.',
      target_changed: 'Okno nie wyglądało zgodnie z oczekiwaniami.',
      unconfirmed: 'Nie udało mi się potwierdzić, czy zadziałało.',
      failed: 'Nie udało się.',
      act_only: 'Klawisze i przewijanie tylko w trybie Działaj.',
      locked:
        'Zatrzymałem się: to płatność, Sejf albo wiadomość z czymś, czego nie mogę ci pokazać. Ta część należy do ciebie.',
    },
  },
  uk: {
    doing: {
      click: 'Натискання на {label}',
      right_click: 'Відкриття меню {label}',
      type: 'Введення тексту…',
      make: 'Створюю {label}',
      scroll: 'Прокручування {label}',
      point: 'Вказую…',
      draw: 'Малюю…',
      show: 'Показую {label}',
      find: 'Пошук {label}',
      check: 'Перевірка {label}',
      keys: 'Натискання {label}',
      window_scroll: 'Прокручування…',
      open_app: 'Відкриття {label}',
      switch_app: 'Перехід до {label}',
      open_url: 'Відкриття сайту…',
    },
    done: 'Готово',
    failed: {
      invalid_request: 'Не вдалося зрозуміти цей запит.',
      already_handled: 'Це вже зроблено.',
      busy: 'Інша дія ще триває.',
      live_paused: 'Live на паузі.',
      screen_unavailable: 'Переднє вікно зараз не видно.',
      actions_disabled: 'Дії вимкнено в налаштуваннях.',
      apps_off:
        'Щоб діяти, увімкніть «Відкривайте та використовуйте програми» в налаштуваннях комп’ютера.',
      show_mode: 'Ця сесія лише показує. Перемкніть на «Діяти».',
      not_found: 'Цього елемента немає на екрані.',
      app_unsure: 'Я не впевнений, який це застосунок. Відкрийте його самі, і я продовжу.',
      cancelled: 'Скасовано.',
      approval_expired: 'Ніхто не встиг підтвердити.',
      protected_app: 'Цей застосунок або поле захищене.',
      macos_asks:
        'macOS запитує, чи може Mexerica керувати System Events. Дайте відповідь самі й попросіть мене ще раз.',
      person_busy: 'Ви користуєтеся мишею або клавіатурою.',
      target_changed: 'Вікно виглядало не так, як очікувалося.',
      unconfirmed: 'Не вдалося підтвердити результат.',
      failed: 'Не спрацювало.',
      act_only: 'Клавіші та прокручування лише в режимі «Діяти».',
      locked:
        'Я зупинився: це оплата, Сховище або повідомлення з тим, що я не можу показати. Ця частина за вами.',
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
        : step.action === 'switch_window'
          ? step.window
          : ''

  if (step.action === 'menu') return { kind: 'doing', doing: 'click', label: step.menu }
  if (step.action === 'mac_setting') return { kind: 'doing', doing: 'check', label: '' }
  if (step.action === 'find_files') return { kind: 'doing', doing: 'find', label: step.name }
  // The person sees which file is read or made.
  if (step.action === 'read_file')
    return { kind: 'doing', doing: 'check', label: basename(step.from) }
  if (step.action === 'write_file')
    return { kind: 'doing', doing: 'make', label: basename(step.to) }
  if (step.action === 'name_text' || step.action === 'move_file')
    return { kind: 'doing', doing: 'type', label: '' }

  if (step.action === 'see_window' || step.action === 'click_seen')
    return { kind: 'doing', doing: 'check', label: '' }

  return {
    kind: 'doing',
    doing: step.action === 'switch_window' ? 'switch_app' : step.action,
    label,
  }
}
