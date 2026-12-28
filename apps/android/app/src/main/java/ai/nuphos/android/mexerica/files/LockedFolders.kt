package ai.nuphos.android.mexerica.files

/**
 * The folders the server creates in a Drive, in each of the 21 languages and in the order the Desktop
 * draws them: a copy of packages/personal-areas/src/drive-folders.json, held to it by a test.
 */
internal val INITIAL_FOLDERS = listOf(
    listOf("Documents", "Spreadsheets", "Images", "Audio and video", "Received", "Deliverables"),
    listOf("Documentos", "Planilhas", "Imagens", "Áudios e vídeos", "Recebidos", "Entregas"),
    listOf("Documentos", "Folhas de cálculo", "Imagens", "Áudio e vídeo", "Recebidos", "Entregas"),
    listOf("Documentos", "Hojas de cálculo", "Imágenes", "Audio y video", "Recibidos", "Entregas"),
    listOf("Documentos", "Planillas", "Imágenes", "Audios y videos", "Recibidos", "Entregas"),
    listOf("Documents", "Feuilles de calcul", "Images", "Audio et vidéo", "Reçus", "Livrables"),
    listOf("Documenti", "Fogli di calcolo", "Immagini", "Audio e video", "Ricevuti", "Consegne"),
    listOf("Dokumente", "Tabellen", "Bilder", "Audio und Video", "Empfangen", "Ergebnisse"),
    listOf("Dokumenty", "Arkusze", "Obrazy", "Audio i wideo", "Odebrane", "Gotowe materiały"),
    listOf("Документы", "Таблицы", "Изображения", "Аудио и видео", "Полученные", "Готовые материалы"),
    listOf("Документи", "Таблиці", "Зображення", "Аудіо та відео", "Отримані", "Готові матеріали"),
    listOf("दस्तावेज़", "स्प्रेडशीट", "चित्र", "ऑडियो और वीडियो", "प्राप्त", "तैयार काम"),
    listOf("নথি", "স্প্রেডশিট", "ছবি", "অডিও ও ভিডিও", "প্রাপ্ত", "সম্পন্ন কাজ"),
    listOf("دستاویزات", "اسپریڈشیٹس", "تصاویر", "آڈیو اور ویڈیو", "موصولہ", "تیار کام"),
    listOf("Kuatiakuéra", "Planillakuéra", "Ta'angakuéra", "Mba'epu ha ta'ãngamýi", "Oguahẽva", "Tembiapo oñeme'ẽva"),
    listOf("ドキュメント", "スプレッドシート", "画像", "音声と動画", "受信", "成果物"),
    listOf("문서", "스프레드시트", "이미지", "오디오 및 동영상", "받은 파일", "결과물"),
    listOf("เอกสาร", "สเปรดชีต", "รูปภาพ", "เสียงและวิดีโอ", "ที่ได้รับ", "งานส่งมอบ"),
    listOf("Dokumen", "Spreadsheet", "Gambar", "Audio dan video", "Diterima", "Hasil kerja"),
    listOf("文档", "表格", "图片", "音频和视频", "已接收", "交付成果"),
    listOf("文件", "試算表", "圖片", "音訊和影片", "已接收", "交付成果"),
)

private val initialNames = INITIAL_FOLDERS.flatten().toSet()

/**
 * A folder the server refuses to rename, move or delete: every folder of a Bot, and the first folders of a
 * Drive's top. [locked] is what the top's listing said; an older server says nothing and the names decide.
 */
fun isLockedFolder(botSpace: Boolean, folder: String, name: String, locked: List<String>?): Boolean =
    botSpace || (folder.isEmpty() && name in (locked ?: initialNames))
