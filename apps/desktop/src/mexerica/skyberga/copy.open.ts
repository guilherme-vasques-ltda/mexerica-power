/* eslint-disable max-lines -- One table: every app locale side by side. */
import type { Locale } from '../../i18n/languages.ts'

// Why Skyberga did not open from the conversation, and the step that helps, in every app locale.
export const OPEN_PT_BR = {
  'This Mac is not connected to Mexerica.': 'Este Mac está sem conexão com o Mexerica.',
  'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
    'O Skyberga já está aberto neste Mac. Pare no painel dele e tente de novo.',
  'Skyberga is off on this Mac.': 'O Skyberga está desligado neste Mac.',
  'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
    'O Skyberga está desligado neste servidor. Peça a quem cuida dele para ligar.',
  'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
    'O Mexerica ainda não consegue usar este Mac nesta conversa. Confira se ele é o computador escolhido aqui.',
  'Mexerica did not answer. This notice goes away when it does.':
    'O Mexerica não respondeu. Este aviso some quando ele responder.',
  'Skyberga did not open.': 'O Skyberga não abriu.',
  'This window lost contact with the app. Restart Mexerica to use Skyberga.':
    'Esta janela perdeu o contato com o app. Reinicie o Mexerica para usar o Skyberga.',
  Reconnect: 'Reconectar',
  'Restart Mexerica': 'Reiniciar o Mexerica',
  'Open Settings': 'Abrir Configurações',
  'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
    'Por enquanto, o Skyberga funciona só no Mac. Ele chega ao Windows e ao Linux em uma próxima versão.',
} as const

export type OpenKey = keyof typeof OPEN_PT_BR

export const OPEN_LOCALES: Record<Exclude<Locale, 'en'>, Record<OpenKey, string>> = {
  'pt-BR': OPEN_PT_BR,
  es: {
    'This Mac is not connected to Mexerica.': 'Este Mac no está conectado a Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga ya está abierto en este Mac. Detenlo en su panel e inténtalo de nuevo.',
    'Skyberga is off on this Mac.': 'Skyberga está desactivado en este Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga está desactivado en este servidor. Pide a quien lo administra que lo active.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica todavía no puede usar este Mac en esta conversación. Comprueba que sea el ordenador elegido aquí.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica no respondió. Este aviso desaparece cuando responda.',
    'Skyberga did not open.': 'Skyberga no se abrió.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Esta ventana perdió el contacto con la app. Reinicia Mexerica para usar Skyberga.',
    Reconnect: 'Volver a conectar',
    'Restart Mexerica': 'Reiniciar Mexerica',
    'Open Settings': 'Abrir Ajustes',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Por ahora, Skyberga solo funciona en Mac. Llegará a Windows y Linux en una próxima versión.',
  },
  'es-AR': {
    'This Mac is not connected to Mexerica.': 'Esta Mac no está conectada a Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga ya está abierto en esta Mac. Detenelo en su panel e intentá de nuevo.',
    'Skyberga is off on this Mac.': 'Skyberga está desactivado en esta Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga está desactivado en este servidor. Pedile a quien lo administra que lo active.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica todavía no puede usar esta Mac en esta conversación. Fijate que sea la computadora elegida acá.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica no respondió. Este aviso desaparece cuando responda.',
    'Skyberga did not open.': 'Skyberga no se abrió.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Esta ventana perdió el contacto con la app. Reiniciá Mexerica para usar Skyberga.',
    Reconnect: 'Volver a conectar',
    'Restart Mexerica': 'Reiniciar Mexerica',
    'Open Settings': 'Abrir Configuración',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Por ahora, Skyberga solo funciona en Mac. Va a llegar a Windows y Linux en una próxima versión.',
  },
  'pt-PT': {
    'This Mac is not connected to Mexerica.': 'Este Mac não está ligado ao Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'O Skyberga já está aberto neste Mac. Pare-o no painel dele e tente novamente.',
    'Skyberga is off on this Mac.': 'O Skyberga está desativado neste Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'O Skyberga está desativado neste servidor. Peça a quem o gere para o ativar.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'O Mexerica ainda não consegue usar este Mac nesta conversa. Confirme que é o computador escolhido aqui.',
    'Mexerica did not answer. This notice goes away when it does.':
      'O Mexerica não respondeu. Este aviso desaparece quando responder.',
    'Skyberga did not open.': 'O Skyberga não abriu.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Esta janela perdeu o contacto com a app. Reinicie o Mexerica para usar o Skyberga.',
    Reconnect: 'Religar',
    'Restart Mexerica': 'Reiniciar o Mexerica',
    'Open Settings': 'Abrir Definições',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Por agora, o Skyberga funciona apenas no Mac. Chegará ao Windows e ao Linux numa próxima versão.',
  },
  fr: {
    'This Mac is not connected to Mexerica.': 'Ce Mac n’est pas connecté à Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga est déjà ouvert sur ce Mac. Arrêtez-le dans son panneau, puis réessayez.',
    'Skyberga is off on this Mac.': 'Skyberga est désactivé sur ce Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga est désactivé sur ce serveur. Demandez à la personne qui le gère de l’activer.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica ne peut pas encore utiliser ce Mac dans cette conversation. Vérifiez que c’est bien l’ordinateur choisi ici.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica n’a pas répondu. Cet avis disparaîtra dès qu’il répondra.',
    'Skyberga did not open.': 'Skyberga ne s’est pas ouvert.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Cette fenêtre a perdu le contact avec l’app. Redémarrez Mexerica pour utiliser Skyberga.',
    Reconnect: 'Reconnecter',
    'Restart Mexerica': 'Redémarrer Mexerica',
    'Open Settings': 'Ouvrir les réglages',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Pour l’instant, Skyberga fonctionne uniquement sur Mac. Il arrivera sur Windows et Linux dans une prochaine version.',
  },
  'zh-TW': {
    'This Mac is not connected to Mexerica.': '這台 Mac 尚未連線到 Mexerica。',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga 已在這台 Mac 上開啟。請在它的面板中停止，然後再試一次。',
    'Skyberga is off on this Mac.': 'Skyberga 在這台 Mac 上已關閉。',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga 在此伺服器上已關閉。請聯絡伺服器管理者開啟。',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica 還無法在此對話中使用這台 Mac。請確認它是這裡選擇的電腦。',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica 沒有回應。恢復回應後，此通知會自動消失。',
    'Skyberga did not open.': 'Skyberga 未能開啟。',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      '此視窗與 App 失去聯繫。請重新啟動 Mexerica 以使用 Skyberga。',
    Reconnect: '重新連接',
    'Restart Mexerica': '重新啟動 Mexerica',
    'Open Settings': '開啟設定',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Skyberga 目前僅支援 Mac，後續版本會支援 Windows 和 Linux。',
  },
  'zh-CN': {
    'This Mac is not connected to Mexerica.': '这台 Mac 未连接到 Mexerica。',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga 已在这台 Mac 上打开。请在它的面板中停止，然后重试。',
    'Skyberga is off on this Mac.': 'Skyberga 在这台 Mac 上已关闭。',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga 在此服务器上已关闭。请联系服务器管理者开启。',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica 还无法在此对话中使用这台 Mac。请确认它是这里选择的电脑。',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica 没有响应。恢复响应后，此提示会自动消失。',
    'Skyberga did not open.': 'Skyberga 未能打开。',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      '此窗口与应用失去联系。请重启 Mexerica 以使用 Skyberga。',
    Reconnect: '重新连接',
    'Restart Mexerica': '重启 Mexerica',
    'Open Settings': '打开设置',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Skyberga 目前仅支持 Mac，后续版本会支持 Windows 和 Linux。',
  },
  ja: {
    'This Mac is not connected to Mexerica.': 'この Mac は Mexerica に接続されていません。',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga はこの Mac ですでに開いています。パネルで停止してから、もう一度お試しください。',
    'Skyberga is off on this Mac.': 'この Mac では Skyberga がオフになっています。',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'このサーバーでは Skyberga がオフになっています。サーバーの管理者に有効化を依頼してください。',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica はまだこの会話でこの Mac を使えません。ここで選択したコンピュータか確認してください。',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica から応答がありません。応答が戻るとこの通知は消えます。',
    'Skyberga did not open.': 'Skyberga を開けませんでした。',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'このウインドウはアプリと通信できなくなりました。Skyberga を使うには Mexerica を再起動してください。',
    Reconnect: '再接続',
    'Restart Mexerica': 'Mexerica を再起動',
    'Open Settings': '設定を開く',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Skyberga は現在 Mac でのみ使えます。Windows と Linux には今後のバージョンで対応します。',
  },
  ko: {
    'This Mac is not connected to Mexerica.': '이 Mac이 Mexerica에 연결되어 있지 않습니다.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga가 이 Mac에서 이미 열려 있습니다. 해당 패널에서 중지한 뒤 다시 시도하세요.',
    'Skyberga is off on this Mac.': '이 Mac에서 Skyberga가 꺼져 있습니다.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      '이 서버에서 Skyberga가 꺼져 있습니다. 서버 관리자에게 켜 달라고 요청하세요.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      '아직 이 대화에서 Mexerica가 이 Mac을 사용할 수 없습니다. 여기서 선택한 컴퓨터인지 확인하세요.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica가 응답하지 않았습니다. 응답이 돌아오면 이 알림은 사라집니다.',
    'Skyberga did not open.': 'Skyberga가 열리지 않았습니다.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      '이 창과 앱의 연결이 끊겼습니다. Skyberga를 사용하려면 Mexerica를 다시 시작하세요.',
    Reconnect: '다시 연결',
    'Restart Mexerica': 'Mexerica 다시 시작',
    'Open Settings': '설정 열기',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      '지금은 Mac에서만 Skyberga를 사용할 수 있습니다. Windows와 Linux는 이후 버전에서 지원됩니다.',
  },
  th: {
    'This Mac is not connected to Mexerica.': 'Mac เครื่องนี้ไม่ได้เชื่อมต่อกับ Mexerica',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga เปิดอยู่แล้วบน Mac เครื่องนี้ หยุดในแผงของ Skyberga แล้วลองอีกครั้ง',
    'Skyberga is off on this Mac.': 'Skyberga ปิดอยู่บน Mac เครื่องนี้',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga ปิดอยู่บนเซิร์ฟเวอร์นี้ ขอให้ผู้ดูแลเซิร์ฟเวอร์เปิดใช้งาน',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica ยังใช้ Mac เครื่องนี้ในการสนทนานี้ไม่ได้ ตรวจสอบว่าเป็นคอมพิวเตอร์ที่เลือกไว้ที่นี่',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica ไม่ตอบกลับ ข้อความนี้จะหายไปเมื่อมีการตอบกลับ',
    'Skyberga did not open.': 'Skyberga ไม่เปิด',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'หน้าต่างนี้ขาดการติดต่อกับแอป เริ่ม Mexerica ใหม่เพื่อใช้ Skyberga',
    Reconnect: 'เชื่อมต่อใหม่',
    'Restart Mexerica': 'เริ่ม Mexerica ใหม่',
    'Open Settings': 'เปิดการตั้งค่า',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'ตอนนี้ Skyberga ใช้ได้เฉพาะบน Mac และจะรองรับ Windows กับ Linux ในเวอร์ชันถัดไป',
  },
  id: {
    'This Mac is not connected to Mexerica.': 'Mac ini tidak terhubung ke Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga sudah terbuka di Mac ini. Hentikan di panelnya, lalu coba lagi.',
    'Skyberga is off on this Mac.': 'Skyberga nonaktif di Mac ini.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga nonaktif di server ini. Minta pengelola server untuk mengaktifkannya.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica belum bisa memakai Mac ini dalam percakapan ini. Pastikan ini komputer yang dipilih di sini.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica tidak menjawab. Pemberitahuan ini hilang saat ada jawaban.',
    'Skyberga did not open.': 'Skyberga tidak terbuka.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Jendela ini kehilangan kontak dengan aplikasi. Mulai ulang Mexerica untuk memakai Skyberga.',
    Reconnect: 'Hubungkan ulang',
    'Restart Mexerica': 'Mulai ulang Mexerica',
    'Open Settings': 'Buka Pengaturan',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Saat ini Skyberga hanya berjalan di Mac. Windows dan Linux akan didukung di versi mendatang.',
  },
  hi: {
    'This Mac is not connected to Mexerica.': 'यह Mac Mexerica से कनेक्ट नहीं है।',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga इस Mac पर पहले से खुला है। उसके पैनल में उसे रोकें, फिर कोशिश करें।',
    'Skyberga is off on this Mac.': 'Skyberga इस Mac पर बंद है।',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga इस सर्वर पर बंद है। सर्वर संभालने वाले से इसे चालू करने को कहें।',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica अभी इस बातचीत में इस Mac का इस्तेमाल नहीं कर सकता। देखें कि यहाँ यही कंप्यूटर चुना गया है।',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica ने जवाब नहीं दिया। जवाब मिलते ही यह सूचना हट जाएगी।',
    'Skyberga did not open.': 'Skyberga नहीं खुला।',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'इस विंडो का ऐप से संपर्क टूट गया। Skyberga इस्तेमाल करने के लिए Mexerica को फिर से शुरू करें।',
    Reconnect: 'पुनः कनेक्ट करें',
    'Restart Mexerica': 'Mexerica फिर से शुरू करें',
    'Open Settings': 'सेटिंग्स खोलें',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'अभी Skyberga केवल Mac पर चलता है। Windows और Linux पर यह आने वाले संस्करण में मिलेगा।',
  },
  it: {
    'This Mac is not connected to Mexerica.': 'Questo Mac non è connesso a Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga è già aperto su questo Mac. Fermalo nel suo pannello, poi riprova.',
    'Skyberga is off on this Mac.': 'Skyberga è disattivato su questo Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga è disattivato su questo server. Chiedi a chi lo gestisce di attivarlo.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica non può ancora usare questo Mac in questa conversazione. Controlla che sia il computer scelto qui.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica non ha risposto. Questo avviso sparisce quando risponde.',
    'Skyberga did not open.': 'Skyberga non si è aperto.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Questa finestra ha perso il contatto con l’app. Riavvia Mexerica per usare Skyberga.',
    Reconnect: 'Riconnetti',
    'Restart Mexerica': 'Riavvia Mexerica',
    'Open Settings': 'Apri Impostazioni',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Per ora Skyberga funziona solo su Mac. Arriverà su Windows e Linux in una prossima versione.',
  },
  bn: {
    'This Mac is not connected to Mexerica.': 'এই Mac Mexerica-এর সঙ্গে সংযুক্ত নেই।',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga এই Mac-এ আগে থেকেই খোলা আছে। তার প্যানেলে সেটি থামান, তারপর আবার চেষ্টা করুন।',
    'Skyberga is off on this Mac.': 'Skyberga এই Mac-এ বন্ধ আছে।',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga এই সার্ভারে বন্ধ আছে। যিনি সার্ভার চালান তাঁকে এটি চালু করতে বলুন।',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica এখনও এই কথোপকথনে এই Mac ব্যবহার করতে পারছে না। এখানে এই কম্পিউটারটিই বেছে নেওয়া আছে কি না দেখুন।',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica সাড়া দেয়নি। সাড়া দিলে এই বার্তা চলে যাবে।',
    'Skyberga did not open.': 'Skyberga খোলেনি।',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'এই উইন্ডো অ্যাপের সঙ্গে যোগাযোগ হারিয়েছে। Skyberga ব্যবহার করতে Mexerica পুনরায় চালু করুন।',
    Reconnect: 'পুনরায় সংযোগ করুন',
    'Restart Mexerica': 'Mexerica পুনরায় চালু করুন',
    'Open Settings': 'সেটিংস খুলুন',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'এখন Skyberga শুধু Mac-এ চলে। Windows ও Linux-এ এটি পরের কোনো সংস্করণে আসবে।',
  },
  ru: {
    'This Mac is not connected to Mexerica.': 'Этот Mac не подключён к Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga уже открыт на этом Mac. Остановите его на его панели и повторите попытку.',
    'Skyberga is off on this Mac.': 'Skyberga выключен на этом Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga выключен на этом сервере. Попросите того, кто им управляет, включить его.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica пока не может использовать этот Mac в этой беседе. Проверьте, что здесь выбран именно этот компьютер.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica не отвечает. Это уведомление исчезнет, когда ответ придёт.',
    'Skyberga did not open.': 'Skyberga не открылся.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Это окно потеряло связь с приложением. Перезапустите Mexerica, чтобы использовать Skyberga.',
    Reconnect: 'Подключить снова',
    'Restart Mexerica': 'Перезапустить Mexerica',
    'Open Settings': 'Открыть настройки',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Пока Skyberga работает только на Mac. В Windows и Linux он появится в одной из следующих версий.',
  },
  ur: {
    'This Mac is not connected to Mexerica.': 'یہ Mac Mexerica سے منسلک نہیں ہے۔',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga اس Mac پر پہلے سے کھلا ہے۔ اسے اس کے پینل میں روکیں، پھر دوبارہ کوشش کریں۔',
    'Skyberga is off on this Mac.': 'Skyberga اس Mac پر بند ہے۔',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga اس سرور پر بند ہے۔ سرور چلانے والے سے اسے آن کرنے کو کہیں۔',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica ابھی اس گفتگو میں یہ Mac استعمال نہیں کر سکتا۔ دیکھیں کہ یہاں یہی کمپیوٹر منتخب ہے۔',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica نے جواب نہیں دیا۔ جواب ملتے ہی یہ اطلاع ہٹ جائے گی۔',
    'Skyberga did not open.': 'Skyberga نہیں کھلا۔',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'اس ونڈو کا ایپ سے رابطہ ٹوٹ گیا۔ Skyberga استعمال کرنے کے لیے Mexerica دوبارہ شروع کریں۔',
    Reconnect: 'دوبارہ جڑیں',
    'Restart Mexerica': 'Mexerica دوبارہ شروع کریں',
    'Open Settings': 'ترتیبات کھولیں',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'فی الحال Skyberga صرف Mac پر چلتا ہے۔ Windows اور Linux پر یہ آنے والے ورژن میں آئے گا۔',
  },
  gn: {
    'This Mac is not connected to Mexerica.': 'Ko Mac noñembojoajúi Mexerica ndive.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga ojepe’áma ko Mac-pe. Embogue ipanel-pe ha eñeha’ã jey.',
    'Skyberga is off on this Mac.': 'Skyberga oñembogue ko Mac-pe.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga oñembogue ko servidor-pe. Ejerure pe oñangarekóvape tomyandy.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica ndaikatúi gueteri oipuru ko Mac ko ñomongetápe. Ehecha ha’épa pe mohendaha ojeporavóva ápe.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica nombohovái. Ko marandu oguéta ombohovái vove.',
    'Skyberga did not open.': 'Skyberga ndojepe’ái.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Ko ovetã okañy app-gui. Emoñepyrũ jey Mexerica eipuru hag̃ua Skyberga.',
    Reconnect: 'Oñembojoaju jey',
    'Restart Mexerica': 'Emoñepyrũ jey Mexerica',
    'Open Settings': 'Embojuruja Ñemboheko',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Ko’ág̃a Skyberga omba’apo Mac-pe añoite. Og̃uahẽta Windows ha Linux-pe ambue versión oúvape.',
  },
  de: {
    'This Mac is not connected to Mexerica.': 'Dieser Mac ist nicht mit Mexerica verbunden.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga ist auf diesem Mac bereits geöffnet. Stoppen Sie es in seinem Fenster und versuchen Sie es erneut.',
    'Skyberga is off on this Mac.': 'Skyberga ist auf diesem Mac ausgeschaltet.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga ist auf diesem Server ausgeschaltet. Bitten Sie die zuständige Person, es einzuschalten.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica kann diesen Mac in dieser Unterhaltung noch nicht nutzen. Prüfen Sie, ob er hier als Computer ausgewählt ist.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica hat nicht geantwortet. Dieser Hinweis verschwindet, sobald eine Antwort kommt.',
    'Skyberga did not open.': 'Skyberga wurde nicht geöffnet.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Dieses Fenster hat den Kontakt zur App verloren. Starten Sie Mexerica neu, um Skyberga zu nutzen.',
    Reconnect: 'Wieder verbinden',
    'Restart Mexerica': 'Mexerica neu starten',
    'Open Settings': 'Einstellungen öffnen',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Skyberga läuft derzeit nur auf dem Mac. Windows und Linux folgen in einer späteren Version.',
  },
  pl: {
    'This Mac is not connected to Mexerica.': 'Ten Mac nie jest połączony z Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga jest już otwarta na tym Macu. Zatrzymaj ją w jej panelu i spróbuj ponownie.',
    'Skyberga is off on this Mac.': 'Skyberga jest wyłączona na tym Macu.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga jest wyłączona na tym serwerze. Poproś osobę, która nim zarządza, o włączenie.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica nie może jeszcze używać tego Maca w tej rozmowie. Sprawdź, czy to ten komputer jest tu wybrany.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica nie odpowiada. Ten komunikat zniknie, gdy odpowie.',
    'Skyberga did not open.': 'Skyberga się nie otworzyła.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'To okno straciło kontakt z aplikacją. Uruchom Mexerica ponownie, aby korzystać ze Skyberga.',
    Reconnect: 'Połącz ponownie',
    'Restart Mexerica': 'Uruchom ponownie Mexerica',
    'Open Settings': 'Otwórz ustawienia',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Na razie Skyberga działa tylko na Macu. W systemach Windows i Linux pojawi się w jednej z kolejnych wersji.',
  },
  uk: {
    'This Mac is not connected to Mexerica.': 'Цей Mac не підключено до Mexerica.',
    'Skyberga is already open on this Mac. Stop it in its panel, then try again.':
      'Skyberga вже відкрито на цьому Mac. Зупиніть його на його панелі та спробуйте ще раз.',
    'Skyberga is off on this Mac.': 'Skyberga вимкнено на цьому Mac.',
    'Skyberga is turned off on this server. Ask whoever runs it to turn it on.':
      'Skyberga вимкнено на цьому сервері. Попросіть того, хто ним керує, увімкнути його.',
    'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.':
      'Mexerica ще не може використовувати цей Mac у цій розмові. Перевірте, що тут вибрано саме цей комп’ютер.',
    'Mexerica did not answer. This notice goes away when it does.':
      'Mexerica не відповідає. Це сповіщення зникне, коли надійде відповідь.',
    'Skyberga did not open.': 'Skyberga не відкрився.',
    'This window lost contact with the app. Restart Mexerica to use Skyberga.':
      'Це вікно втратило зв’язок із застосунком. Перезапустіть Mexerica, щоб користуватися Skyberga.',
    Reconnect: 'Підключити знову',
    'Restart Mexerica': 'Перезапустити Mexerica',
    'Open Settings': 'Відкрити налаштування',
    'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.':
      'Поки що Skyberga працює лише на Mac. У Windows і Linux він з’явиться в одній із наступних версій.',
  },
}
