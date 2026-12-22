// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Word lists for 21 languages.
/* eslint-disable max-lines */
import type { Locale } from '../../../../src/i18n/languages.ts'

/**
 * The only screen text that may leave the computer in quick decisions. Entries are whole labels,
 * split by commas or line breaks. A `*` marks text that is always covered, so "send to *" lets
 * "Send to Ana" out as "send to [redacted]".
 *
 * Add only what software itself writes on its controls. Leave out words that are also given names
 * (Mark, Skip, Star, Cari, Ton, Eike), kinds of document (contract, report) and sensitive subjects.
 */
export const BUTTON_LABELS: Record<Locale, string> = {
  en: `
    add, back, cancel, close, confirm, continue, copy, delete, done, download, edit, export, filter
    help, import, menu, next, no, ok, open, paste, previous, redo, refresh, remove, reset, retry
    save, save as, search, select, select all, send, settings, share, sign in, sign out, sort
    submit, undo, upload, yes
    accept, allow, apply, archive, attach, attach file, block, bold, browse, clear, collapse
    copy link, create, customize, cut, decline, deny, deselect all, details, disable, discard
    dismiss, don't allow, don't save, duplicate, enable, exit, expand, export as pdf, export pdf
    file, find, find and replace, finish, format, forward, full screen, hide, history, home, insert
    install, italic, leave, learn more, log in, log out, maximize, minimize, more, more options, move
    mute, new, new chat, new file, new folder, new message, new tab, new window, not now, open file
    open link, options, pause, play, preferences, preview, print, properties, quit, record, reload
    rename, replace, replace all, reply, reply all, report spam, restart, restore, resume, save all
    save changes, save draft, schedule send, send message, show, sign up, skip for now, snooze, stop
    strikethrough, subscribe, tools, translate, try again, turn off, turn on, underline, uninstall
    unmute, unsubscribe, update, view, view all, zoom in, zoom out
    mark all as read, mark as read, mark as unread, move to trash, empty trash
    about, accessibility, account, appearance, archived, attachments, battery, calendar, camera
    contacts, display, downloads, drafts, favorites, general, inbox, keyboard, language, microphone
    mouse, network, notifications, printers, privacy, privacy and security, profile, recent, security
    sent, sound, spam, storage, trash, wallpaper
    airdrop, bluetooth, emoji, gif, pdf, usb, vpn, wi-fi, wifi
    add to *, copy to *, export to *, forward to *, go to *, move to *, open in *, open with *
    remove from *, reply to *, send to *, share with *, sign in with *, continue with *
  `,
  'pt-BR': `
    abrir, adicionar, ajuda, anterior, apagar, avançar, baixar, buscar, cancelar, colar
    compartilhar, concluir, configurações, confirmar, continuar, copiar, editar, entrar, enviar
    excluir, exportar, fechar, filtrar, importar, não, ordenar, pesquisar, próximo, refazer, remover
    salvar, salvar como, selecionar, sim, tentar novamente, voltar
    aceitar, agora não, ajustes, alterar, anexar, anexar arquivo, aplicar, arquivar, arquivo, ativar
    atualizar, aumentar zoom, bloquear, criar, cortar, criar conta, denunciar spam, desativar
    desfazer, desinstalar, detalhes, diminuir zoom, duplicar, encaminhar, encerrar, executar, exibir
    exportar como pdf, exportar pdf, ferramentas, finalizar, formatar, girar, gravar, histórico
    imprimir, iniciar, iniciar sessão, início, inserir, instalar, itálico, limpar, localizar, mais
    mais opções, maximizar, minimizar, mostrar, mostrar mais, mover, não permitir, não salvar
    negrito, nova aba, nova conversa, nova guia, nova janela, nova mensagem, nova pasta, novo
    novo arquivo, ocultar, opções, parar, pausar, permitir, personalizar, preferências
    pré-visualizar, propriedades, recarregar, recortar, recusar, redefinir, reiniciar, renomear
    reproduzir, responder, responder a todos, restaurar, retomar, saiba mais, sair, salvar alterações
    salvar rascunho, selecionar tudo, silenciar, sublinhado, substituir, substituir tudo, tela cheia
    traduzir, ver, ver mais, ver tudo, visualizar, abrir arquivo, abrir link, copiar link
    enviar mensagem, programar envio, esvaziar lixeira, mover para a lixeira
    marcar como lida, marcar como lido, marcar como não lida, marcar como não lido
    marcar todas como lidas, acessibilidade, anexos, aparência, armazenamento, arquivados, bateria
    caixa de entrada, calendário, câmera, contatos, conta, enviados, favoritos, geral, idioma
    impressoras, lixeira, microfone, mouse, notificações, perfil, privacidade
    privacidade e segurança, rascunhos, recentes, rede, segurança, sobre, som, teclado, tela
    abrir com *, abrir em *, abrir no *, adicionar a *, adicionar ao *, adicionar à *
    compartilhar com *, continuar com *, copiar para *, encaminhar para *, entrar com *
    enviar para *, exportar para *, ir para *, ligar para *, mover para *, remover de *
    responder a *, responder para *
  `,
  es: `
    abrir, abrir archivo, abrir enlace, acceder, aceptar, activar, actualizar, adjuntar
    adjuntar archivo, agregar, ahora no, ajustes, añadir, anterior, aplicar, archivar, archivo
    atrás, ayuda, bloquear, borrar, buscar, cambiar nombre, cancelar, cerrar, cerrar sesión
    compartir, configuración, confirmar, continuar, copiar, copiar enlace, cortar, crear
    crear cuenta, cursiva, descargar, desactivar, deshacer, desinstalar, detalles, detener, duplicar
    editar, eliminar, enviar, enviar mensaje, exportar, exportar como pdf, exportar pdf, filtrar
    finalizar, formato, grabar, guardar, guardar borrador, guardar cambios, guardar como
    herramientas, historial, importar, imprimir, iniciar sesión, inicio, insertar, instalar, listo
    más, más información, más opciones, maximizar, minimizar, mostrar, mover, mover a la papelera
    negrita, no, no guardar, no permitir, nueva carpeta, nueva pestaña, nueva ventana, nuevo
    nuevo archivo, nuevo mensaje, ocultar, opciones, ordenar, pantalla completa, pausar, pegar
    permitir, preferencias, propiedades, reanudar, rechazar, recargar, reenviar, rehacer, reiniciar
    reintentar, reproducir, responder, responder a todos, restablecer, restaurar, salir
    seleccionar, seleccionar todo, sí, siguiente, silenciar, subir, subrayado, reemplazar
    traducir, ver, ver más, ver todo, vista previa, volver, marcar como leído
    marcar como no leído, vaciar papelera
    accesibilidad, almacenamiento, apariencia, archivados, batería, bandeja de entrada, borradores
    calendario, cámara, contactos, cuenta, enviados, favoritos, general, idioma, micrófono
    notificaciones, papelera, perfil, privacidad, privacidad y seguridad, recientes, red, seguridad
    sonido, teclado
    abrir con *, abrir en *, agregar a *, añadir a *, compartir con *, continuar con *, copiar a *
    eliminar de *, enviar a *, exportar a *, iniciar sesión con *, ir a *, llamar a *, mover a *
    reenviar a *, responder a *
  `,
  fr: `
    accepter, activer, actualiser, afficher, aide, ajouter, annuler, aperçu, appliquer, archiver
    autoriser, avancer, bloquer, coller, confirmer, continuer, copier, copier le lien, couper, créer
    créer un compte, déconnexion, désactiver, désinstaller, détails, dupliquer, edition, édition
    effacer, enregistrer, enregistrer sous, envoyer, exporter, exporter au format pdf
    exporter en pdf, fermer, fichier, filtrer, format, gras, historique, importer, imprimer
    insérer, installer, italique, joindre, joindre un fichier, lecture, masquer, mettre à jour
    modifier, ne pas autoriser, ne pas enregistrer, non, nouveau, nouveau dossier
    nouveau fichier, nouveau message, nouvel onglet, nouvelle fenêtre, options, oui, outils, ouvrir
    ouvrir le lien, paramètres, partager, plein écran, plus, plus d'options, plus tard, précédent
    préférences, propriétés, quitter, rechercher, recharger, réduire, refuser, réessayer
    réinitialiser, remplacer, renommer, répondre, répondre à tous, reprendre, restaurer, rétablir
    retour, se connecter, se déconnecter, sélectionner, souligné, suivant, supprimer, suspendre
    télécharger, terminer, tout afficher, tout sélectionner, traduire, transférer, trier, valider
    marquer comme lu, marquer comme non lu, placer dans la corbeille, vider la corbeille
    accessibilité, accueil, apparence, batterie, boîte de réception, brouillons, calendrier, caméra
    clavier, compte, confidentialité, confidentialité et sécurité, contacts, corbeille, favoris
    général, langue, messages envoyés, micro, notifications, pièces jointes, profil, récents, réseau
    sécurité, son, stockage
    ajouter à *, appeler *, continuer avec *, copier vers *, déplacer vers *, envoyer à *
    exporter vers *, aller à *, ouvrir avec *, ouvrir dans *, partager avec *, répondre à *
    se connecter avec *, supprimer de *, transférer à *
  `,
  id: `
    aktifkan, arsipkan, bagikan, balas, balas semua, batal, batalkan, bantuan, berhenti, berikutnya
    bisukan, blokir, buat, buat akun, buka, buka file, buka tautan, cetak, coba lagi, detail
    duplikat, edit, ekspor, ekspor ke pdf, ekspor pdf, file, filter, ganti nama, garis bawah, hapus
    impor, instal, izinkan, jangan izinkan, jangan simpan, jeda, keluar, kembali, kirim
    kirim pesan, konfirmasi, lampirkan, lampirkan file, lainnya, lanjut, lanjutkan, layar penuh
    lewati, lihat, lihat semua, masuk, muat ulang, nanti saja, nonaktifkan, opsi, opsi lainnya
    pasang, pelajari lebih lanjut, pencarian, pengaturan, perbarui, pilih, pilih semua, pindahkan
    potong, pratinjau, preferensi, putar, salin, salin tautan, sebelumnya, segarkan, selesai
    sembunyikan, setel ulang, simpan, simpan perubahan, simpan sebagai, sisipkan, tambah, tambahkan
    tampilkan, tebal, telusuri, tempel, terapkan, terima, terjemahkan, teruskan, tidak, tolak
    tutup, unduh, unggah, urungkan, urutkan, ya, folder baru, jendela baru, pesan baru, tab baru
    tandai sudah dibaca, tandai belum dibaca, kosongkan sampah
    aksesibilitas, akun, bahasa, baterai, beranda, draf, favorit, jaringan, kalender, kamera
    keamanan, kontak, kotak masuk, mikrofon, notifikasi, penyimpanan, privasi, profil, riwayat
    sampah, suara, tampilan, terbaru, terkirim, umum
    bagikan dengan *, bagikan ke *, balas ke *, buka dengan *, buka di *, ekspor ke *
    hapus dari *, kirim ke *, lanjutkan dengan *, masuk dengan *, pindahkan ke *, salin ke *
    tambahkan ke *, teruskan ke *
  `,
  ja: `
    ok, はい, いいえ, キャンセル, 閉じる, 開く, 保存, 保存する, 別名で保存, 名前を付けて保存, 保存しない
    変更を保存, 削除, 削除する, 編集, 追加, 追加する, 作成, 新規, 新規作成, 新規フォルダ, 新しいフォルダー
    新しいタブ, 新しいウインドウ, 新しいウィンドウ, 新規メッセージ, コピー, リンクをコピー, 貼り付け
    ペースト, 切り取り, カット, 元に戻す, 取り消す, やり直す, やり直し, すべて選択, 選択, 検索, 置換
    送信, 送信する, 返信, 返信する, 全員に返信, 転送, 共有, 共有する, アーカイブ, 添付, ファイルを添付
    印刷, プリント, 書き出す, エクスポート, pdfとして書き出す, pdfをエクスポート, 読み込む, インポート
    ダウンロード, アップロード, 更新, アップデート, 再読み込み, 再試行, もう一度試す, 続ける, 続行, 次へ
    前へ, 戻る, 進む, 完了, 終了, 適用, 確認, 許可, 許可しない, 承認, 拒否, ブロック, ミュート
    ミュート解除, 再生, 一時停止, 停止, 再開, 録音, 録画, 表示, 非表示, すべて表示, もっと見る, 詳細
    その他, オプション, メニュー, ファイル, ツール, 挿入, 書式, フォーマット, 太字, 斜体, 下線, プレビュー
    名前を変更, 複製, 移動, 並べ替え, フィルタ, フィルター, リセット, 復元, インストール
    アンインストール, 有効にする, 無効にする, オン, オフ, 最大化, 最小化, フルスクリーン, 拡大, 縮小, 翻訳
    後で, 今はしない, ログイン, ログアウト, サインイン, サインアウト, アカウントを作成, 既読にする
    未読にする, ゴミ箱に入れる, ゴミ箱を空にする
    設定, 環境設定, ヘルプ, ホーム, 履歴, お気に入り, 最近使った項目, 受信トレイ, 送信済み, 下書き, ゴミ箱
    迷惑メール, 連絡先, カレンダー, 通知, プライバシー, プライバシーとセキュリティ, セキュリティ, 一般
    アカウント, プロフィール, アクセシビリティ, 外観, ディスプレイ, サウンド, キーボード, マウス
    ネットワーク, バッテリー, ストレージ, 言語, カメラ, マイク
    *に送信, *に返信, *に転送, *と共有, *に移動, *にコピー, *に追加, *から削除, *で開く, *に書き出す
    *でログイン, *でサインイン, *で続ける
  `,
  ko: `
    확인, 취소, 예, 아니요, 닫기, 열기, 파일 열기, 링크 열기, 저장, 다른 이름으로 저장, 저장 안 함
    변경 사항 저장, 삭제, 편집, 추가, 만들기, 새로 만들기, 새 폴더, 새 탭, 새 창, 새 메시지, 새 파일, 복사
    링크 복사, 붙여넣기, 잘라내기, 오려두기, 실행 취소, 다시 실행, 모두 선택, 전체 선택, 선택, 검색, 찾기
    바꾸기, 보내기, 메시지 보내기, 답장, 전체 답장, 전달, 공유, 공유하기, 보관, 첨부, 파일 첨부, 인쇄
    프린트, 내보내기, pdf로 내보내기, pdf 내보내기, 가져오기, 다운로드, 업로드, 업데이트, 새로고침
    다시 시도, 계속, 다음, 이전, 뒤로, 앞으로, 완료, 종료, 적용, 허용, 허용 안 함, 수락, 거부, 거절, 차단
    음소거, 음소거 해제, 재생, 일시 정지, 일시 중지, 정지, 중지, 재개, 녹음, 녹화, 보기, 숨기기, 표시
    모두 보기, 더 보기, 자세히, 자세히 알아보기, 세부 정보, 옵션, 메뉴, 파일, 도구, 삽입, 서식, 굵게
    기울임꼴, 밑줄, 미리보기, 이름 변경, 복제, 이동, 정렬, 필터, 재설정, 초기화, 복원, 설치, 제거, 켜기, 끄기
    최대화, 최소화, 전체 화면, 확대, 축소, 번역, 나중에, 건너뛰기, 로그인, 로그아웃, 계정 만들기
    읽음으로 표시, 읽지 않음으로 표시, 휴지통으로 이동, 휴지통 비우기
    설정, 환경설정, 도움말, 홈, 기록, 즐겨찾기, 최근 항목, 받은 편지함, 보낸 편지함, 임시 보관함, 휴지통
    스팸, 연락처, 캘린더, 알림, 개인정보 보호, 개인정보 보호 및 보안, 보안, 일반, 계정, 프로필
    손쉬운 사용, 접근성, 화면 모드, 디스플레이, 사운드, 키보드, 마우스, 네트워크, 배터리, 저장 공간, 언어
    카메라, 마이크
    *에게 보내기, *에게 답장, *에게 전달, *와 공유, *과 공유, *에게 공유, *로 이동, *로 복사, *에 추가
    *에서 삭제, *에서 열기, *로 열기, *로 내보내기, *로 로그인, *로 계속
  `,
  th: `
    ตกลง, ยกเลิก, ใช่, ไม่, ไม่ใช่, ปิด, เปิด, เปิดไฟล์, เปิดลิงก์, บันทึก, บันทึกเป็น, ไม่บันทึก
    บันทึกการเปลี่ยนแปลง, ลบ, แก้ไข, เพิ่ม, สร้าง, ใหม่, โฟลเดอร์ใหม่, แท็บใหม่, หน้าต่างใหม่
    ข้อความใหม่, คัดลอก, คัดลอกลิงก์, วาง, ตัด, เลิกทำ, ทำซ้ำ, เลือก, เลือกทั้งหมด, ค้นหา, แทนที่, ส่ง
    ส่งข้อความ, ตอบกลับ, ตอบกลับทั้งหมด, ส่งต่อ, แชร์, เก็บถาวร, แนบ, แนบไฟล์, พิมพ์, ส่งออก
    ส่งออกเป็น pdf, ส่งออก pdf, นำเข้า, ดาวน์โหลด, อัปโหลด, อัปเดต, รีเฟรช, โหลดซ้ำ, ลองอีกครั้ง
    ดำเนินการต่อ, ถัดไป, ก่อนหน้า, กลับ, ย้อนกลับ, เสร็จสิ้น, ออก, นำไปใช้, ยืนยัน, อนุญาต, ไม่อนุญาต
    ยอมรับ, ปฏิเสธ, บล็อก, ปิดเสียง, เปิดเสียง, เล่น, หยุด, หยุดชั่วคราว, เริ่มต่อ, แสดง, ซ่อน, ดู
    ดูทั้งหมด, ดูเพิ่มเติม, รายละเอียด, เพิ่มเติม, ตัวเลือก, เมนู, ไฟล์, เครื่องมือ, แทรก, รูปแบบ
    ตัวหนา, ตัวเอียง, ขีดเส้นใต้, ดูตัวอย่าง, เปลี่ยนชื่อ, ทำสำเนา, ย้าย, เรียงลำดับ, กรอง, รีเซ็ต
    กู้คืน, ติดตั้ง, ถอนการติดตั้ง, เปิดใช้งาน, ปิดใช้งาน, เต็มหน้าจอ, ซูมเข้า, ซูมออก, แปล, ไว้ทีหลัง
    ข้าม, เข้าสู่ระบบ, ลงชื่อเข้าใช้, ออกจากระบบ, สร้างบัญชี, ทำเครื่องหมายว่าอ่านแล้ว
    ทำเครื่องหมายว่ายังไม่ได้อ่าน, ล้างถังขยะ
    การตั้งค่า, ช่วยเหลือ, ความช่วยเหลือ, หน้าแรก, ประวัติ, รายการโปรด, ล่าสุด, กล่องจดหมาย
    ส่งแล้ว, ฉบับร่าง, ถังขยะ, สแปม, รายชื่อติดต่อ, ปฏิทิน, การแจ้งเตือน, ความเป็นส่วนตัว
    ความเป็นส่วนตัวและความปลอดภัย, ความปลอดภัย, ทั่วไป, บัญชี, โปรไฟล์, การช่วยการเข้าถึง, จอภาพ
    เสียง, คีย์บอร์ด, แป้นพิมพ์, เครือข่าย, แบตเตอรี่, พื้นที่เก็บข้อมูล, ภาษา, กล้อง, ไมโครโฟน
    ส่งถึง*, ส่งไปที่*, ส่งให้*, ตอบกลับถึง*, ส่งต่อถึง*, แชร์กับ*, ย้ายไปที่*, คัดลอกไปที่*
    เพิ่มไปยัง*, ลบออกจาก*, เปิดด้วย*, เปิดใน*, ไปที่*, ส่งออกไปที่*, เข้าสู่ระบบด้วย*
    ลงชื่อเข้าใช้ด้วย*, ดำเนินการต่อด้วย*, โทรหา*
  `,
  'zh-CN': `
    确定, 好, 取消, 是, 否, 关闭, 打开, 打开文件, 打开链接, 保存, 另存为, 存储, 存储为, 不保存, 保存更改
    删除, 编辑, 添加, 创建, 新建, 新建文件夹, 新建标签页, 新建窗口, 新消息, 拷贝, 复制, 复制链接, 粘贴
    剪切, 撤销, 重做, 全选, 选择, 搜索, 查找, 替换, 发送, 发送消息, 回复, 全部回复, 转发, 分享, 共享, 归档
    附加, 添加附件, 打印, 导出, 导出为 pdf, 导出为pdf, 导出 pdf, 导出pdf, 导入, 下载, 上传, 更新, 刷新
    重新加载, 重试, 继续, 下一步, 上一步, 返回, 后退, 前进, 完成, 退出, 应用, 确认, 允许, 不允许, 接受, 拒绝
    屏蔽, 静音, 取消静音, 播放, 暂停, 停止, 恢复, 录音, 录制, 显示, 隐藏, 查看, 查看全部, 查看更多, 更多
    更多选项, 详情, 详细信息, 选项, 菜单, 文件, 工具, 插入, 格式, 粗体, 斜体, 下划线, 预览, 重命名
    创建副本, 移动, 排序, 筛选, 重置, 还原, 安装, 卸载, 启用, 停用, 禁用, 最大化, 最小化, 全屏, 放大, 缩小
    翻译, 稍后, 以后再说, 跳过, 登录, 退出登录, 注册, 标为已读, 标记为已读, 标为未读, 标记为未读
    移到废纸篓, 清空废纸篓, 清空回收站
    设置, 偏好设置, 帮助, 主页, 首页, 历史记录, 收藏, 收藏夹, 最近使用, 收件箱, 已发送, 草稿, 草稿箱, 废纸篓
    回收站, 垃圾邮件, 联系人, 日历, 通知, 隐私, 隐私与安全性, 安全性, 通用, 账户, 账号, 个人资料, 辅助功能
    外观, 显示器, 声音, 键盘, 鼠标, 网络, 电池, 储存空间, 语言, 相机, 摄像头, 麦克风, 蓝牙, 无线局域网
    发送给*, 发送到*, 回复给*, 转发给*, 分享给*, 共享给*, 与*共享, 移动到*, 移到*, 复制到*, 拷贝到*
    添加到*, 导出到*, 前往*, 用*打开, 使用*登录, 通过*登录, 使用*继续
  `,
  'zh-TW': `
    確定, 好, 取消, 是, 否, 關閉, 打開, 開啟, 開啟檔案, 開啟連結, 儲存, 另存新檔, 儲存為, 不儲存, 儲存變更
    刪除, 編輯, 新增, 加入, 建立, 新增資料夾, 新增檔案夾, 新增分頁, 新增視窗, 新訊息, 拷貝, 複製, 複製連結
    拷貝連結, 貼上, 剪下, 復原, 還原, 重做, 全選, 選擇, 選取, 搜尋, 尋找, 取代, 傳送, 傳送訊息, 回覆
    全部回覆, 轉寄, 轉傳, 分享, 共享, 封存, 附加, 附加檔案, 列印, 匯出, 匯出為 pdf, 匯出為pdf, 匯出 pdf
    匯出pdf, 匯入, 下載, 上傳, 更新, 重新整理, 重新載入, 重試, 再試一次, 繼續, 下一步, 上一步, 返回, 完成
    結束, 套用, 確認, 允許, 不允許, 接受, 拒絕, 封鎖, 靜音, 取消靜音, 播放, 暫停, 停止, 錄音, 錄製, 顯示
    隱藏, 檢視, 查看, 查看全部, 顯示更多, 更多, 更多選項, 詳細資訊, 選項, 選單, 檔案, 工具, 插入, 格式, 粗體
    斜體, 底線, 預覽, 重新命名, 建立副本, 移動, 排序, 篩選, 重設, 安裝, 解除安裝, 啟用, 停用, 最大化, 最小化
    全螢幕, 放大, 縮小, 翻譯, 稍後再說, 略過, 登入, 登出, 註冊, 標示為已讀, 標示為未讀, 丟到垃圾桶
    清空垃圾桶
    設定, 偏好設定, 說明, 輔助說明, 首頁, 歷史記錄, 我的最愛, 喜好項目, 最近項目, 收件匣, 寄件備份, 草稿
    垃圾桶, 垃圾郵件, 聯絡人, 行事曆, 通知, 隱私權, 隱私權與安全性, 安全性, 一般, 帳號, 帳戶, 個人檔案
    輔助使用, 外觀, 顯示器, 聲音, 鍵盤, 滑鼠, 網路, 電池, 儲存空間, 語言, 相機, 麥克風, 藍牙
    傳送給*, 傳送到*, 回覆給*, 轉寄給*, 分享給*, 與*共享, 移到*, 移動到*, 複製到*, 拷貝到*, 加入到*
    匯出到*, 前往*, 用*開啟, 使用*登入, 使用*繼續
  `,
  'es-AR': `
    acá, achicar, agrandar, apagar, archivos adjuntos, cerrar ventana, compartir enlace, ingresar
    mandar, prender, sacar, silenciar notificaciones, mandar a *, ingresar con *
  `,
  'pt-PT': `
    eliminar, guardar, guardar como, guardar alterações, guardar rascunho, não guardar, definições
    partilhar, transferir, carregar, reencaminhar, ficheiro, abrir ficheiro, anexar ficheiro
    novo ficheiro, novo separador, nova mensagem, imprimir, repor, terminar sessão, iniciar sessão
    tentar de novo, ecrã completo, contactos, agenda, reciclagem, mover para o lixo, esvaziar lixo
    ecrã, impressoras, armazenamento, concluído, copiar ligação, abrir ligação, mais informações
    pré-visualização, partilhar com *, reencaminhar para *, guardar em *, eliminar de *
    iniciar sessão com *
  `,
  hi: `
    ठीक है, हाँ, नहीं, रद्द करें, बंद करें, खोलें, सहेजें, इस रूप में सहेजें, न सहेजें, मिटाएँ, हटाएँ
    संपादित करें, जोड़ें, बनाएँ, नया, नया फ़ोल्डर, नया टैब, नई विंडो, नया संदेश, कॉपी करें, लिंक कॉपी करें
    चिपकाएँ, पेस्ट करें, काटें, पूर्ववत करें, फिर से करें, सभी चुनें, चुनें, खोजें, बदलें, भेजें
    संदेश भेजें, जवाब दें, सभी को जवाब दें, आगे भेजें, शेयर करें, साझा करें, संग्रहित करें, संग्रह करें
    अटैच करें, फ़ाइल अटैच करें, प्रिंट करें, निर्यात करें, pdf निर्यात करें, आयात करें, डाउनलोड करें
    अपलोड करें, अपडेट करें, रीफ़्रेश करें, फिर से कोशिश करें, पुनः प्रयास करें, जारी रखें, आगे, अगला
    पिछला, वापस, पूर्ण, हो गया, लागू करें, पुष्टि करें, अनुमति दें, अनुमति न दें, स्वीकार करें
    अस्वीकार करें, ब्लॉक करें, म्यूट करें, अनम्यूट करें, चलाएँ, रोकें, फिर से शुरू करें, दिखाएँ, छिपाएँ
    देखें, सभी देखें, और देखें, अधिक, अधिक विकल्प, अधिक जानें, विवरण, विकल्प, मेनू, फ़ाइल, टूल, डालें
    बोल्ड, इटैलिक, रेखांकित, पूर्वावलोकन, नाम बदलें, डुप्लिकेट करें, ले जाएँ, क्रमबद्ध करें, फ़िल्टर करें
    रीसेट करें, पुनर्स्थापित करें, इंस्टॉल करें, अनइंस्टॉल करें, चालू करें, बंद, पूर्ण स्क्रीन, अनुवाद करें
    अभी नहीं, साइन इन करें, साइन आउट करें, लॉग इन करें, लॉग आउट करें, खाता बनाएँ
    पढ़ा हुआ चिह्नित करें, ट्रैश में ले जाएँ, ट्रैश खाली करें
    सेटिंग, सेटिंग्स, सहायता, मदद, होम, इतिहास, पसंदीदा, इनबॉक्स, भेजे गए, ड्राफ़्ट, ट्रैश, स्पैम, संपर्क
    कैलेंडर, सूचनाएँ, गोपनीयता, गोपनीयता और सुरक्षा, सुरक्षा, सामान्य, खाता, प्रोफ़ाइल, सुलभता, डिस्प्ले
    ध्वनि, कीबोर्ड, नेटवर्क, बैटरी, स्टोरेज, भाषा, कैमरा, माइक्रोफ़ोन, ब्लूटूथ, वाई-फ़ाई
    * को भेजें, * को जवाब दें, * के साथ शेयर करें, * के साथ साझा करें, * में ले जाएँ, * में जोड़ें
    * से हटाएँ, * में खोलें, * से साइन इन करें
  `,
  it: `
    accetta, accedi, aggiorna, aggiungi, aiuto, allega, allega file, altro, altre opzioni, annulla
    anteprima, applica, apri, apri file, apri link, archivia, attiva, avanti, blocca, cancella, carica
    cerca, chiudi, condividi, conferma, consenti, continua, copia, copia link, corsivo, crea
    crea account, disattiva, disinstalla, dettagli, duplica, elimina, esci, esporta, esporta come pdf
    esporta in pdf, esporta pdf, fatto, file, filtra, formato, grassetto, importa, impostazioni
    incolla, indietro, inoltra, inserisci, installa, interrompi, invia, invia messaggio, inizia
    leggi tutto, massimizza, menu, metti in pausa, minimizza, modifica, mostra, mostra tutto, nascondi
    no, non consentire, non ora, non salvare, nuova cartella, nuova finestra, nuova scheda, nuovo
    nuovo file, nuovo messaggio, ok, opzioni, ordina, pausa, precedente, preferenze, proprietà
    registra, reimposta, ricarica, rifiuta, rinomina, ripeti, ripristina, riproduci, riprendi, riprova
    rispondi, rispondi a tutti, rimuovi, salva, salva bozza, salva con nome, salva modifiche
    schermo intero, seleziona, seleziona tutto, sì, silenzia, sostituisci, sottolineato, sposta, stampa
    strumenti, successivo, taglia, traduci, visualizza, scarica, segna come letto
    segna come da leggere, sposta nel cestino, svuota il cestino
    accessibilità, account, allegati, archiviazione, aspetto, batteria, bozze, calendario, cestino
    contatti, cronologia, fotocamera, generali, home, inviati, lingua, microfono, notifiche, posta in arrivo
    preferiti, privacy, privacy e sicurezza, profilo, recenti, rete, sicurezza, suono, tastiera
    accedi con *, aggiungi a *, apri con *, apri in *, condividi con *, continua con *, copia in *
    esporta in *, inoltra a *, invia a *, invia ad *, rimuovi da *, rispondi a *, rispondi ad *
    sposta in *, vai a *
  `,
  bn: `
    ঠিক আছে, হ্যাঁ, না, বাতিল, বাতিল করুন, বন্ধ করুন, খুলুন, সংরক্ষণ করুন, সেভ করুন, মুছুন, মুছে ফেলুন
    সম্পাদনা করুন, যোগ করুন, তৈরি করুন, নতুন, নতুন ফোল্ডার, নতুন ট্যাব, নতুন উইন্ডো, নতুন বার্তা
    কপি করুন, লিঙ্ক কপি করুন, পেস্ট করুন, কাট করুন, সব নির্বাচন করুন, নির্বাচন করুন, অনুসন্ধান করুন
    খুঁজুন, পাঠান, বার্তা পাঠান, উত্তর দিন, সবাইকে উত্তর দিন, ফরোয়ার্ড করুন, শেয়ার করুন, আর্কাইভ করুন
    সংযুক্ত করুন, ফাইল সংযুক্ত করুন, প্রিন্ট করুন, এক্সপোর্ট করুন, pdf এক্সপোর্ট করুন, ইমপোর্ট করুন
    ডাউনলোড করুন, আপলোড করুন, আপডেট করুন, রিফ্রেশ করুন, আবার চেষ্টা করুন, চালিয়ে যান, পরবর্তী
    পূর্ববর্তী, আগের, ফিরে যান, সম্পন্ন, প্রয়োগ করুন, নিশ্চিত করুন, অনুমতি দিন, অনুমতি দেবেন না
    গ্রহণ করুন, প্রত্যাখ্যান করুন, ব্লক করুন, মিউট করুন, আনমিউট করুন, চালান, থামান, দেখান, লুকান, দেখুন
    সব দেখুন, আরও দেখুন, আরও, আরও বিকল্প, আরও জানুন, বিস্তারিত, বিকল্প, মেনু, ফাইল, টুল, বোল্ড, ইটালিক
    প্রিভিউ, নাম পরিবর্তন করুন, সরান, সাজান, ফিল্টার করুন, রিসেট করুন, ইনস্টল করুন, আনইনস্টল করুন
    চালু করুন, পূর্ণ স্ক্রিন, অনুবাদ করুন, এখন না, সাইন ইন করুন, সাইন আউট করুন, লগ ইন করুন, লগ আউট করুন
    সেটিংস, সাহায্য, হোম, ইতিহাস, ইনবক্স, পাঠানো, খসড়া, ট্র্যাশ, স্প্যাম, পরিচিতি, ক্যালেন্ডার
    বিজ্ঞপ্তি, গোপনীয়তা, গোপনীয়তা ও নিরাপত্তা, নিরাপত্তা, সাধারণ, অ্যাকাউন্ট, প্রোফাইল, ডিসপ্লে, শব্দ
    কীবোর্ড, নেটওয়ার্ক, ব্যাটারি, স্টোরেজ, ভাষা, ক্যামেরা, মাইক্রোফোন, ব্লুটুথ, ওয়াই-ফাই
    *-কে পাঠান, *কে পাঠান, *-কে উত্তর দিন, *-এর সাথে শেয়ার করুন, *-এ যোগ করুন, *-এ সরান, *-এ খুলুন
  `,
  ru: `
    архивировать, в архив, блокировать, введите, включить, войти, вперед, вперёд, вставить, выбрать
    выбрать все, выделить все, выделить всё, выйти, вырезать, выключить, готово, да, далее, добавить
    дублировать, еще, ещё, завершить, загрузить, закрыть, заменить, записать, запретить, заблокировать
    импорт, импортировать, искать, найти, изменить, копировать, копировать ссылку, курсив, назад
    настроить, не разрешать, не сейчас, не сохранять, нет, новая вкладка, новая папка, новое окно
    новое сообщение, новый, новый файл, обновить, ок, отключить, отклонить, открыть, открыть ссылку
    открыть файл, отмена, отменить, отправить, отправить сообщение, пауза, переименовать, переместить
    переместить в корзину, очистить корзину, перевести, переслать, печать, напечатать, повторить
    подробнее, поделиться, подтвердить, показать, показать все, полужирный, жирный, подчеркнутый
    поиск, полный экран, предыдущий, прикрепить, прикрепить файл, применить, принять, продолжить
    просмотр, воспроизвести, разрешить, редактировать, сбросить, свернуть, развернуть, скачать, скрыть
    следующий, создать, создать аккаунт, сортировать, сохранить, сохранить изменения, сохранить как
    стоп, остановить, удалить, установить, фильтр, экспорт, экспортировать, экспорт в pdf
    экспортировать в pdf, экспортировать pdf, ответить, ответить всем, восстановить
    отметить как прочитанное, отметить как непрочитанное
    аккаунт, безопасность, батарея, аккумулятор, входящие, главная, избранное, история, календарь, камера
    клавиатура, конфиденциальность, конфиденциальность и безопасность, контакты, корзина, меню, микрофон
    настройки, недавние, общие, основные, отправленные, параметры, помощь, справка, профиль, сеть, спам
    уведомления, универсальный доступ, файл, хранилище, черновики, звук, экран, язык, инструменты
    войти через *, добавить в *, копировать в *, открыть в *, отправить *, ответить *, переместить в *
    переслать *, перейти к *, поделиться с *, удалить из *, экспортировать в *
  `,
  ur: `
    ٹھیک ہے, جی ہاں, ہاں, نہیں, منسوخ کریں, بند کریں, کھولیں, محفوظ کریں, محفوظ نہ کریں, حذف کریں, ہٹائیں
    ترمیم کریں, شامل کریں, بنائیں, نیا, نیا فولڈر, نیا ٹیب, نئی ونڈو, نیا پیغام, کاپی کریں, لنک کاپی کریں
    پیسٹ کریں, چسپاں کریں, کاٹیں, سب منتخب کریں, منتخب کریں, تلاش کریں, بھیجیں, پیغام بھیجیں, جواب دیں
    سب کو جواب دیں, آگے بھیجیں, شیئر کریں, آرکائیو کریں, منسلک کریں, فائل منسلک کریں, پرنٹ کریں
    ایکسپورٹ کریں, pdf ایکسپورٹ کریں, برآمد کریں, درآمد کریں, ڈاؤن لوڈ کریں, اپ لوڈ کریں, اپ ڈیٹ کریں
    ریفریش کریں, دوبارہ کوشش کریں, جاری رکھیں, اگلا, پچھلا, واپس, ہو گیا, لاگو کریں, تصدیق کریں
    اجازت دیں, اجازت نہ دیں, قبول کریں, مسترد کریں, بلاک کریں, خاموش کریں, چلائیں, روکیں, دکھائیں
    چھپائیں, دیکھیں, سب دیکھیں, مزید دیکھیں, مزید, مزید اختیارات, مزید جانیں, تفصیلات, اختیارات, مینو
    فائل, ٹولز, پیش نظارہ, نام تبدیل کریں, منتقل کریں, ترتیب دیں, فلٹر کریں, ری سیٹ کریں, انسٹال کریں
    ان انسٹال کریں, آن کریں, آف کریں, ترجمہ کریں, ابھی نہیں, سائن ان کریں, سائن آؤٹ کریں, لاگ ان کریں
    لاگ آؤٹ کریں, ترتیبات, مدد, ہوم, تاریخچہ, ان باکس, ڈرافٹس, اسپام, رابطے, کیلنڈر, اطلاعات, رازداری
    رازداری اور سیکیورٹی, سیکیورٹی, عمومی, اکاؤنٹ, پروفائل, ڈسپلے, آواز, کی بورڈ, نیٹ ورک, بیٹری
    اسٹوریج, زبان, کیمرا, مائیکروفون, بلوٹوتھ, وائی فائی
    * کو بھیجیں, * کو جواب دیں, * کے ساتھ شیئر کریں, * میں شامل کریں, * میں منتقل کریں, * میں کھولیں
  `,
  gn: `
    heẽ, nahániri, embogue, emboty, eipe'a, eñongatu, embojoapy, emboheko, eheka, emondo, embohovái
    emoherakuã, emboguejy, ehupi, esẽ, eñeha'ã jey, eho jey, ko'ág̃a nahániri, ehechauka, eñomi
    eiporavo, eiporavo opaite, embohasa, emoneĩ, eguereko, moĩporã, ñemboheko, pytyvõ, ñepyrũ, ñe'ẽ
    emondo *-pe, embohovái *-pe, emoherakuã * ndive
  `,
  de: `
    abbrechen, abmelden, ablehnen, abspielen, aktivieren, aktualisieren, akzeptieren, alle anzeigen
    alles auswählen, anhängen, anmelden, annehmen, anwenden, anzeigen, archivieren, auswählen, ausblenden
    ausschneiden, ausschalten, bearbeiten, beenden, bestätigen, blockieren, datei, datei anhängen
    datei öffnen, deaktivieren, deinstallieren, details, drucken, duplizieren, einblenden, einfügen
    einschalten, ein, aus, entfernen, ersetzen, erstellen, erlauben, nicht erlauben, exportieren
    als pdf exportieren, pdf exportieren, fertig, fett, filtern, fortsetzen, format, herunterladen
    hinzufügen, hochladen, importieren, installieren, ja, nein, jetzt nicht, kopieren, kursiv
    konto erstellen, link kopieren, link öffnen, löschen, maximieren, minimieren, mehr, mehr anzeigen
    mehr erfahren, mehr optionen, weitere optionen, neu, neue datei, neue nachricht, neuer ordner
    neuer tab, neues fenster, nachricht senden, nicht sichern, nicht speichern, öffnen, optionen
    pausieren, rückgängig, rückgängig machen, schließen, senden, sichern, sichern als, sortieren
    speichern, speichern unter, änderungen speichern, stopp, stoppen, suchen, stummschalten, teilen
    übersetzen, umbenennen, unterstrichen, verschieben, vollbild, vorschau, wiederherstellen
    wiederholen, erneut versuchen, weiter, weiterleiten, werkzeuge, zurück, zurücksetzen, zulassen
    antworten, allen antworten, als gelesen markieren, als ungelesen markieren
    in den papierkorb legen, papierkorb leeren, vergrößern, verkleinern
    allgemein, archiv, barrierefreiheit, bedienungshilfen, batterie, benachrichtigungen, mitteilungen
    datenschutz, datenschutz und sicherheit, datenschutz & sicherheit, einstellungen, entwürfe
    erscheinungsbild, favoriten, gesendet, hilfe, kalender, kamera, kontakte, konto, menü, mikrofon
    netzwerk, papierkorb, posteingang, privatsphäre, profil, sicherheit, speicher, sprache, startseite
    tastatur, verlauf, zuletzt verwendet
    an * senden, an * weiterleiten, * antworten, mit * teilen, mit * öffnen, in * öffnen
    in * verschieben, mit * anmelden, mit * fortfahren, zu * hinzufügen, aus * entfernen
    nach * exportieren
  `,
  pl: `
    akceptuj, aktualizuj, anuluj, archiwizuj, cofnij, dalej, dodaj, dołącz, dołącz plik, drukuj, duplikuj
    edytuj, eksportuj, eksportuj do pdf, eksportuj jako pdf, eksportuj pdf, filtruj, gotowe, importuj
    instaluj, zainstaluj, kontynuuj, kopiuj, kopiuj link, kursywa, menu, narzędzia, następny, nie, nie teraz
    nie zapisuj, nie zezwalaj, nowa karta, nowa wiadomość, nowe okno, nowy, nowy folder, nowy plik
    odinstaluj, odpowiedz, odpowiedz wszystkim, odrzuć, odśwież, odtwórz, ok, opcje, otwórz, otwórz link
    otwórz plik, pauza, wstrzymaj, wznów, pobierz, podgląd, pogrubienie, podkreślenie, pokaż
    pokaż wszystko, ponów, poprzedni, potwierdź, powtórz, prześlij, prześlij dalej, przenieś
    przenieś do kosza, opróżnij kosz, przetłumacz, przywróć, resetuj, sortuj, spróbuj ponownie, szukaj, tak
    udostępnij, ukryj, usuń, utwórz, utwórz konto, wczytaj ponownie, więcej, więcej opcji
    dowiedz się więcej, włącz, wyłącz, wklej, wróć, wstecz, wstaw, wybierz, wycisz, wyczyść, wyloguj
    wyloguj się, wyślij, wyślij wiadomość, wytnij, wyświetl, zablokuj, zakończ, zaloguj, zaloguj się
    zamień, zamknij, zapisz, zapisz jako, zapisz zmiany, zastosuj, zatrzymaj, zaznacz wszystko, zezwól
    zmień nazwę, pełny ekran, szczegóły, oznacz jako przeczytane, oznacz jako nieprzeczytane
    aparat, bateria, bezpieczeństwo, dostępność, dźwięk, ekran, historia, język, kalendarz, klawiatura
    konto, kontakty, kosz, mikrofon, odebrane, ogólne, ostatnie, pamięć, plik, pomoc, powiadomienia
    preferencje, profil, prywatność, prywatność i bezpieczeństwo, sieć, spam, strona główna, ulubione
    ustawienia, wygląd, wysłane, wersje robocze
    dodaj do *, eksportuj do *, kopiuj do *, odpowiedz do *, otwórz w *, otwórz za pomocą *
    prześlij do *, przejdź do *, przenieś do *, udostępnij *, usuń z *, wyślij do *, zaloguj się przez *
    kontynuuj z *
  `,
  uk: `
    архівувати, блокувати, заблокувати, вибрати, вибрати все, виділити все, видалити, вийти, вирізати
    вимкнути, увімкнути, вставити, відкрити, відкрити посилання, відкрити файл, відповісти
    відповісти всім, відтворити, відхилити, готово, далі, дозволити, не дозволяти, додати, друк
    друкувати, дублювати, експорт, експортувати, експортувати pdf, експортувати як pdf, експорт у pdf
    завантажити, завершити, закрити, замінити, записати, застосувати, зберегти, зберегти зміни
    зберегти як, не зберігати, згорнути, розгорнути, змінити, зупинити, імпорт, імпортувати, копіювати
    копіювати посилання, курсив, жирний, підкреслений, назад, надіслати, надіслати повідомлення, наступний
    не зараз, ні, так, нова вкладка, нова папка, нове вікно, нове повідомлення, новий, новий файл, оновити
    ок, пауза, перейменувати, перекласти, перемістити, перемістити до кошика, очистити кошик, переслати
    повторити, поділитися, показати, показати все, поновити, відновити, попередній, приєднати
    прикріпити, прикріпити файл, прийняти, приховати, продовжити, переглянути, перегляд, редагувати
    скасувати, скинути, сортувати, спробувати ще раз, створити, створити обліковий запис, увійти
    установити, встановити, фільтр, шукати, знайти, пошук, підтвердити, докладніше, ще, більше
    на весь екран, позначити як прочитане, позначити як непрочитане
    акумулятор, батарея, безпека, вибране, вхідні, головна, довідка, допомога, екран, загальні, звук
    інструменти, історія, календар, камера, клавіатура, конфіденційність, конфіденційність і безпека
    контакти, кошик, меню, мережа, мікрофон, мова, налаштування, надіслані, недавні, обліковий запис
    параметри, профіль, спам, сповіщення, сховище, файл, чернетки
    додати до *, копіювати до *, надіслати *, відповісти *, відкрити в *, відкрити у *, перемістити до *
    переслати *, перейти до *, поділитися з *, видалити з *, увійти через *, експортувати до *
  `,
}
