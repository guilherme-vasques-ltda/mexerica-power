// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The engine card's text (MEP-1078) in every app locale, like the Quick copy: English keys and
// one table per locale, kept out of the app's global catalog.
/* eslint-disable max-lines */
import type { Locale } from '../../i18n/languages.ts'

export const ENGINE_PT_BR = {
  'Skyberga engine': 'Motor do Skyberga',
  'I could not check the engine on this computer.':
    'Não consegui verificar o motor neste computador.',
  'Cua Driver {version}, built into Mexerica, is ready on this computer.':
    'O Cua Driver {version}, que vem com o Mexerica, está pronto neste computador.',
  'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
    'O Cua Driver {version} está aqui, mas o macOS ainda não liberou {grants}. Ative em Ajustes do Sistema › Privacidade e Segurança.',
  'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
    'Esta cópia tem o Cua Driver {version}; o Skyberga precisa do {required} ou mais novo. Atualize o Mexerica.',
  'The engine is not in the developer runtime folder. Prepare the runtime again.':
    'O motor não está na pasta de runtime de desenvolvimento. Prepare o runtime de novo.',
  'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
    'O motor não está dentro desta cópia do Mexerica. Atualize ou reinstale o Mexerica.',
  'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
    'O motor está aqui, mas não iniciou. Reinicie o Mexerica; se continuar falhando, reinstale.',
  'The engine runs on macOS and Windows only.': 'O motor só funciona no macOS e no Windows.',
  'Checking the engine…': 'Verificando o motor…',
  Accessibility: 'Acessibilidade',
  'Screen Recording': 'Gravação da Tela',
}

export type EngineKey = keyof typeof ENGINE_PT_BR

export const ENGINE_LOCALES: Record<Exclude<Locale, 'en'>, Record<EngineKey, string>> = {
  'pt-BR': ENGINE_PT_BR,
  es: {
    'Skyberga engine': 'Motor de Skyberga',
    'I could not check the engine on this computer.':
      'No pude comprobar el motor en este ordenador.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, incluido en Mexerica, está listo en este ordenador.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} está aquí, pero macOS aún no ha permitido {grants}. Actívalo en Ajustes del Sistema › Privacidad y seguridad.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Esta copia tiene Cua Driver {version}; Skyberga necesita {required} o posterior. Actualiza Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'El motor no está en la carpeta de runtime de desarrollo. Vuelve a preparar el runtime.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'El motor no está dentro de esta copia de Mexerica. Actualiza o reinstala Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'El motor está aquí, pero no arrancó. Reinicia Mexerica; si sigue fallando, reinstálalo.',
    'The engine runs on macOS and Windows only.': 'El motor solo funciona en macOS y Windows.',
    'Checking the engine…': 'Comprobando el motor…',
    Accessibility: 'Accesibilidad',
    'Screen Recording': 'Grabación de pantalla',
  },
  fr: {
    'Skyberga engine': 'Moteur de Skyberga',
    'I could not check the engine on this computer.':
      'Je n’ai pas pu vérifier le moteur sur cet ordinateur.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, intégré à Mexerica, est prêt sur cet ordinateur.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} est présent, mais macOS n’a pas encore autorisé {grants}. Activez-le dans Réglages Système › Confidentialité et sécurité.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Cette copie contient Cua Driver {version} ; Skyberga a besoin de {required} ou plus récent. Mettez à jour Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Le moteur n’est pas dans le dossier de runtime de développement. Préparez à nouveau le runtime.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Le moteur n’est pas dans cette copie de Mexerica. Mettez à jour ou réinstallez Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Le moteur est présent mais n’a pas démarré. Redémarrez Mexerica ; si l’échec persiste, réinstallez-le.',
    'The engine runs on macOS and Windows only.':
      'Le moteur fonctionne uniquement sur macOS et Windows.',
    'Checking the engine…': 'Vérification du moteur…',
    Accessibility: 'Accessibilité',
    'Screen Recording': 'Enregistrement de l’écran',
  },
  id: {
    'Skyberga engine': 'Mesin Skyberga',
    'I could not check the engine on this computer.':
      'Saya tidak dapat memeriksa mesin di komputer ini.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, bawaan Mexerica, siap di komputer ini.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} ada di sini, tetapi macOS belum mengizinkan {grants}. Aktifkan di Pengaturan Sistem › Privasi & Keamanan.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Salinan ini memiliki Cua Driver {version}; Skyberga memerlukan {required} atau yang lebih baru. Perbarui Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Mesin tidak ada di folder runtime pengembangan. Siapkan runtime lagi.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Mesin tidak ada di dalam salinan Mexerica ini. Perbarui atau instal ulang Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Mesin ada di sini tetapi tidak mau berjalan. Mulai ulang Mexerica; jika terus gagal, instal ulang.',
    'The engine runs on macOS and Windows only.': 'Mesin hanya berjalan di macOS dan Windows.',
    'Checking the engine…': 'Memeriksa mesin…',
    Accessibility: 'Aksesibilitas',
    'Screen Recording': 'Perekaman Layar',
  },
  ja: {
    'Skyberga engine': 'Skyberga のエンジン',
    'I could not check the engine on this computer.':
      'このコンピュータのエンジンを確認できませんでした。',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica に組み込まれた Cua Driver {version} は、このコンピュータで使用できます。',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} はありますが、macOS がまだ {grants} を許可していません。システム設定 › プライバシーとセキュリティでオンにしてください。',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'このコピーの Cua Driver は {version} です。Skyberga には {required} 以降が必要です。Mexerica をアップデートしてください。',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'エンジンが開発用ランタイムフォルダにありません。ランタイムをもう一度準備してください。',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'エンジンがこの Mexerica に含まれていません。Mexerica をアップデートまたは再インストールしてください。',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'エンジンはありますが起動しませんでした。Mexerica を再起動し、失敗が続く場合は再インストールしてください。',
    'The engine runs on macOS and Windows only.': 'エンジンは macOS と Windows でのみ動作します。',
    'Checking the engine…': 'エンジンを確認しています…',
    Accessibility: 'アクセシビリティ',
    'Screen Recording': '画面収録',
  },
  ko: {
    'Skyberga engine': 'Skyberga 엔진',
    'I could not check the engine on this computer.': '이 컴퓨터에서 엔진을 확인할 수 없었습니다.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica에 포함된 Cua Driver {version}이(가) 이 컴퓨터에서 준비되었습니다.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version}이(가) 있지만 macOS가 아직 {grants}을(를) 허용하지 않았습니다. 시스템 설정 › 개인정보 보호 및 보안에서 켜세요.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      '이 사본에는 Cua Driver {version}이(가) 있습니다. Skyberga에는 {required} 이상이 필요합니다. Mexerica를 업데이트하세요.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      '엔진이 개발용 런타임 폴더에 없습니다. 런타임을 다시 준비하세요.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      '엔진이 이 Mexerica 사본에 없습니다. Mexerica를 업데이트하거나 다시 설치하세요.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      '엔진이 있지만 시작되지 않았습니다. Mexerica를 다시 시작하고, 계속 실패하면 다시 설치하세요.',
    'The engine runs on macOS and Windows only.': '엔진은 macOS와 Windows에서만 작동합니다.',
    'Checking the engine…': '엔진 확인 중…',
    Accessibility: '손쉬운 사용',
    'Screen Recording': '화면 기록',
  },
  th: {
    'Skyberga engine': 'เอนจินของ Skyberga',
    'I could not check the engine on this computer.': 'ตรวจสอบเอนจินบนคอมพิวเตอร์เครื่องนี้ไม่ได้',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version} ที่มาพร้อม Mexerica พร้อมใช้งานบนคอมพิวเตอร์เครื่องนี้แล้ว',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'มี Cua Driver {version} อยู่ แต่ macOS ยังไม่อนุญาต {grants} เปิดได้ที่ การตั้งค่าระบบ › ความเป็นส่วนตัวและความปลอดภัย',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'สำเนานี้มี Cua Driver {version} แต่ Skyberga ต้องใช้ {required} ขึ้นไป โปรดอัปเดต Mexerica',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'ไม่พบเอนจินในโฟลเดอร์รันไทม์สำหรับนักพัฒนา โปรดเตรียมรันไทม์อีกครั้ง',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'ไม่พบเอนจินในสำเนา Mexerica นี้ โปรดอัปเดตหรือติดตั้ง Mexerica ใหม่',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'มีเอนจินอยู่แต่เริ่มทำงานไม่ได้ โปรดรีสตาร์ต Mexerica หากยังล้มเหลวให้ติดตั้งใหม่',
    'The engine runs on macOS and Windows only.': 'เอนจินทำงานได้เฉพาะบน macOS และ Windows',
    'Checking the engine…': 'กำลังตรวจสอบเอนจิน…',
    Accessibility: 'การช่วยการเข้าถึง',
    'Screen Recording': 'การบันทึกหน้าจอ',
  },
  'zh-CN': {
    'Skyberga engine': 'Skyberga 引擎',
    'I could not check the engine on this computer.': '无法检查这台电脑上的引擎。',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica 内置的 Cua Driver {version} 已在这台电脑上就绪。',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} 已就位，但 macOS 尚未允许{grants}。请在“系统设置 › 隐私与安全性”中开启。',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      '此副本中的 Cua Driver 为 {version}；Skyberga 需要 {required} 或更高版本。请更新 Mexerica。',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      '引擎不在开发运行时文件夹中。请重新准备运行时。',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      '此 Mexerica 副本中没有引擎。请更新或重新安装 Mexerica。',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      '引擎已就位但未能启动。请重启 Mexerica；如果仍然失败，请重新安装。',
    'The engine runs on macOS and Windows only.': '引擎仅支持 macOS 和 Windows。',
    'Checking the engine…': '正在检查引擎…',
    Accessibility: '辅助功能',
    'Screen Recording': '屏幕录制',
  },
  'zh-TW': {
    'Skyberga engine': 'Skyberga 引擎',
    'I could not check the engine on this computer.': '無法檢查這台電腦上的引擎。',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica 內建的 Cua Driver {version} 已在這台電腦上就緒。',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} 已就位，但 macOS 尚未允許{grants}。請在「系統設定 › 隱私權與安全性」中開啟。',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      '此副本中的 Cua Driver 為 {version}；Skyberga 需要 {required} 或更新版本。請更新 Mexerica。',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      '引擎不在開發執行階段資料夾中。請重新準備執行階段。',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      '此 Mexerica 副本中沒有引擎。請更新或重新安裝 Mexerica。',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      '引擎已就位但未能啟動。請重新啟動 Mexerica；如果仍然失敗，請重新安裝。',
    'The engine runs on macOS and Windows only.': '引擎僅支援 macOS 與 Windows。',
    'Checking the engine…': '正在檢查引擎…',
    Accessibility: '輔助使用',
    'Screen Recording': '螢幕錄製',
  },
  'es-AR': {
    'Skyberga engine': 'Motor de Skyberga',
    'I could not check the engine on this computer.':
      'No pude revisar el motor en esta computadora.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, incluido en Mexerica, está listo en esta computadora.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} está acá, pero macOS todavía no permitió {grants}. Activalo en Ajustes del Sistema › Privacidad y seguridad.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Esta copia tiene Cua Driver {version}; Skyberga necesita {required} o más nuevo. Actualizá Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'El motor no está en la carpeta de desarrollo. Volvé a prepararla.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'El motor no está dentro de esta copia de Mexerica. Actualizá o reinstalá Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'El motor está acá, pero no arrancó. Reiniciá Mexerica; si sigue fallando, reinstalalo.',
    'The engine runs on macOS and Windows only.': 'El motor solo funciona en macOS y Windows.',
    'Checking the engine…': 'Revisando el motor…',
    Accessibility: 'Accesibilidad',
    'Screen Recording': 'Grabación de pantalla',
  },
  'pt-PT': {
    'Skyberga engine': 'Motor do Skyberga',
    'I could not check the engine on this computer.':
      'Não foi possível verificar o motor neste computador.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'O Cua Driver {version}, incluído no Mexerica, está pronto neste computador.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'O Cua Driver {version} está aqui, mas o macOS ainda não permitiu {grants}. Ative em Definições do Sistema › Privacidade e Segurança.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Esta cópia tem o Cua Driver {version}; o Skyberga precisa do {required} ou mais recente. Atualize o Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'O motor não está na pasta de desenvolvimento. Prepare-a novamente.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'O motor não está dentro desta cópia do Mexerica. Atualize ou reinstale o Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'O motor está aqui, mas não iniciou. Reinicie o Mexerica; se continuar a falhar, reinstale.',
    'The engine runs on macOS and Windows only.': 'O motor funciona apenas no macOS e no Windows.',
    'Checking the engine…': 'A verificar o motor…',
    Accessibility: 'Acessibilidade',
    'Screen Recording': 'Gravação do ecrã',
  },
  hi: {
    'Skyberga engine': 'Skyberga इंजन',
    'I could not check the engine on this computer.':
      'मैं इस कंप्यूटर पर इंजन की जाँच नहीं कर सका।',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica में बना Cua Driver {version} इस कंप्यूटर पर तैयार है।',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} यहाँ है, लेकिन macOS ने अभी {grants} की अनुमति नहीं दी है। इसे सिस्टम सेटिंग्स › गोपनीयता और सुरक्षा में चालू करें।',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'इस कॉपी में Cua Driver {version} है; Skyberga को {required} या नया चाहिए। Mexerica अपडेट करें।',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'इंजन डेवलपर फ़ोल्डर में नहीं है। उसे फिर से तैयार करें।',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'इंजन Mexerica की इस कॉपी में नहीं है। Mexerica को अपडेट या फिर से इंस्टॉल करें।',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'इंजन यहाँ है लेकिन शुरू नहीं हुआ। Mexerica को फिर से शुरू करें; फिर भी न चले तो फिर से इंस्टॉल करें।',
    'The engine runs on macOS and Windows only.': 'इंजन केवल macOS और Windows पर चलता है।',
    'Checking the engine…': 'इंजन की जाँच हो रही है…',
    Accessibility: 'एक्सेसिबिलिटी',
    'Screen Recording': 'स्क्रीन रिकॉर्डिंग',
  },
  it: {
    'Skyberga engine': 'Motore Skyberga',
    'I could not check the engine on this computer.':
      'Impossibile controllare il motore su questo computer.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, integrato in Mexerica, è pronto su questo computer.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} è presente, ma macOS non ha ancora consentito {grants}. Attivalo in Impostazioni di Sistema › Privacy e sicurezza.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Questa copia ha Cua Driver {version}; Skyberga richiede {required} o successivo. Aggiorna Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Il motore non è nella cartella di sviluppo. Preparala di nuovo.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Il motore non è in questa copia di Mexerica. Aggiorna o reinstalla Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Il motore è presente ma non si è avviato. Riavvia Mexerica; se continua a fallire, reinstallalo.',
    'The engine runs on macOS and Windows only.': 'Il motore funziona solo su macOS e Windows.',
    'Checking the engine…': 'Controllo del motore…',
    Accessibility: 'Accessibilità',
    'Screen Recording': 'Registrazione schermo',
  },
  bn: {
    'Skyberga engine': 'Skyberga ইঞ্জিন',
    'I could not check the engine on this computer.':
      'আমি এই কম্পিউটারে ইঞ্জিন পরীক্ষা করতে পারিনি।',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica-এর ভেতরের Cua Driver {version} এই কম্পিউটারে প্রস্তুত।',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} এখানে আছে, কিন্তু macOS এখনো {grants} অনুমতি দেয়নি। সিস্টেম সেটিংস › গোপনীয়তা ও নিরাপত্তা থেকে চালু করুন।',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'এই কপিতে Cua Driver {version} আছে; Skyberga-র {required} বা নতুন সংস্করণ দরকার। Mexerica আপডেট করুন।',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'ইঞ্জিন ডেভেলপার ফোল্ডারে নেই। আবার প্রস্তুত করুন।',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'ইঞ্জিন Mexerica-এর এই কপিতে নেই। Mexerica আপডেট বা পুনরায় ইনস্টল করুন।',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'ইঞ্জিন আছে কিন্তু চালু হয়নি। Mexerica রিস্টার্ট করুন; বারবার ব্যর্থ হলে পুনরায় ইনস্টল করুন।',
    'The engine runs on macOS and Windows only.': 'ইঞ্জিন শুধু macOS এবং Windows-এ চলে।',
    'Checking the engine…': 'ইঞ্জিন পরীক্ষা করা হচ্ছে…',
    Accessibility: 'অ্যাক্সেসিবিলিটি',
    'Screen Recording': 'স্ক্রিন রেকর্ডিং',
  },
  ru: {
    'Skyberga engine': 'Движок Skyberga',
    'I could not check the engine on this computer.':
      'Не удалось проверить движок на этом компьютере.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, встроенный в Mexerica, готов к работе на этом компьютере.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} на месте, но macOS ещё не разрешила {grants}. Включите это в Системных настройках › Конфиденциальность и безопасность.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'В этой копии установлен Cua Driver {version}; Skyberga нужен {required} или новее. Обновите Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Движка нет в папке разработки. Подготовьте её снова.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Движка нет в этой копии Mexerica. Обновите или переустановите Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Движок на месте, но не запустился. Перезапустите Mexerica; если ошибка повторится, переустановите приложение.',
    'The engine runs on macOS and Windows only.': 'Движок работает только на macOS и Windows.',
    'Checking the engine…': 'Проверка движка…',
    Accessibility: 'Универсальный доступ',
    'Screen Recording': 'Запись экрана',
  },
  ur: {
    'Skyberga engine': 'Skyberga انجن',
    'I could not check the engine on this computer.': 'اس کمپیوٹر پر انجن چیک نہیں ہو سکا۔',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Mexerica میں شامل Cua Driver {version} اس کمپیوٹر پر تیار ہے۔',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} موجود ہے، لیکن macOS نے ابھی {grants} کی اجازت نہیں دی۔ اسے سسٹم ترتیبات › رازداری اور سیکیورٹی میں آن کریں۔',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'اس کاپی میں Cua Driver {version} ہے؛ Skyberga کو {required} یا نیا چاہیے۔ Mexerica اپ ڈیٹ کریں۔',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'انجن ڈیولپر فولڈر میں نہیں ہے۔ اسے دوبارہ تیار کریں۔',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'انجن Mexerica کی اس کاپی میں نہیں ہے۔ Mexerica اپ ڈیٹ یا دوبارہ انسٹال کریں۔',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'انجن موجود ہے لیکن شروع نہیں ہوا۔ Mexerica دوبارہ شروع کریں؛ اگر مسئلہ رہے تو دوبارہ انسٹال کریں۔',
    'The engine runs on macOS and Windows only.': 'انجن صرف macOS اور Windows پر چلتا ہے۔',
    'Checking the engine…': 'انجن چیک ہو رہا ہے…',
    Accessibility: 'رسائی',
    'Screen Recording': 'اسکرین ریکارڈنگ',
  },
  gn: {
    'Skyberga engine': 'Skyberga motor',
    'I could not check the engine on this computer.': 'Ndaikatúi ahechajey motor ko komputadórpe.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, oĩva Mexerica ndive, oĩma ko komputadórpe.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} oĩ ápe, hákatu macOS nomoneĩri gueteri {grants}. Emyendy Sistema Ñemohenda › Ñemi ha Tekorosãme.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Ko kópiape oĩ Cua Driver {version}; Skyberga oikotevẽ {required} térã ipyahuvéva. Embohekopyahu Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Motor ndaipóri ñemohenda rendápe. Embosako’i jey.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Motor ndaipóri ko Mexerica kópiape. Embohekopyahu térã emohenda jey Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Motor oĩ ápe hákatu noñepyrũi. Emoñepyrũ jey Mexerica; noĩporãi ramo gueteri, emohenda jey.',
    'The engine runs on macOS and Windows only.': 'Motor omba’apo macOS ha Windows-pe añoite.',
    'Checking the engine…': 'Ojehechajeyhína motor…',
    Accessibility: 'Jeikeha',
    'Screen Recording': 'Pantálla ñongatu',
  },
  de: {
    'Skyberga engine': 'Skyberga-Engine',
    'I could not check the engine on this computer.':
      'Die Engine konnte auf diesem Computer nicht geprüft werden.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, integriert in Mexerica, ist auf diesem Computer bereit.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} ist vorhanden, aber macOS hat {grants} noch nicht erlaubt. Aktiviere es in Systemeinstellungen › Datenschutz & Sicherheit.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Diese Kopie hat Cua Driver {version}; Skyberga benötigt {required} oder neuer. Aktualisiere Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Die Engine fehlt im Entwicklerordner. Bereite ihn erneut vor.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Die Engine ist nicht in dieser Kopie von Mexerica enthalten. Aktualisiere oder installiere Mexerica neu.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Die Engine ist da, wurde aber nicht gestartet. Starte Mexerica neu; wenn es weiter fehlschlägt, installiere es neu.',
    'The engine runs on macOS and Windows only.': 'Die Engine läuft nur unter macOS und Windows.',
    'Checking the engine…': 'Engine wird geprüft…',
    Accessibility: 'Bedienungshilfen',
    'Screen Recording': 'Bildschirmaufnahme',
  },
  pl: {
    'Skyberga engine': 'Silnik Skyberga',
    'I could not check the engine on this computer.':
      'Nie udało się sprawdzić silnika na tym komputerze.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, wbudowany w Mexerica, jest gotowy na tym komputerze.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} jest obecny, ale macOS nie zezwolił jeszcze na {grants}. Włącz to w Ustawieniach systemowych › Prywatność i ochrona.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'Ta kopia ma Cua Driver {version}; Skyberga wymaga {required} lub nowszej wersji. Zaktualizuj Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Silnika nie ma w folderze deweloperskim. Przygotuj go ponownie.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Silnika nie ma w tej kopii Mexerica. Zaktualizuj lub zainstaluj ponownie Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Silnik jest obecny, ale nie uruchomił się. Uruchom ponownie Mexerica; jeśli problem nadal występuje, zainstaluj go ponownie.',
    'The engine runs on macOS and Windows only.': 'Silnik działa tylko na macOS i Windows.',
    'Checking the engine…': 'Sprawdzanie silnika…',
    Accessibility: 'Dostępność',
    'Screen Recording': 'Nagrywanie ekranu',
  },
  uk: {
    'Skyberga engine': 'Рушій Skyberga',
    'I could not check the engine on this computer.':
      'Не вдалося перевірити рушій на цьому комп’ютері.',
    'Cua Driver {version}, built into Mexerica, is ready on this computer.':
      'Cua Driver {version}, вбудований у Mexerica, готовий до роботи на цьому комп’ютері.',
    'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.':
      'Cua Driver {version} на місці, але macOS ще не дозволила {grants}. Увімкніть це в Системних параметрах › Приватність і безпека.',
    'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.':
      'У цій копії встановлено Cua Driver {version}; Skyberga потрібен {required} або новіший. Оновіть Mexerica.',
    'The engine is not in the developer runtime folder. Prepare the runtime again.':
      'Рушія немає в теці розробки. Підготуйте її ще раз.',
    'The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.':
      'Рушія немає в цій копії Mexerica. Оновіть або перевстановіть Mexerica.',
    'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.':
      'Рушій на місці, але не запустився. Перезапустіть Mexerica; якщо помилка повторюється, перевстановіть застосунок.',
    'The engine runs on macOS and Windows only.': 'Рушій працює лише на macOS і Windows.',
    'Checking the engine…': 'Перевірка рушія…',
    Accessibility: 'Доступність',
    'Screen Recording': 'Запис екрана',
  },
}
