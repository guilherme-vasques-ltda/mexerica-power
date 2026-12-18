// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The engine card's text (MEP-1078) in all 10 app locales, like the Quick copy: English keys and
// one table per locale, kept out of the app's global catalog.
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
}
