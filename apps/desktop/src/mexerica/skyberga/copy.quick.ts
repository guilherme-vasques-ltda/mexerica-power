// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga Quick settings and error copy across all 10 app locales (English keys + 9 locale catalogs).
// Keeps Skyberga isolated from the app's global translate catalog while localizing every Quick string.
/* eslint-disable max-lines */
import type { Locale } from '../../i18n/languages.ts'

export const QUICK_PT_BR = {
  'Skyberga Quick': 'Skyberga Rápido',
  'Enable Skyberga Quick': 'Ativar o Skyberga Rápido',
  'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
    'Libera os recursos rápidos abaixo. Cada opção obedece à chave principal, aos apps protegidos e à aprovação de uso único.',
  'Draw on screen': 'Anotar na tela',
  'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
    'Permite que o Skyberga desenhe setas, caixas, cartões e tinta sobre a janela alvo. Apenas visual: nunca clica, digita nem abre links, e apps protegidos ficam de fora.',
  'Instant commands': 'Comandos rápidos',
  'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
    'Limpe desenhos, pause, pare ou cancele sem chamar um modelo. No modo Agir, abra um endereço da web ou um app. Os outros comandos vão para o modelo de IA que você escolheu, então não ficam só neste computador.',
  'Navigation in Show me': 'Navegação no Mostre-me',
  'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
    'Permite comandos leves de navegação (rolar, abas, zoom, buscar, voltar, avançar e recarregar) mesmo no modo Mostre-me. Cliques, desfazer e abrir apps ou endereços continuam exigindo o modo Agir.',
  'Block Live mode': 'Bloquear Modo Live',
  'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
    'Encerra qualquer sessão Live do Skyberga e impede que outra comece. Transcrição local e palavra de ativação ainda não estão disponíveis.',
  'Verify results': 'Verificar resultado',
  'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
    'Confere a tela e a árvore de acessibilidade após um passo aprovado antes de dizer pronto. Apenas leitura: a verificação nunca envia cliques nem teclas extras.',
  'Turning off Skyberga above disables all of them right away.':
    'Desligar o Skyberga acima desativa todas na hora.',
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
  'Instant command not recognized locally.': 'Comando rápido não reconhecido localmente.',
  'This instant command is not available on this device. Try asking Skyberga normally.':
    'Este comando rápido não está disponível neste dispositivo. Tente pedir normalmente ao Skyberga.',
  'Switch to Act mode to run this instant command.':
    'Mude para o modo Agir para executar este comando rápido.',
  'Instant commands cannot act on a protected app or the Skyberga panel.':
    'Comandos rápidos não atuam sobre um app protegido nem sobre o painel do Skyberga.',
  'More than one matching label was found on screen. Be more specific.':
    'Mais de um rótulo igual apareceu na tela. Seja mais específico.',
  'That label or app was not found in the active window.':
    'Esse rótulo ou aplicativo não foi encontrado na janela ativa.',
  'The target changed before the click. Try the command again.':
    'O alvo mudou antes do clique. Peça o comando de novo.',
  'Label click cancelled.': 'Clique por rótulo cancelado.',
  'Find opened. Type the search term yourself; Skyberga did not write it.':
    'A busca foi aberta. Digite o termo você mesmo; o Skyberga não o escreveu.',
  'Skyberga is paused. Resume before running commands.':
    'O Skyberga está pausado. Retome antes de executar comandos.',
  'Only plain http or https addresses without login info can be opened.':
    'Só endereços http ou https simples, sem usuário ou senha, podem ser abertos.',
  'Continuous wake word': 'Escuta contínua por palavra-chave',
  'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
    'Escuta localmente a palavra-chave configurada (padrão "skyberga") antes de abrir um pedido. Frases antes da palavra-chave são descartadas, o mudo para a escuta e o áudio nunca é gravado em disco.',
  'Paused: you spoke.': 'Pausado: você falou.',
  'The previous action already happened; pending actions were cancelled.':
    'A ação anterior já aconteceu; as ações pendentes foram canceladas.',
  'Voice input is unavailable right now.': 'A entrada de voz não está disponível agora.',
  'On-device speech recognition is unavailable on this device.':
    'O reconhecimento de voz no dispositivo não está disponível aqui.',
  'Say the wake word before giving a voice command.':
    'Diga a palavra-chave antes de dar um comando por voz.',
  'Retry once when unconfirmed': 'Tentar de novo uma vez sem confirmação',
  'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
    'Permite no máximo uma repetição de um clique simples quando a verificação vem sem evidência. Nunca repete outras ações nem falhas confirmadas.',
  Done: 'Pronto',
  'Could not confirm it finished — check the screen.':
    'Não consegui confirmar se ficou pronto — olhe a tela.',
  'The expected change did not appear on the target window.':
    'A mudança esperada não apareceu na janela alvo.',
  'Stopped because an unexpected dialog or window change appeared.':
    'Parou porque apareceu um diálogo inesperado ou a janela mudou de tamanho.',
  'Stopped because a step did not produce the expected result.':
    'Parou porque um passo não gerou o efeito esperado.',
} as const

export type QuickKey = keyof typeof QUICK_PT_BR

export const QUICK_LOCALES: Record<Exclude<Locale, 'en'>, Record<QuickKey, string>> = {
  'pt-BR': QUICK_PT_BR,
  es: {
    'Skyberga Quick': 'Skyberga Rápido',
    'Enable Skyberga Quick': 'Activar Skyberga Rápido',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Habilita las funciones rápidas locales de abajo. Cada opción obedece al interruptor principal, las apps protegidas y la aprobación de un solo uso.',
    'Draw on screen': 'Anotar en pantalla',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permite que Skyberga dibuje flechas, cuadros, tarjetas y trazos sobre la ventana objetivo. Solo visual: nunca hace clic, escribe ni abre enlaces, y las apps protegidas quedan fuera.',
    'Instant commands': 'Comandos rápidos',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Borra dibujos, pausa, detén o cancela sin un modelo. En el modo Actuar, abre una dirección web o una app. Los demás comandos van al modelo de IA que elegiste, así que no se procesan solo en este equipo.',
    'Navigation in Show me': 'Navegación en Muéstrame',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Permite comandos ligeros de navegación (desplazar, pestañas, zoom, buscar, atrás, adelante y recargar) en modo Muéstrame. Clics, deshacer y abrir apps o direcciones siguen requiriendo modo Actuar.',
    'Block Live mode': 'Bloquear modo Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Finaliza cualquier sesión Live de Skyberga e impide iniciar otra. La transcripción local y la palabra de activación todavía no están disponibles.',
    'Verify results': 'Verificar resultados',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Comprueba la pantalla y el árbol de accesibilidad tras un paso aprobado antes de confirmar. Solo lectura: la verificación nunca envía clics ni teclas adicionales.',
    'Turning off Skyberga above disables all of them right away.':
      'Apagar Skyberga arriba las desactiva todas de inmediato.',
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
    'Instant command not recognized locally.': 'Comando rápido no reconocido localmente.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Este comando rápido no está disponible en este dispositivo. Prueba a pedírselo normalmente a Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Cambia al modo Actuar para ejecutar este comando rápido.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Los comandos rápidos no actúan sobre una app protegida ni sobre el panel de Skyberga.',
    'More than one matching label was found on screen. Be more specific.':
      'Se encontró más de una etiqueta coincidente en pantalla. Sé más específico.',
    'That label or app was not found in the active window.':
      'Esa etiqueta o app no se encontró en la ventana activa.',
    'The target changed before the click. Try the command again.':
      'El objetivo cambió antes del clic. Vuelve a intentar el comando.',
    'Label click cancelled.': 'Clic por etiqueta cancelado.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Se abrió la búsqueda. Escribe el término tú mismo; Skyberga no lo escribió.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga está en pausa. Reanuda antes de ejecutar comandos.',
    'Only plain http or https addresses without login info can be opened.':
      'Solo se pueden abrir direcciones http o https simples sin datos de acceso.',
    'Continuous wake word': 'Escucha continua por palabra clave',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Escucha localmente la palabra clave configurada (por defecto "skyberga") antes de abrir una solicitud. Las frases previas se descartan, silenciar detiene la escucha y el audio nunca se guarda en disco.',
    'Paused: you spoke.': 'En pausa: hablaste.',
    'The previous action already happened; pending actions were cancelled.':
      'La acción anterior ya ocurrió; se cancelaron las acciones pendientes.',
    'Voice input is unavailable right now.': 'La entrada de voz no está disponible ahora.',
    'On-device speech recognition is unavailable on this device.':
      'El reconocimiento de voz en el dispositivo no está disponible aquí.',
    'Say the wake word before giving a voice command.':
      'Di la palabra clave antes de dar un comando de voz.',
    'Retry once when unconfirmed': 'Reintentar una vez si no se confirma',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Permite como máximo un reintento de un clic simple cuando la verificación recibe evidencia vacía. Nunca repite otras acciones ni fallos confirmados.',
    Done: 'Listo',
    'Could not confirm it finished — check the screen.':
      'No pude confirmar que terminó — revisa la pantalla.',
    'The expected change did not appear on the target window.':
      'El cambio esperado no apareció en la ventana objetivo.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Se detuvo porque apareció un diálogo inesperado o cambió el tamaño de la ventana.',
    'Stopped because a step did not produce the expected result.':
      'Se detuvo porque un paso no produjo el resultado esperado.',
  },
  fr: {
    'Skyberga Quick': 'Skyberga Rapide',
    'Enable Skyberga Quick': 'Activer Skyberga Rapide',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Active les fonctions locales rapides ci-dessous. Chaque option respecte l’interrupteur principal, les apps protégées et l’approbation à usage unique.',
    'Draw on screen': 'Annoter à l’écran',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Permet à Skyberga de dessiner des flèches, cadres, cartes et traits sur la fenêtre cible. Uniquement visuel : aucun clic, saisie ni ouverture de lien, et les apps protégées restent exclues.',
    'Instant commands': 'Commandes instantanées',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Effacez les dessins, mettez en pause, arrêtez ou annulez sans modèle. En mode Agir, ouvrez une adresse web ou une app. Les autres commandes vont au modèle d’IA choisi : elles ne restent pas uniquement sur cet ordinateur.',
    'Navigation in Show me': 'Navigation en mode Montrer',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Autorise la navigation légère (défilement, onglets, zoom, recherche, retour, suivant et actualiser) en mode Montrer. Les clics, l’annulation et l’ouverture d’apps ou d’adresses exigent toujours le mode Agir.',
    'Block Live mode': 'Bloquer le mode Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Met fin à toute session Skyberga Live et empêche le démarrage d’une autre. La transcription locale et le mot d’activation ne sont pas encore disponibles.',
    'Verify results': 'Vérifier les résultats',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Vérifie l’écran et l’arbre d’accessibilité après une étape approuvée avant de confirmer. Lecture seule : la vérification n’envoie jamais de clics ni de touches supplémentaires.',
    'Turning off Skyberga above disables all of them right away.':
      'Désactiver Skyberga ci-dessus les coupe toutes immédiatement.',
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
    'Instant command not recognized locally.': 'Commande instantanée non reconnue localement.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Cette commande instantanée n’est pas disponible sur cet appareil. Demandez normalement à Skyberga.',
    'Switch to Act mode to run this instant command.':
      'Passez en mode Agir pour exécuter cette commande instantanée.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Les commandes instantanées ne peuvent pas agir sur une app protégée ni sur le panneau Skyberga.',
    'More than one matching label was found on screen. Be more specific.':
      'Plusieurs libellés identiques apparaissent à l’écran. Soyez plus précis.',
    'That label or app was not found in the active window.':
      'Ce libellé ou cette app est introuvable dans la fenêtre active.',
    'The target changed before the click. Try the command again.':
      'La cible a changé avant le clic. Réessayez la commande.',
    'Label click cancelled.': 'Clic par libellé annulé.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'La recherche est ouverte. Saisissez le terme vous-même ; Skyberga ne l’a pas écrit.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga est en pause. Reprenez avant d’exécuter des commandes.',
    'Only plain http or https addresses without login info can be opened.':
      'Seules les adresses http ou https simples sans identifiants peuvent être ouvertes.',
    'Continuous wake word': 'Écoute continue par mot-clé',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Écoute localement le mot-clé configuré (« skyberga » par défaut) avant d’ouvrir une demande. Les phrases avant le mot-clé sont ignorées, le mode muet coupe l’écoute et l’audio n’est jamais enregistré sur disque.',
    'Paused: you spoke.': 'En pause : vous avez parlé.',
    'The previous action already happened; pending actions were cancelled.':
      'L’action précédente a déjà eu lieu ; les actions en attente ont été annulées.',
    'Voice input is unavailable right now.': 'L’entrée vocale n’est pas disponible pour le moment.',
    'On-device speech recognition is unavailable on this device.':
      'La reconnaissance vocale sur l’appareil n’est pas disponible ici.',
    'Say the wake word before giving a voice command.':
      'Prononcez le mot-clé avant de donner une commande vocale.',
    'Retry once when unconfirmed': 'Réessayer une fois sans confirmation',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Autorise au plus une nouvelle tentative d’un clic simple lorsque la vérification reçoit une preuve vide. Ne répète jamais d’autres actions ni les échecs confirmés.',
    Done: 'Terminé',
    'Could not confirm it finished — check the screen.':
      'Impossible de confirmer que c’est terminé — vérifiez l’écran.',
    'The expected change did not appear on the target window.':
      'Le changement attendu n’est pas apparu dans la fenêtre cible.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Arrêté car une boîte de dialogue inattendue ou un changement de fenêtre est apparu.',
    'Stopped because a step did not produce the expected result.':
      'Arrêté car une étape n’a pas produit le résultat attendu.',
  },
  id: {
    'Skyberga Quick': 'Skyberga Cepat',
    'Enable Skyberga Quick': 'Aktifkan Skyberga Cepat',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'Membuka fitur cepat lokal di bawah ini. Setiap opsi mengikuti sakelar utama, aplikasi terlindungi, serta persetujuan sekali pakai.',
    'Draw on screen': 'Anotasi di layar',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'Mengizinkan Skyberga menggambar panah, kotak, kartu, dan coretan di atas jendela target. Hanya visual: tidak pernah mengeklik, mengetik, atau membuka tautan, dan aplikasi terlindungi tetap dikecualikan.',
    'Instant commands': 'Perintah instan',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'Hapus gambar, jeda, hentikan, atau batalkan tanpa model. Dalam mode Bertindak, buka alamat web atau aplikasi. Perintah lain dikirim ke model AI pilihan Anda, jadi tidak hanya diproses di komputer ini.',
    'Navigation in Show me': 'Navigasi di mode Tunjukkan',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'Mengizinkan navigasi ringan (gulir, tab, zoom, cari, kembali, maju, muat ulang) saat mode Tunjukkan. Klik, urungkan, dan membuka aplikasi atau alamat tetap memerlukan mode Bertindak.',
    'Block Live mode': 'Blokir mode Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Akhiri sesi Skyberga Live yang aktif dan cegah sesi baru. Transkripsi lokal dan kata pemicu belum tersedia.',
    'Verify results': 'Verifikasi hasil',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'Memeriksa layar dan pohon aksesibilitas setelah langkah yang disetujui sebelum menyatakan selesai. Hanya baca: verifikasi tidak pernah mengirim klik atau tombol tambahan.',
    'Turning off Skyberga above disables all of them right away.':
      'Mematikan Skyberga di atas langsung menonaktifkan semuanya.',
    'Clear drawings': 'Hapus coretan',
    'Skyberga could not draw that on screen.': 'Skyberga tidak dapat menggambar itu di layar.',
    'Screen annotations are paused in this session.': 'Anotasi layar dijeda pada sesi ini.',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga tidak boleh meminta kata sandi atau kode di layar.',
    'Too many annotations on screen: clear them and try again.':
      'Terlalu banyak anotasi di layar: hapus lalu coba lagi.',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga tidak dapat menggambar di atas aplikasi terlindungi atau panelnya sendiri.',
    'Instant command not recognized locally.': 'Perintah instan tidak dikenali secara lokal.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'Perintah instan ini tidak tersedia di perangkat ini. Coba minta Skyberga seperti biasa.',
    'Switch to Act mode to run this instant command.':
      'Beralihlah ke mode Bertindak untuk menjalankan perintah instan ini.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'Perintah instan tidak dapat bekerja pada aplikasi terlindungi atau panel Skyberga.',
    'More than one matching label was found on screen. Be more specific.':
      'Ditemukan lebih dari satu label yang cocok di layar. Mohon lebih spesifik.',
    'That label or app was not found in the active window.':
      'Label atau aplikasi itu tidak ditemukan di jendela aktif.',
    'The target changed before the click. Try the command again.':
      'Target berubah sebelum klik. Coba perintah lagi.',
    'Label click cancelled.': 'Klik label dibatalkan.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'Pencarian dibuka. Ketik sendiri kata kuncinya; Skyberga tidak menuliskannya.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga sedang dijeda. Lanjutkan sebelum menjalankan perintah.',
    'Only plain http or https addresses without login info can be opened.':
      'Hanya alamat http atau https biasa tanpa info masuk yang dapat dibuka.',
    'Continuous wake word': 'Kata pemicu berkelanjutan',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'Mendengarkan kata pemicu lokal yang diatur (default "skyberga") sebelum membuka permintaan. Kalimat sebelumnya dibuang, bisu menghentikan pendengaran, dan audio tidak pernah disimpan ke disk.',
    'Paused: you spoke.': 'Dijeda: Anda berbicara.',
    'The previous action already happened; pending actions were cancelled.':
      'Tindakan sebelumnya sudah terjadi; tindakan yang tertunda dibatalkan.',
    'Voice input is unavailable right now.': 'Input suara tidak tersedia saat ini.',
    'On-device speech recognition is unavailable on this device.':
      'Pengenalan suara di perangkat tidak tersedia di perangkat ini.',
    'Say the wake word before giving a voice command.':
      'Ucapkan kata pemicu sebelum memberi perintah suara.',
    'Retry once when unconfirmed': 'Coba lagi sekali jika belum terkonfirmasi',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'Mengizinkan maksimal satu kali ulang untuk klik tunggal sederhana saat verifikasi mendapat bukti kosong. Tidak pernah mengulang tindakan lain atau kegagalan yang sudah pasti.',
    Done: 'Selesai',
    'Could not confirm it finished — check the screen.':
      'Tidak dapat memastikan sudah selesai — periksa layar.',
    'The expected change did not appear on the target window.':
      'Perubahan yang diharapkan tidak muncul di jendela target.',
    'Stopped because an unexpected dialog or window change appeared.':
      'Dihentikan karena muncul dialog tak terduga atau jendela berubah ukuran.',
    'Stopped because a step did not produce the expected result.':
      'Dihentikan karena suatu langkah tidak menghasilkan efek yang diharapkan.',
  },
  ja: {
    'Skyberga Quick': 'Skyberga クイック',
    'Enable Skyberga Quick': 'Skyberga クイックを有効にする',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '下のローカル高速機能を有効化します。各項目はメインスイッチ、保護対象アプリ、1回限りの承認に従います。',
    'Draw on screen': '画面に注釈を描く',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '対象ウィンドウ上に矢印・枠・カード・手描き注釈を表示します。表示専用でクリック・入力・リンク開封は行わず、保護対象アプリは除外されます。',
    'Instant commands': 'ローカル即時コマンド',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'モデルを使わずに描画の消去、一時停止、停止、キャンセルができます。操作モードではウェブアドレスやアプリを開けます。その他のコマンドは選んだAIモデルに送られるため、このコンピューター内だけでは処理されません。',
    'Navigation in Show me': 'ガイド中のナビゲーション',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'ガイドモード中でも軽いナビゲーション（スクロール、タブ、拡大縮小、検索、戻る、進む、再読み込み）を使えるようにします。クリック・元に戻す・アプリやURLを開く操作は引き続き実行モードが必要です。',
    'Block Live mode': 'Live モードをブロック',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'Skyberga Live の実行中のセッションを終了し、新しいセッションを開始できないようにします。ローカル文字起こしと起動ワードはまだ利用できません。',
    'Verify results': '結果を検証する',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '承認された操作の後に画面とアクセシビリティツリーを確認してから完了を報告します。読み取り専用で、追加のクリックやキー入力は行いません。',
    'Turning off Skyberga above disables all of them right away.':
      '上の Skyberga をオフにするとすべて即座に無効になります。',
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
    'Instant command not recognized locally.': 'ローカル即時コマンドとして認識されませんでした。',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'この即時コマンドはこのデバイスでは利用できません。通常どおり Skyberga に依頼してください。',
    'Switch to Act mode to run this instant command.':
      'この即時コマンドを実行するには実行モードに切り替えてください。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '保護対象アプリや Skyberga のパネル上では即時コマンドを実行できません。',
    'More than one matching label was found on screen. Be more specific.':
      '一致するラベルが画面上に複数見つかりました。より具体的に指定してください。',
    'That label or app was not found in the active window.':
      'アクティブなウィンドウでそのラベルまたはアプリが見つかりませんでした。',
    'The target changed before the click. Try the command again.':
      'クリック前に対象が変化しました。コマンドをもう一度試してください。',
    'Label click cancelled.': 'ラベルクリックをキャンセルしました。',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '検索を開きました。検索語はご自身で入力してください。Skyberga は入力していません。',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga は一時停止中です。再開してからコマンドを実行してください。',
    'Only plain http or https addresses without login info can be opened.':
      '認証情報を含まない通常の http または https アドレスのみ開けます。',
    'Continuous wake word': 'ウェイクワード常時待機',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '設定したウェイクワード（既定「skyberga」）をローカルで検出してから要求を開きます。それ以前の発話は破棄され、ミュートで待機を停止し、音声はディスクに保存されません。',
    'Paused: you spoke.': '一時停止しました：発話を検出しました。',
    'The previous action already happened; pending actions were cancelled.':
      '前の操作はすでに実行されました。保留中の操作をキャンセルしました。',
    'Voice input is unavailable right now.': '現在、音声入力を利用できません。',
    'On-device speech recognition is unavailable on this device.':
      'このデバイスではオンデバイス音声認識を利用できません。',
    'Say the wake word before giving a voice command.':
      '音声コマンドの前にウェイクワードを話してください。',
    'Retry once when unconfirmed': '未確認時に1回だけ再試行',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '検証で証拠が空だった場合に限り、単純な単一クリックを最大1回だけ再試行します。他の操作や確定した失敗は再試行しません。',
    Done: '完了',
    'Could not confirm it finished — check the screen.':
      '完了を確認できませんでした — 画面を確認してください。',
    'The expected change did not appear on the target window.':
      '対象ウィンドウに期待された変化が現れませんでした。',
    'Stopped because an unexpected dialog or window change appeared.':
      '予期しないダイアログまたはウィンドウの変化を検出したため停止しました。',
    'Stopped because a step did not produce the expected result.':
      '手順で期待された結果が得られなかったため停止しました。',
  },
  ko: {
    'Skyberga Quick': 'Skyberga 빠른 모드',
    'Enable Skyberga Quick': 'Skyberga 빠른 모드 켜기',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '아래의 로컬 빠른 기능을 켭니다. 모든 옵션은 메인 스위치, 보호된 앱, 1회성 승인을 따릅니다.',
    'Draw on screen': '화면에 주석 그리기',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '대상 창 위에 화살표, 상자, 카드, 잉크를 그립니다. 시각 전용이며 클릭·입력·링크 열기를 하지 않고 보호된 앱은 제외됩니다.',
    'Instant commands': '즉시 로컬 명령',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '모델 없이 그림을 지우거나 일시 정지, 중지, 취소할 수 있습니다. 실행 모드에서는 웹 주소나 앱을 열 수 있습니다. 그 밖의 명령은 선택한 AI 모델로 전송되므로 이 컴퓨터 안에서만 처리되지 않습니다.',
    'Navigation in Show me': '안내 모드에서 탐색 허용',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '안내 모드에서도 가벼운 탐색 명령(스크롤, 탭, 확대/축소, 찾기, 뒤로, 앞으로, 새로고침)을 실행할 수 있습니다. 클릭, 실행 취소, 앱·주소 열기는 여전히 실행 모드가 필요합니다.',
    'Block Live mode': 'Live 모드 차단',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      '진행 중인 Skyberga Live 세션을 종료하고 새 세션을 차단합니다. 로컬 음성 기록과 호출 단어는 아직 사용할 수 없습니다.',
    'Verify results': '결과 확인',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '승인된 단계 후 화면과 손쉬운 사용 트리를 확인한 뒤 완료를 알립니다. 읽기 전용이며 추가 클릭이나 키 입력을 보내지 않습니다.',
    'Turning off Skyberga above disables all of them right away.':
      '위에서 Skyberga를 끄면 모두 즉시 비활성화됩니다.',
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
    'Instant command not recognized locally.': '로컬 즉시 명령으로 인식되지 않았습니다.',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '이 즉시 명령은 이 기기에서 사용할 수 없습니다. 평소처럼 Skyberga에게 요청하세요.',
    'Switch to Act mode to run this instant command.':
      '이 즉시 명령을 실행하려면 실행 모드로 전환하세요.',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '보호된 앱이나 Skyberga 패널에서는 즉시 명령을 실행할 수 없습니다.',
    'More than one matching label was found on screen. Be more specific.':
      '화면에서 일치하는 라벨이 두 개 이상 발견되었습니다. 더 구체적으로 말해 주세요.',
    'That label or app was not found in the active window.':
      '활성 창에서 해당 라벨 또는 앱을 찾을 수 없습니다.',
    'The target changed before the click. Try the command again.':
      '클릭 전에 대상이 바뀌었습니다. 명령을 다시 시도하세요.',
    'Label click cancelled.': '라벨 클릭이 취소되었습니다.',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '찾기를 열었습니다. 검색어는 직접 입력하세요. Skyberga가 입력하지 않았습니다.',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga가 일시 중지되었습니다. 재개한 뒤 명령을 실행하세요.',
    'Only plain http or https addresses without login info can be opened.':
      '로그인 정보가 없는 일반 http 또는 https 주소만 열 수 있습니다.',
    'Continuous wake word': '호출어 상시 대기',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '요청을 열기 전에 설정된 호출어(기본값 "skyberga")를 로컬에서 대기합니다. 호출어 이전 발화는 폐기되며, 음소거 시 대기가 중지되고 오디오는 디스크에 저장되지 않습니다.',
    'Paused: you spoke.': '일시 중지됨: 사용자가 말했습니다.',
    'The previous action already happened; pending actions were cancelled.':
      '이전 동작은 이미 실행되었습니다. 대기 중인 동작을 취소했습니다.',
    'Voice input is unavailable right now.': '지금은 음성 입력을 사용할 수 없습니다.',
    'On-device speech recognition is unavailable on this device.':
      '이 기기에서는 온디바이스 음성 인식을 사용할 수 없습니다.',
    'Say the wake word before giving a voice command.': '음성 명령 전에 호출어를 말해 주세요.',
    'Retry once when unconfirmed': '미확인 시 1회 재시도',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '검증에서 증거가 비어 있을 때만 단순 단일 클릭을 최대 1회 재시도합니다. 다른 작업이나 확인된 실패는 재시도하지 않습니다.',
    Done: '완료',
    'Could not confirm it finished — check the screen.':
      '완료 여부를 확인할 수 없습니다 — 화면을 확인해 주세요.',
    'The expected change did not appear on the target window.':
      '대상 창에 예상한 변화가 나타나지 않았습니다.',
    'Stopped because an unexpected dialog or window change appeared.':
      '예기치 않은 대화 상자나 창 변경이 감지되어 중지했습니다.',
    'Stopped because a step did not produce the expected result.':
      '단계에서 예상한 결과가 나타나지 않아 중지했습니다.',
  },
  th: {
    'Skyberga Quick': 'Skyberga แบบเร็ว',
    'Enable Skyberga Quick': 'เปิดใช้งาน Skyberga แบบเร็ว',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      'เปิดใช้ฟีเจอร์ความเร็วในเครื่องด้านล่าง ทุกตัวเลือกปฏิบัติตามสวิตช์หลัก แอปที่ปกป้อง และการอนุมัติแบบใช้ครั้งเดียว',
    'Draw on screen': 'วาดคำอธิบายบนหน้าจอ',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      'ให้ Skyberga วาดลูกศร กล่อง การ์ด และเส้นหมึกบนหน้าต่างเป้าหมาย แสดงผลเท่านั้น ไม่คลิก ไม่พิมพ์ ไม่เปิดลิงก์ และไม่แตะแอปที่ปกป้อง',
    'Instant commands': 'คำสั่งทันทีในเครื่อง',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      'ล้างภาพวาด พัก หยุด หรือยกเลิกได้โดยไม่ใช้โมเดล ในโหมดลงมือทำ เปิดที่อยู่เว็บหรือแอปได้ คำสั่งอื่นจะส่งไปยังโมเดล AI ที่คุณเลือก จึงไม่ได้ประมวลผลเฉพาะในคอมพิวเตอร์เครื่องนี้',
    'Navigation in Show me': 'นำทางในโหมดแสดงให้ดู',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      'อนุญาตคำสั่งนำทางเบาๆ (เลื่อน แท็บ ซูม ค้นหา ย้อนกลับ ไปข้างหน้า โหลดใหม่) ในโหมดแสดงให้ดู การคลิก ย้อนกลับการแก้ไข และเปิดแอปหรือที่อยู่ยังต้องใช้โหมดลงมือทำ',
    'Block Live mode': 'บล็อกโหมด Live',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      'จบเซสชัน Skyberga Live ที่กำลังทำงานและป้องกันการเริ่มเซสชันใหม่ ยังไม่รองรับการถอดเสียงในเครื่องและคำปลุก',
    'Verify results': 'ตรวจสอบผลลัพธ์',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      'ตรวจสอบหน้าจอและโครงสร้างการช่วยการเข้าถึงหลังขั้นตอนที่อนุมัติก่อนแจ้งว่าเสร็จสิ้น อ่านอย่างเดียว ไม่ส่งการคลิกหรือการกดปุ่มเพิ่ม',
    'Turning off Skyberga above disables all of them right away.':
      'การปิด Skyberga ด้านบนจะปิดทั้งหมดทันที',
    'Clear drawings': 'ล้างคำอธิบาย',
    'Skyberga could not draw that on screen.': 'Skyberga ไม่สามารถวาดบนหน้าจอได้',
    'Screen annotations are paused in this session.': 'คำอธิบายบนหน้าจอถูกหยุดชั่วคราวในเซสชันนี้',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga ไม่สามารถขอรหัสผ่านหรือรหัสยืนยันบนหน้าจอได้',
    'Too many annotations on screen: clear them and try again.':
      'คำอธิบายบนหน้าจอมากเกินไป โปรดล้างแล้วลองใหม่',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga ไม่สามารถวาดทับแอปที่ปกป้องหรือแผงของตัวเองได้',
    'Instant command not recognized locally.': 'ไม่รู้จักคำสั่งทันทีนี้ในเครื่อง',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      'คำสั่งทันทีนี้ไม่พร้อมใช้งานบนอุปกรณ์นี้ ลองสั่ง Skyberga ตามปกติ',
    'Switch to Act mode to run this instant command.': 'สลับไปที่โหมดลงมือทำเพื่อใช้คำสั่งทันทีนี้',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      'คำสั่งทันทีไม่สามารถทำงานบนแอปที่ปกป้องหรือแผงของ Skyberga ได้',
    'More than one matching label was found on screen. Be more specific.':
      'พบป้ายชื่อที่ตรงกันมากกว่าหนึ่งแห่งบนหน้าจอ โปรดระบุให้ชัดเจนขึ้น',
    'That label or app was not found in the active window.':
      'ไม่พบป้ายชื่อหรือแอปนั้นในหน้าต่างที่ใช้งานอยู่',
    'The target changed before the click. Try the command again.':
      'เป้าหมายเปลี่ยนไปก่อนคลิก ลองสั่งใหม่อีกครั้ง',
    'Label click cancelled.': 'ยกเลิกการคลิกตามป้ายชื่อแล้ว',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      'เปิดการค้นหาแล้ว โปรดพิมพ์คำค้นเอง Skyberga ไม่ได้พิมพ์ให้',
    'Skyberga is paused. Resume before running commands.':
      'Skyberga ถูกหยุดชั่วคราว โปรดทำต่อก่อนรันคำสั่ง',
    'Only plain http or https addresses without login info can be opened.':
      'เปิดได้เฉพาะที่อยู่ http หรือ https ธรรมดาที่ไม่มีข้อมูลล็อกอินเท่านั้น',
    'Continuous wake word': 'ฟังคำปลุกต่อเนื่อง',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      'ฟังคำปลุกที่ตั้งค่าไว้ในเครื่อง (ค่าเริ่มต้น "skyberga") ก่อนเปิดคำขอ ข้อความก่อนคำปลุกจะถูกทิ้ง ปิดเสียงจะหยุดฟัง และไม่บันทึกเสียงลงดิสก์',
    'Paused: you spoke.': 'หยุดชั่วคราว: คุณพูดแทรก',
    'The previous action already happened; pending actions were cancelled.':
      'การทำงานก่อนหน้าเกิดขึ้นแล้ว ยกเลิกรายการที่รอดำเนินการทั้งหมดแล้ว',
    'Voice input is unavailable right now.': 'ไม่พร้อมรับเสียงในขณะนี้',
    'On-device speech recognition is unavailable on this device.':
      'การรู้จำเสียงบนอุปกรณ์ไม่พร้อมใช้งานบนเครื่องนี้',
    'Say the wake word before giving a voice command.': 'พูดคำปลุกก่อนสั่งงานด้วยเสียง',
    'Retry once when unconfirmed': 'ลองอีกครั้งหนึ่งครั้งเมื่อยังไม่ยืนยัน',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      'อนุญาตให้ลองคลิกเดี่ยวแบบง่ายซ้ำได้สูงสุดหนึ่งครั้งเมื่อการตรวจสอบไม่ได้รับหลักฐาน จะไม่ลองซ้ำกับการกระทำอื่นหรือความล้มเหลวที่ยืนยันแล้ว',
    Done: 'เสร็จสิ้น',
    'Could not confirm it finished — check the screen.':
      'ไม่สามารถยืนยันได้ว่าเสร็จสิ้น — โปรดตรวจสอบหน้าจอ',
    'The expected change did not appear on the target window.':
      'การเปลี่ยนแปลงที่คาดไว้ไม่ปรากฏบนหน้าต่างเป้าหมาย',
    'Stopped because an unexpected dialog or window change appeared.':
      'หยุดการทำงานเนื่องจากมีหน้าต่างโต้ตอบที่ไม่คาดคิดหรือขนาดหน้าต่างเปลี่ยนไป',
    'Stopped because a step did not produce the expected result.':
      'หยุดการทำงานเนื่องจากขั้นตอนหนึ่งไม่เกิดผลลัพธ์ตามที่คาดไว้',
  },
  'zh-CN': {
    'Skyberga Quick': 'Skyberga 快捷模式',
    'Enable Skyberga Quick': '启用 Skyberga 快捷模式',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '开启下方的本地快捷功能。每项始终遵循总开关、受保护应用和单次批准规则。',
    'Draw on screen': '屏幕标注',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允许 Skyberga 在目标窗口上绘制箭头、方框、卡片和笔迹。仅用于视觉展示，绝不点击、输入或打开链接，受保护应用保持排除。',
    'Instant commands': '本地即时指令',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '无需模型即可清除绘图、暂停、停止或取消。在操作模式下可打开网页地址或应用。其他指令会发送到你选择的 AI 模型，因此不只在这台电脑上处理。',
    'Navigation in Show me': '指引模式下允许导航',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '允许在指引模式下执行轻量导航指令（滚动、标签页、缩放、查找、后退、前进和刷新）。点击、撤销以及打开应用或网址仍需执行模式。',
    'Block Live mode': '阻止 Live 模式',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      '结束正在运行的 Skyberga Live 会话并阻止新会话。本地转写和唤醒词尚不可用。',
    'Verify results': '结果校验',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '在批准的步骤执行后检查屏幕和辅助功能树再报告完成。只读检查，绝不会发送额外点击或按键。',
    'Turning off Skyberga above disables all of them right away.':
      '关闭上方的 Skyberga 会立即停用全部选项。',
    'Clear drawings': '清除标注',
    'Skyberga could not draw that on screen.': 'Skyberga 无法在屏幕上绘制该标注。',
    'Screen annotations are paused in this session.': '此会话中的屏幕标注已暂停。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga 不能在屏幕上要求输入密码或验证码。',
    'Too many annotations on screen: clear them and try again.':
      '屏幕上的标注过多：请先清除再重试。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga 不能在受保护的应用或其自身面板上绘制。',
    'Instant command not recognized locally.': '本地未识别该即时指令。',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '此设备暂不支持该即时指令。请像平时一样向 Skyberga 提问。',
    'Switch to Act mode to run this instant command.': '请切换到执行模式后再运行该即时指令。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '即时指令无法作用于受保护的应用或 Skyberga 自身面板。',
    'More than one matching label was found on screen. Be more specific.':
      '屏幕上找到多个匹配的标签，请说得更具体一些。',
    'That label or app was not found in the active window.': '在当前窗口未找到该标签或应用。',
    'The target changed before the click. Try the command again.':
      '点击前目标已发生变化，请重新发出指令。',
    'Label click cancelled.': '已取消标签点击。',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '已打开查找。请自行输入搜索词，Skyberga 没有替你输入。',
    'Skyberga is paused. Resume before running commands.': 'Skyberga 已暂停，请先恢复再运行指令。',
    'Only plain http or https addresses without login info can be opened.':
      '仅支持打开不含账号密码的普通 http 或 https 网址。',
    'Continuous wake word': '唤醒词持续监听',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '在发起请求前于本地监听已配置的唤醒词（默认“skyberga”）。唤醒词之前的话语会被丢弃，静音即停止监听，且音频绝不写入磁盘。',
    'Paused: you spoke.': '已暂停：检测到您正在说话。',
    'The previous action already happened; pending actions were cancelled.':
      '上一步操作已经执行；已取消尚未执行的待办操作。',
    'Voice input is unavailable right now.': '当前无法使用语音输入。',
    'On-device speech recognition is unavailable on this device.':
      '此设备暂不支持本地端侧语音识别。',
    'Say the wake word before giving a voice command.': '发出语音指令前请先说出唤醒词。',
    'Retry once when unconfirmed': '未确认时重试一次',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '仅在校验未获取到任何证据时，允许对简单单击最多重试一次。绝不重试其他操作或已确认的失败。',
    Done: '已完成',
    'Could not confirm it finished — check the screen.': '无法确认是否已完成 — 请查看屏幕。',
    'The expected change did not appear on the target window.': '目标窗口未出现预期的变化。',
    'Stopped because an unexpected dialog or window change appeared.':
      '检测到意外弹窗或窗口变化，已停止。',
    'Stopped because a step did not produce the expected result.':
      '某一步骤未产生预期结果，已停止。',
  },
  'zh-TW': {
    'Skyberga Quick': 'Skyberga 快速模式',
    'Enable Skyberga Quick': '啟用 Skyberga 快速模式',
    'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.':
      '開啟下方的本機快速功能。每項一律遵守總開關、受保護應用程式與單次核准規則。',
    'Draw on screen': '螢幕標註',
    'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.':
      '允許 Skyberga 在目標視窗上繪製箭頭、方框、卡片與筆跡。僅供視覺顯示，絕不點擊、輸入或開啟連結，受保護應用程式維持排除。',
    'Instant commands': '本機即時指令',
    'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.':
      '無需模型即可清除繪圖、暫停、停止或取消。在操作模式下可開啟網頁地址或應用程式。其他指令會傳送到你選擇的 AI 模型，因此不只在這台電腦上處理。',
    'Navigation in Show me': '引導模式下允許導覽',
    'Lets light navigation commands (scroll, tabs, zoom, find, back, forward and reload) run while in Show me mode. Clicks, undo and opening apps or addresses still require Act mode.':
      '允許在引導模式下執行輕量導覽指令（捲動、分頁、縮放、尋找、上一頁、下一頁與重新整理）。點擊、復原及開啟應用程式或網址仍需執行模式。',
    'Block Live mode': '封鎖 Live 模式',
    'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.':
      '結束執行中的 Skyberga Live 工作階段並阻止新工作階段。本機轉錄和喚醒詞尚未提供。',
    'Verify results': '結果驗證',
    'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.':
      '在核准的步驟執行後檢查螢幕與輔助使用樹再回報完成。唯讀檢查，絕不會送出額外點擊或按鍵。',
    'Turning off Skyberga above disables all of them right away.':
      '關閉上方的 Skyberga 會立即停用全部選項。',
    'Clear drawings': '清除標註',
    'Skyberga could not draw that on screen.': 'Skyberga 無法在螢幕上繪製該標註。',
    'Screen annotations are paused in this session.': '此工作階段的螢幕標註已暫停。',
    'Skyberga cannot ask for passwords or codes on screen.':
      'Skyberga 不能在螢幕上要求輸入密碼或驗證碼。',
    'Too many annotations on screen: clear them and try again.':
      '螢幕上的標註過多：請先清除再重試。',
    'Skyberga cannot draw over a protected app or its own panel.':
      'Skyberga 不能在受保護的應用程式或其自身面板上繪製。',
    'Instant command not recognized locally.': '本機無法辨識該即時指令。',
    'This instant command is not available on this device. Try asking Skyberga normally.':
      '此裝置尚未支援該即時指令，請像平常一樣向 Skyberga 提問。',
    'Switch to Act mode to run this instant command.': '請切換至執行模式後再執行該即時指令。',
    'Instant commands cannot act on a protected app or the Skyberga panel.':
      '即時指令無法作用於受保護的應用程式或 Skyberga 自身面板。',
    'More than one matching label was found on screen. Be more specific.':
      '螢幕上找到多個相符標籤，請說得更具體一些。',
    'That label or app was not found in the active window.': '在目前視窗找不到該標籤或應用程式。',
    'The target changed before the click. Try the command again.':
      '點擊前目標已變更，請重新下達指令。',
    'Label click cancelled.': '已取消標籤點擊。',
    'Find opened. Type the search term yourself; Skyberga did not write it.':
      '已開啟尋找。請自行輸入搜尋字詞，Skyberga 沒有替你輸入。',
    'Skyberga is paused. Resume before running commands.': 'Skyberga 已暫停，請先繼續再執行指令。',
    'Only plain http or https addresses without login info can be opened.':
      '僅能開啟不含帳號密碼的一般 http 或 https 網址。',
    'Continuous wake word': '喚醒詞持續監聽',
    'Listens locally for the configured wake word (default "skyberga") before opening a request. Phrases before the wake word are discarded, mute stops listening, and audio is never saved to disk.':
      '在開啟請求前於本機監聽設定的喚醒詞（預設「skyberga」）。喚醒詞前的語句會被丟棄，靜音即停止監聽，且音訊絕不寫入磁碟。',
    'Paused: you spoke.': '已暫停：偵測到您正在說話。',
    'The previous action already happened; pending actions were cancelled.':
      '上一步動作已經執行；已取消尚未執行的待辦動作。',
    'Voice input is unavailable right now.': '目前無法使用語音輸入。',
    'On-device speech recognition is unavailable on this device.':
      '此裝置目前不支援本機端語音辨識。',
    'Say the wake word before giving a voice command.': '說出語音指令前請先說出喚醒詞。',
    'Retry once when unconfirmed': '未確認時重試一次',
    'Allows at most one retry of a simple single click when verification gets empty evidence. Never retries other actions or confirmed failures.':
      '僅在驗證未取得任何證據時，允許對簡單單擊最多重試一次。絕不重試其他操作或已確認的失敗。',
    Done: '已完成',
    'Could not confirm it finished — check the screen.': '無法確認是否已完成 — 請查看螢幕。',
    'The expected change did not appear on the target window.': '目標視窗未出現預期的變更。',
    'Stopped because an unexpected dialog or window change appeared.':
      '偵測到意外對話框或視窗變更，已停止。',
    'Stopped because a step did not produce the expected result.':
      '某一步驟未產生預期結果，已停止。',
  },
}
