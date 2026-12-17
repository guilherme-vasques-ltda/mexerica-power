// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga Quick settings copy across all 10 app locales (English keys + 9 locale catalogs).
// Keeps Skyberga isolated from the app's global translate catalog while localizing every Quick string.
import type { Locale } from '../../i18n/languages.ts'

export const QUICK_PT_BR = {
  'Skyberga Quick': 'Skyberga Rápido',
  'Enable Skyberga Quick': 'Ativar o Skyberga Rápido',
  'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
    'Libera os recursos rápidos abaixo. Cada opção começa desligada e obedece à chave principal, aos apps protegidos e à aprovação de uso único.',
  'Draw on screen': 'Anotar na tela',
  'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
    'Permite que o Skyberga desenhe setas, caixas, cartões e tinta sobre a janela alvo. Apenas visual: nunca clica, digita nem abre links, e apps protegidos ficam de fora.',
  'Instant commands': 'Comandos rápidos',
  'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
    'Executa comandos curtos locais (rolar, abas, zoom, buscar, abrir app ou endereço e clicar por rótulo no Mac) sem chamar modelo. A navegação vale no modo Agir e cliques por rótulo continuam pedindo aprovação.',
  'Local voice only': 'Voz local',
  'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
    'Mantém o reconhecimento de voz neste Mac quando a voz estiver ativa. Nenhum áudio sai deste Mac, e o Modo Live fica indisponível enquanto estiver ligado.',
  'Verify results': 'Verificar resultado',
  'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
    'Confere a tela e a árvore de acessibilidade após um passo aprovado antes de dizer pronto. Apenas leitura: a verificação nunca envia cliques nem teclas extras.',
  'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
    'Todas as opções do Skyberga Rápido começam desligadas. Desligar o Skyberga acima desativa todas na hora.',
  'Clear drawings': 'Limpar desenhos',
  'Skyberga could not draw that on screen.': 'O Skyberga não conseguiu desenhar isso na tela.',
  'Screen annotations are paused in this session.':
    'As anotações na tela estão pausadas nesta sessão.',
  'Skyberga cannot ask for passwords or codes on screen.':
    'O Skyberga não pode pedir senhas nem códigos na tela.',
  'Too many annotations on screen: clear them and try again.':
    'Muitas anotações na tela: limpe e tente de novo.',
  'Skyberga cannot draw over a protected app or its own panel.':
    'O Skyberga não pode desenhar sobre um app protegido nem sobre o próprio painel.',
} as const

export type QuickKey = keyof typeof QUICK_PT_BR

export const QUICK_LOCALES: Record<Exclude<Locale, 'en'>, Record<QuickKey, string>> = {
  'pt-BR': QUICK_PT_BR,
  es: {
    'Skyberga Quick': 'Skyberga Rápido',
    'Enable Skyberga Quick': 'Activar Skyberga Rápido',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      'Habilita las funciones rápidas locales de abajo. Cada opción empieza apagada y obedece al interruptor principal, las apps protegidas y la aprobación de un solo uso.',
    'Draw on screen': 'Anotar en pantalla',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permite que Skyberga dibuje flechas, cuadros, tarjetas y trazos sobre la ventana objetivo. Solo visual: nunca hace clic, escribe ni abre enlaces, y las apps protegidas quedan fuera.',
    'Instant commands': 'Comandos rápidos',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      'Ejecuta comandos cortos locales (desplazar, pestañas, zoom, buscar, abrir app o dirección y clic por etiqueta exacta en Mac) sin llamar a un modelo. La navegación corre en modo Actuar y los clics por etiqueta siguen pidiendo aprobación.',
    'Local voice only': 'Solo voz local',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      'Mantiene el reconocimiento de voz en este Mac cuando la voz está activa. Ningún audio sale de este Mac y el modo Live queda no disponible mientras esté activado.',
    'Verify results': 'Verificar resultados',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Comprueba la pantalla y el árbol de accesibilidad tras un paso aprobado antes de confirmar. Solo lectura: la verificación nunca envía clics ni teclas adicionales.',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      'Todas las opciones rápidas empiezan apagadas. Apagar Skyberga arriba las desactiva todas de inmediato.',
    'Clear drawings': 'Borrar dibujos',
    'Skyberga could not draw that on screen.': 'Skyberga no pudo dibujar eso en pantalla.',
    'Screen annotations are paused in this session.':
      'Las anotaciones en pantalla están en pausa en esta sesión.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga no puede pedir contraseñas ni códigos en pantalla.',
    'Too many annotations on screen: clear them and try again.':
      'Demasiadas anotaciones en pantalla: bórralas e inténtalo de nuevo.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga no puede dibujar sobre una app protegida ni sobre su propio panel.',
  },
  fr: {
    'Skyberga Quick': 'Skyberga Rapide',
    'Enable Skyberga Quick': 'Activer Skyberga Rapide',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      'Active les fonctions locales rapides ci-dessous. Chaque option démarre désactivée et respecte l’interrupteur principal, les apps protégées et l’approbation à usage unique.',
    'Draw on screen': 'Annoter à l’écran',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permet à Skyberga de dessiner des flèches, cadres, cartes et traits sur la fenêtre cible. Uniquement visuel : aucun clic, saisie ni ouverture de lien, et les apps protégées restent exclues.',
    'Instant commands': 'Commandes instantanées',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      'Exécute des commandes locales courtes (défilement, onglets, zoom, recherche, ouverture d’app ou d’adresse et clic par libellé exact sur Mac) sans appeler de modèle. La navigation fonctionne en mode Agir et les clics par libellé demandent toujours une approbation.',
    'Local voice only': 'Voix locale uniquement',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      'Garde la reconnaissance vocale sur ce Mac lorsque la voix est active. Aucun audio ne quitte ce Mac et le mode Live reste indisponible tant que cette option est activée.',
    'Verify results': 'Vérifier les résultats',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Vérifie l’écran et l’arbre d’accessibilité après une étape approuvée avant de confirmer. Lecture seule : la vérification n’envoie jamais de clics ni de touches supplémentaires.',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      'Toutes les options rapides démarrent désactivées. Désactiver Skyberga ci-dessus les coupe toutes immédiatement.',
    'Clear drawings': 'Effacer les dessins',
    'Skyberga could not draw that on screen.': 'Skyberga n’a pas pu dessiner cela à l’écran.',
    'Screen annotations are paused in this session.':
      'Les annotations à l’écran sont en pause dans cette session.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga ne peut pas demander de mots de passe ni de codes à l’écran.',
    'Too many annotations on screen: clear them and try again.':
      'Trop d’annotations à l’écran : effacez-les et réessayez.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga ne peut pas dessiner sur une app protégée ni sur son propre panneau.',
  },
  id: {
    'Skyberga Quick': 'Skyberga Cepat',
    'Enable Skyberga Quick': 'Aktifkan Skyberga Cepat',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      'Membuka fitur cepat lokal di bawah ini. Setiap opsi dimulai dalam keadaan mati dan mengikuti sakelar utama, aplikasi terlindungi, serta persetujuan sekali pakai.',
    'Draw on screen': 'Anotasi di layar',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Mengizinkan Skyberga menggambar panah, kotak, kartu, dan coretan di atas jendela target. Hanya visual: tidak pernah mengeklik, mengetik, atau membuka tautan, dan aplikasi terlindungi tetap dikecualikan.',
    'Instant commands': 'Perintah instan',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      'Menjalankan perintah lokal singkat (gulir, tab, zoom, cari, buka aplikasi atau alamat, dan klik label persis di Mac) tanpa memanggil model. Navigasi berjalan di mode Bertindak dan klik label tetap meminta persetujuan.',
    'Local voice only': 'Suara lokal saja',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      'Menjaga pengenalan suara tetap di Mac ini saat suara aktif. Tidak ada audio yang keluar dari Mac ini, dan mode Live tidak tersedia selama opsi ini aktif.',
    'Verify results': 'Verifikasi hasil',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Memeriksa layar dan pohon aksesibilitas setelah langkah yang disetujui sebelum menyatakan selesai. Hanya baca: verifikasi tidak pernah mengirim klik atau tombol tambahan.',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      'Semua opsi Cepat dimulai dalam keadaan mati. Mematikan Skyberga di atas langsung menonaktifkan semuanya.',
    'Clear drawings': 'Hapus coretan',
    'Skyberga could not draw that on screen.': 'Skyberga tidak dapat menggambar itu di layar.',
    'Screen annotations are paused in this session.': 'Anotasi layar dijeda pada sesi ini.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga tidak boleh meminta kata sandi atau kode di layar.',
    'Too many annotations on screen: clear them and try again.':
      'Terlalu banyak anotasi di layar: hapus lalu coba lagi.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga tidak dapat menggambar di atas aplikasi terlindungi atau panelnya sendiri.',
  },
  ja: {
    'Skyberga Quick': 'Skyberga クイック',
    'Enable Skyberga Quick': 'Skyberga クイックを有効にする',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      '下のローカル高速機能を有効化します。各項目は初期状態でオフになっており、メインスイッチ、保護対象アプリ、1回限りの承認に従います。',
    'Draw on screen': '画面に注釈を描く',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '対象ウィンドウ上に矢印・枠・カード・手描き注釈を表示します。表示専用でクリック・入力・リンク開封は行わず、保護対象アプリは除外されます。',
    'Instant commands': 'ローカル即時コマンド',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      'モデルを呼ばずに短いローカル操作（スクロール、タブ、拡大縮小、検索、アプリやURLを開く、Macでの正確なラベルクリック）を実行します。操作は実行モードで行われ、ラベルクリックは引き続き承認が必要です。',
    'Local voice only': 'ローカル音声のみ',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      '音声利用時の認識処理をこの Mac 内に限定します。音声は外部に送信されず、オンの間は Live モードを利用できません。',
    'Verify results': '結果を検証する',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '承認された操作の後に画面とアクセシビリティツリーを確認してから完了を報告します。読み取り専用で、追加のクリックやキー入力は行いません。',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      'クイックの各オプションは初期状態でオフです。上の Skyberga をオフにするとすべて即座に無効になります。',
    'Clear drawings': '注釈を消す',
    'Skyberga could not draw that on screen.': 'Skyberga は画面に注釈を描けませんでした。',
    'Screen annotations are paused in this session.':
      'このセッションでは画面の注釈が一時停止中です。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga は画面上でパスワードや確認コードを求めることはできません。',
    'Too many annotations on screen: clear them and try again.':
      '画面の注釈が多すぎます。消去してからもう一度お試しください。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga は保護対象アプリや自身のパネル上には描画できません。',
  },
  ko: {
    'Skyberga Quick': 'Skyberga 빠른 모드',
    'Enable Skyberga Quick': 'Skyberga 빠른 모드 켜기',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      '아래의 로컬 빠른 기능을 켭니다. 모든 옵션은 기본적으로 꺼져 있으며 메인 스위치, 보호된 앱, 1회성 승인을 따릅니다.',
    'Draw on screen': '화면에 주석 그리기',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '대상 창 위에 화살표, 상자, 카드, 잉크를 그립니다. 시각 전용이며 클릭·입력·링크 열기를 하지 않고 보호된 앱은 제외됩니다.',
    'Instant commands': '즉시 로컬 명령',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      '모델을 호출하지 않고 짧은 로컬 명령(스크롤, 탭, 확대/축소, 찾기, 앱·주소 열기, Mac의 정확한 라벨 클릭)을 실행합니다. 탐색은 실행 모드에서 동작하며 라벨 클릭은 계속 승인을 요청합니다.',
    'Local voice only': '로컬 음성만 사용',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      '음성 사용 시 음성 인식을 이 Mac 안에서만 처리합니다. 오디오는 외부로 나가지 않으며 켜져 있는 동안 Live 모드는 사용할 수 없습니다.',
    'Verify results': '결과 확인',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '승인된 단계 후 화면과 손쉬운 사용 트리를 확인한 뒤 완료를 알립니다. 읽기 전용이며 추가 클릭이나 키 입력을 보내지 않습니다.',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      '모든 빠른 옵션은 기본적으로 꺼져 있습니다. 위에서 Skyberga를 끄면 모두 즉시 비활성화됩니다.',
    'Clear drawings': '주석 지우기',
    'Skyberga could not draw that on screen.': 'Skyberga가 화면에 주석을 그리지 못했습니다.',
    'Screen annotations are paused in this session.':
      '이 세션에서 화면 주석이 일시 중지되었습니다.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga는 화면에서 비밀번호나 인증 코드를 요청할 수 없습니다.',
    'Too many annotations on screen: clear them and try again.':
      '화면에 주석이 너무 많습니다. 지운 뒤 다시 시도하세요.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga는 보호된 앱이나 자체 패널 위에는 그릴 수 없습니다.',
  },
  th: {
    'Skyberga Quick': 'Skyberga แบบเร็ว',
    'Enable Skyberga Quick': 'เปิดใช้งาน Skyberga แบบเร็ว',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      'เปิดใช้ฟีเจอร์ความเร็วในเครื่องด้านล่าง ทุกตัวเลือกเริ่มจากปิดอยู่และปฏิบัติตามสวิตช์หลัก แอปที่ปกป้อง และการอนุมัติแบบใช้ครั้งเดียว',
    'Draw on screen': 'วาดคำอธิบายบนหน้าจอ',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'ให้ Skyberga วาดลูกศร กล่อง การ์ด และเส้นหมึกบนหน้าต่างเป้าหมาย แสดงผลเท่านั้น ไม่คลิก ไม่พิมพ์ ไม่เปิดลิงก์ และไม่แตะแอปที่ปกป้อง',
    'Instant commands': 'คำสั่งทันทีในเครื่อง',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      'ทำงานตามคำสั่งสั้นในเครื่อง (เลื่อน แท็บ ซูม ค้นหา เปิดแอปหรือที่อยู่ และคลิกตามป้ายชื่อบน Mac) โดยไม่เรียกโมเดล การนำทางทำงานในโหมดลงมือทำ และการคลิกตามป้ายชื่อยังคงขออนุมัติ',
    'Local voice only': 'ใช้เสียงในเครื่องเท่านั้น',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      'ประมวลผลการรู้จำเสียงบน Mac เครื่องนี้เท่านั้น ไม่มีเสียงออกจากเครื่อง และโหมด Live จะใช้งานไม่ได้ขณะเปิดอยู่',
    'Verify results': 'ตรวจสอบผลลัพธ์',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'ตรวจสอบหน้าจอและโครงสร้างการช่วยการเข้าถึงหลังขั้นตอนที่อนุมัติก่อนแจ้งว่าเสร็จสิ้น อ่านอย่างเดียว ไม่ส่งการคลิกหรือการกดปุ่มเพิ่ม',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      'ตัวเลือกแบบเร็วทุกข้อเริ่มจากปิดอยู่ การปิด Skyberga ด้านบนจะปิดทั้งหมดทันที',
    'Clear drawings': 'ล้างคำอธิบาย',
    'Skyberga could not draw that on screen.': 'Skyberga ไม่สามารถวาดบนหน้าจอได้',
    'Screen annotations are paused in this session.': 'คำอธิบายบนหน้าจอถูกหยุดชั่วคราวในเซสชันนี้',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga ไม่สามารถขอรหัสผ่านหรือรหัสยืนยันบนหน้าจอได้',
    'Too many annotations on screen: clear them and try again.':
      'คำอธิบายบนหน้าจอมากเกินไป โปรดล้างแล้วลองใหม่',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga ไม่สามารถวาดทับแอปที่ปกป้องหรือแผงของตัวเองได้',
  },
  'zh-CN': {
    'Skyberga Quick': 'Skyberga 快捷模式',
    'Enable Skyberga Quick': '启用 Skyberga 快捷模式',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      '开启下方的本地快捷功能。每项默认关闭，并始终遵循总开关、受保护应用和单次批准规则。',
    'Draw on screen': '屏幕标注',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允许 Skyberga 在目标窗口上绘制箭头、方框、卡片和笔迹。仅用于视觉展示，绝不点击、输入或打开链接，受保护应用保持排除。',
    'Instant commands': '本地即时指令',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      '不调用模型即可执行简短本地指令（滚动、标签页、缩放、查找、打开应用或网址，以及 Mac 上的精确标签点击）。导航仅在执行模式下运行，标签点击仍需批准。',
    'Local voice only': '仅限本地语音',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      '启用语音时仅在此 Mac 本地识别。音频不会离开此 Mac，开启期间 Live 模式不可用。',
    'Verify results': '结果校验',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '在批准的步骤执行后检查屏幕和辅助功能树再报告完成。只读检查，绝不会发送额外点击或按键。',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      '所有快捷选项默认关闭。关闭上方的 Skyberga 会立即停用全部选项。',
    'Clear drawings': '清除标注',
    'Skyberga could not draw that on screen.': 'Skyberga 无法在屏幕上绘制该标注。',
    'Screen annotations are paused in this session.': '此会话中的屏幕标注已暂停。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga 不能在屏幕上要求输入密码或验证码。',
    'Too many annotations on screen: clear them and try again.':
      '屏幕上的标注过多：请先清除再重试。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga 不能在受保护的应用或其自身面板上绘制。',
  },
  'zh-TW': {
    'Skyberga Quick': 'Skyberga 快速模式',
    'Enable Skyberga Quick': '啟用 Skyberga 快速模式',
    'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.':
      '開啟下方的本機快速功能。每項預設關閉，並一律遵守總開關、受保護應用程式與單次核准規則。',
    'Draw on screen': '螢幕標註',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允許 Skyberga 在目標視窗上繪製箭頭、方框、卡片與筆跡。僅供視覺顯示，絕不點擊、輸入或開啟連結，受保護應用程式維持排除。',
    'Instant commands': '本機即時指令',
    'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.':
      '不呼叫模型即可執行簡短本機指令（捲動、分頁、縮放、尋找、開啟應用程式或網址，以及 Mac 上的精確標籤點擊）。導覽僅在執行模式下運作，標籤點擊仍需核准。',
    'Local voice only': '僅限本機語音',
    'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.':
      '啟用語音時僅在此 Mac 本機辨識。音訊不會離開此 Mac，開啟期間 Live 模式無法使用。',
    'Verify results': '結果驗證',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '在核准的步驟執行後檢查螢幕與輔助使用樹再回報完成。唯讀檢查，絕不會送出額外點擊或按鍵。',
    'Every Quick option starts off. Turning off Skyberga above disables all of them right away.':
      '所有快速選項預設關閉。關閉上方的 Skyberga 會立即停用全部選項。',
    'Clear drawings': '清除標註',
    'Skyberga could not draw that on screen.': 'Skyberga 無法在螢幕上繪製該標註。',
    'Screen annotations are paused in this session.': '此工作階段的螢幕標註已暫停。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga 不能在螢幕上要求輸入密碼或驗證碼。',
    'Too many annotations on screen: clear them and try again.':
      '螢幕上的標註過多：請先清除再重試。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga 不能在受保護的應用程式或其自身面板上繪製。',
  },
}
