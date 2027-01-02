import type { SupportedLanguage } from '@/mexerica/error-copy'

export const SHARED_TERMINAL_COPY: Record<SupportedLanguage, string> = {
  en: 'Not run: more than one person uses this computer, so only the Agents of whoever manages it can run commands here. Your Agent can still read and write files.',
  'pt-BR':
    'Não foi executado: mais de uma pessoa usa este computador, então só os Agentes de quem o gerencia podem executar comandos aqui. Seu Agente continua lendo e escrevendo arquivos.',
  'pt-PT':
    'Não foi executado: mais de uma pessoa usa este computador, por isso só os Agentes de quem o gere podem executar comandos aqui. O seu Agente continua a ler e a escrever ficheiros.',
  es: 'No se ejecutó: más de una persona usa este ordenador, así que solo los Agentes de quien lo administra pueden ejecutar comandos aquí. Tu Agente puede seguir leyendo y escribiendo archivos.',
  'es-AR':
    'No se ejecutó: más de una persona usa esta computadora, así que solo los Agentes de quien la administra pueden ejecutar comandos acá. Tu Agente puede seguir leyendo y escribiendo archivos.',
  fr: 'Non exécuté : plusieurs personnes utilisent cet ordinateur, donc seuls les Agents de la personne qui le gère peuvent y exécuter des commandes. Votre Agent peut toujours lire et écrire des fichiers.',
  it: 'Non eseguito: più persone usano questo computer, quindi solo gli Agenti di chi lo gestisce possono eseguire comandi qui. Il tuo Agente può comunque leggere e scrivere file.',
  de: 'Nicht ausgeführt: Mehrere Personen nutzen diesen Computer, daher können hier nur die Agenten der Person, die ihn verwaltet, Befehle ausführen. Dein Agent kann weiterhin Dateien lesen und schreiben.',
  pl: 'Nie wykonano: z tego komputera korzysta więcej niż jedna osoba, więc polecenia mogą tu uruchamiać tylko Agenci osoby, która nim zarządza. Twój Agent nadal może odczytywać i zapisywać pliki.',
  ru: 'Не выполнено: этим компьютером пользуются несколько человек, поэтому команды здесь могут выполнять только Агенты того, кто им управляет. Ваш Агент по-прежнему может читать и записывать файлы.',
  uk: 'Не виконано: цим комп’ютером користується кілька людей, тому команди тут можуть виконувати лише Агенти того, хто ним керує. Ваш Агент і далі може читати й записувати файли.',
  hi: 'चलाया नहीं गया: इस कंप्यूटर का इस्तेमाल एक से ज़्यादा लोग करते हैं, इसलिए यहाँ सिर्फ़ इसे मैनेज करने वाले व्यक्ति के एजेंट कमांड चला सकते हैं। आपका एजेंट अब भी फ़ाइलें पढ़ और लिख सकता है।',
  bn: 'চালানো হয়নি: একাধিক ব্যক্তি এই কম্পিউটার ব্যবহার করেন, তাই এখানে শুধু যিনি এটি পরিচালনা করেন তাঁর এজেন্টরাই কমান্ড চালাতে পারে। আপনার এজেন্ট এখনও ফাইল পড়তে ও লিখতে পারে।',
  ur: 'چلایا نہیں گیا: اس کمپیوٹر کو ایک سے زیادہ لوگ استعمال کرتے ہیں، اس لیے یہاں صرف اسے منظم کرنے والے کے ایجنٹ کمانڈ چلا سکتے ہیں۔ آپ کا ایجنٹ اب بھی فائلیں پڑھ اور لکھ سکتا ہے۔',
  gn: 'Noñemboguatái: hetave tapicha oipuru ko mohendaha, upévare umi Agente ijára oñangarekóva hese añoite ikatu omboguata comando ko’ápe. Ne Agente ikatu gueteri omoñe’ẽ ha ohai marandurenda.',
  id: 'Tidak dijalankan: lebih dari satu orang memakai komputer ini, jadi hanya Agen milik pengelolanya yang dapat menjalankan perintah di sini. Agen Anda tetap dapat membaca dan menulis berkas.',
  ja: '実行していません。このコンピューターは複数の人が使っているため、ここでコマンドを実行できるのは管理者のエージェントだけです。あなたのエージェントは引き続きファイルを読み書きできます。',
  ko: '실행하지 않았습니다. 이 컴퓨터는 여러 사람이 사용하므로 관리하는 사람의 에이전트만 여기에서 명령을 실행할 수 있습니다. 내 에이전트는 계속 파일을 읽고 쓸 수 있습니다.',
  th: 'ยังไม่ได้ดำเนินการ: มีผู้ใช้คอมพิวเตอร์เครื่องนี้มากกว่าหนึ่งคน จึงมีเพียงเอเจนต์ของผู้ที่จัดการเครื่องเท่านั้นที่เรียกใช้คำสั่งที่นี่ได้ เอเจนต์ของคุณยังอ่านและเขียนไฟล์ได้',
  'zh-Hans':
    '未执行：这台电脑有多人使用，因此只有管理者的智能体才能在此运行命令。你的智能体仍可读写文件。',
  'zh-Hant':
    '未執行：這台電腦有多人使用，因此只有管理者的智慧體才能在此執行命令。你的智慧體仍可讀寫檔案。',
}
