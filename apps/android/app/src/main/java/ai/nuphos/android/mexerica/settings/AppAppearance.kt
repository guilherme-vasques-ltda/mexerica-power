package ai.nuphos.android.mexerica.settings

import ai.nuphos.android.R
import android.app.LocaleManager
import android.app.UiModeManager
import android.content.Context
import android.os.LocaleList

/** Light, dark or as the phone is. Android keeps the choice for this app and turns the open screen to it. */
enum class AppAppearance(val stored: String, val title: Int, private val mode: Int) {
    System("system", R.string.mexerica_look_automatic, UiModeManager.MODE_NIGHT_AUTO),
    Light("light", R.string.mexerica_look_light, UiModeManager.MODE_NIGHT_NO),
    Dark("dark", R.string.mexerica_look_dark, UiModeManager.MODE_NIGHT_YES);

    fun choose(context: Context) {
        prefs(context).edit().putString(KEY, stored).apply()
        context.getSystemService(UiModeManager::class.java).setApplicationNightMode(mode)
    }

    companion object {
        private const val KEY = "theme"
        private fun prefs(context: Context) = context.applicationContext.getSharedPreferences("nuphos.appearance", Context.MODE_PRIVATE)

        fun current(context: Context): AppAppearance = prefs(context).getString(KEY, null).let { saved -> entries.firstOrNull { it.stored == saved } ?: System }
    }
}

/** The app's own language; Android restarts the screen in it. */
object AppLanguage {
    /** The 21 languages the app ships, as iOS `OnboardingLanguage.options`: code, own name and the tag Android applies. */
    val options = listOf(
        Triple("en", "English (United States)", "en"),
        Triple("zh-Hant", "繁體中文 (台灣)", "zh-TW"),
        Triple("zh-Hans", "简体中文 (中国)", "zh-CN"),
        Triple("ja", "日本語 (日本)", "ja"),
        Triple("ko", "한국어 (대한민국)", "ko"),
        Triple("th", "ไทย (ประเทศไทย)", "th"),
        Triple("id", "Bahasa Indonesia (Indonesia)", "id"),
        Triple("es", "Español (España)", "es"),
        Triple("es-AR", "Español (Argentina)", "es-AR"),
        Triple("pt-BR", "Português (Brasil)", "pt-BR"),
        Triple("pt-PT", "Português (Portugal)", "pt-PT"),
        Triple("fr", "Français (France)", "fr"),
        Triple("hi", "हिन्दी (भारत)", "hi"),
        Triple("it", "Italiano (Italia)", "it"),
        Triple("bn", "বাংলা (বাংলাদেশ)", "bn"),
        Triple("ru", "Русский (Россия)", "ru"),
        Triple("ur", "اردو (پاکستان)", "ur"),
        Triple("gn", "Avañe'ẽ (Paraguái)", "gn"),
        Triple("de", "Deutsch (Deutschland)", "de"),
        Triple("pl", "Polski (Polska)", "pl"),
        Triple("uk", "Українська (Україна)", "uk"),
    )

    fun choose(context: Context, tag: String) {
        context.getSystemService(LocaleManager::class.java).applicationLocales = LocaleList.forLanguageTags(tag)
    }
}
