import type { SupportedLanguage } from '@/mexerica/error-copy'

export const SHARED_TERMINAL_COPY: Record<SupportedLanguage, string> = {
  en: 'Not run: more than one person uses this computer, so only the Agents of whoever manages it can run commands here. Your Agent reads and writes files only in its own folder.',
  'pt-BR':
    'Não foi executado: mais de uma pessoa usa este computador, então só os Agentes de quem o gerencia podem executar comandos aqui. Seu Agente lê e escreve arquivos só na própria pasta.',
  'pt-PT':
    'Não foi executado: mais de uma pessoa usa este computador, por isso só os Agentes de quem o gere podem executar comandos aqui. O seu Agente lê e escreve ficheiros só na própria pasta.',
  es: 'No se ejecutó: más de una persona usa este ordenador, así que solo los Agentes de quien lo administra pueden ejecutar comandos aquí. Tu Agente lee y escribe archivos solo en su propia carpeta.',
  'es-AR':
    'No se ejecutó: más de una persona usa esta computadora, así que solo los Agentes de quien la administra pueden ejecutar comandos acá. Tu Agente lee y escribe archivos solo en su propia carpeta.',
  fr: 'Non exécuté : plusieurs personnes utilisent cet ordinateur, donc seuls les Agents de la personne qui le gère peuvent y exécuter des commandes. Votre Agent lit et écrit des fichiers uniquement dans son propre dossier.',
  it: 'Non eseguito: più persone usano questo computer, quindi solo gli Agenti di chi lo gestisce possono eseguire comandi qui. Il tuo Agente legge e scrive file solo nella propria cartella.',
  de: 'Nicht ausgeführt: Mehrere Personen nutzen diesen Computer, daher können hier nur die Agenten der Person, die ihn verwaltet, Befehle ausführen. Dein Agent liest und schreibt Dateien nur in seinem eigenen Ordner.',
  pl: 'Nie wykonano: z tego komputera korzysta więcej niż jedna osoba, więc polecenia mogą tu uruchamiać tylko Agenci osoby, która nim zarządza. Twój Agent odczytuje i zapisuje pliki tylko we własnym folderze.',
  ru: 'Не выполнено: этим компьютером пользуются несколько человек, поэтому команды здесь могут выполнять только Агенты того, кто им управляет. Ваш Агент читает и записывает файлы только в своей папке.',
  uk: 'Не виконано: цим комп’ютером користується кілька людей, тому команди тут можуть виконувати лише Агенти того, хто ним керує. Ваш Агент читає й записує файли лише у своїй папці.',
  hi: 'चलाया नहीं गया: इस कंप्यूटर का इस्तेमाल एक से ज़्यादा लोग करते हैं, इसलिए यहाँ सिर्फ़ इसे मैनेज करने वाले व्यक्ति के एजेंट कमांड चला सकते हैं। आपका एजेंट सिर्फ़ अपने फ़ोल्डर में फ़ाइलें पढ़ता और लिखता है।',
  bn: 'চালানো হয়নি: একাধিক ব্যক্তি এই কম্পিউটার ব্যবহার করেন, তাই এখানে শুধু যিনি এটি পরিচালনা করেন তাঁর এজেন্টরাই কমান্ড চালাতে পারে। আপনার এজেন্ট শুধু নিজের ফোল্ডারে ফাইল পড়ে ও লেখে।',
  ur: 'چلایا نہیں گیا: اس کمپیوٹر کو ایک سے زیادہ لوگ استعمال کرتے ہیں، اس لیے یہاں صرف اسے منظم کرنے والے کے ایجنٹ کمانڈ چلا سکتے ہیں۔ آپ کا ایجنٹ صرف اپنے فولڈر میں فائلیں پڑھتا اور لکھتا ہے۔',
  gn: 'Noñemboguatái: hetave tapicha oipuru ko mohendaha, upévare umi Agente ijára oñangarekóva hese añoite ikatu omboguata comando ko’ápe. Ne Agente omoñe’ẽ ha ohai marandurenda ikarpeta teépe añoite.',
  id: 'Tidak dijalankan: lebih dari satu orang memakai komputer ini, jadi hanya Agen milik pengelolanya yang dapat menjalankan perintah di sini. Agen Anda membaca dan menulis berkas hanya di foldernya sendiri.',
  ja: '実行していません。このコンピューターは複数の人が使っているため、ここでコマンドを実行できるのは管理者のエージェントだけです。あなたのエージェントがファイルを読み書きできるのは、自分のフォルダー内だけです。',
  ko: '실행하지 않았습니다. 이 컴퓨터는 여러 사람이 사용하므로 관리하는 사람의 에이전트만 여기에서 명령을 실행할 수 있습니다. 내 에이전트는 자기 폴더에서만 파일을 읽고 씁니다.',
  th: 'ยังไม่ได้ดำเนินการ: มีผู้ใช้คอมพิวเตอร์เครื่องนี้มากกว่าหนึ่งคน จึงมีเพียงเอเจนต์ของผู้ที่จัดการเครื่องเท่านั้นที่เรียกใช้คำสั่งที่นี่ได้ เอเจนต์ของคุณอ่านและเขียนไฟล์ได้เฉพาะในโฟลเดอร์ของตัวเอง',
  'zh-Hans':
    '未执行：这台电脑有多人使用，因此只有管理者的智能体才能在此运行命令。你的智能体只能在自己的文件夹中读写文件。',
  'zh-Hant':
    '未執行：這台電腦有多人使用，因此只有管理者的智慧體才能在此執行命令。你的智慧體只能在自己的資料夾中讀寫檔案。',
}
