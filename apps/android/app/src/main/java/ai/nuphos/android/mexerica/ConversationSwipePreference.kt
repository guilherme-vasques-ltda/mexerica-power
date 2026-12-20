package ai.nuphos.android.mexerica

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** What a swipe on a Bots row does. Values are stored by [stored] only. */
enum class ConversationSwipeChoice(val stored: String) {
    Pin("pin"),
    Archive("archive"),
    None("none");

    companion object {
        fun parse(raw: String?, fallback: ConversationSwipeChoice): ConversationSwipeChoice =
            entries.firstOrNull { it.stored == raw } ?: fallback
    }
}

enum class ConversationSwipeEdge { Leading, Trailing }

/** A physical swipe direction, as the person sees it. */
enum class ConversationSwipeSide { Right, Left }

/** Leading is the left edge in LTR and the right edge in RTL. */
fun conversationSwipeEdge(side: ConversationSwipeSide, rtl: Boolean): ConversationSwipeEdge = when (side) {
    ConversationSwipeSide.Right -> if (rtl) ConversationSwipeEdge.Trailing else ConversationSwipeEdge.Leading
    ConversationSwipeSide.Left -> if (rtl) ConversationSwipeEdge.Leading else ConversationSwipeEdge.Trailing
}

data class ConversationSwipeSettings(
    val leading: ConversationSwipeChoice = ConversationSwipeChoice.Pin,
    val trailing: ConversationSwipeChoice = ConversationSwipeChoice.Archive,
    val fullSwipe: Boolean = false,
) {
    fun choice(edge: ConversationSwipeEdge): ConversationSwipeChoice =
        if (edge == ConversationSwipeEdge.Leading) leading else trailing

    companion object {
        /** Missing or unknown saved values fall back to the defaults. */
        fun from(leading: String?, trailing: String?, fullSwipe: Boolean): ConversationSwipeSettings =
            ConversationSwipeSettings(
                leading = ConversationSwipeChoice.parse(leading, ConversationSwipeChoice.Pin),
                trailing = ConversationSwipeChoice.parse(trailing, ConversationSwipeChoice.Archive),
                fullSwipe = fullSwipe,
            )
    }
}

data class ConversationSwipeRow(val canPin: Boolean, val canArchive: Boolean, val isBot: Boolean)

/** A resolved swipe action; archiving a Bot always asks for confirmation first. */
sealed interface ConversationSwipeCommand {
    data object Pin : ConversationSwipeCommand
    data class Archive(val confirms: Boolean) : ConversationSwipeCommand
}

fun resolveConversationSwipe(choice: ConversationSwipeChoice, row: ConversationSwipeRow): ConversationSwipeCommand? =
    when (choice) {
        ConversationSwipeChoice.None -> null
        ConversationSwipeChoice.Pin -> if (row.canPin) ConversationSwipeCommand.Pin else null
        ConversationSwipeChoice.Archive ->
            if (row.canArchive) ConversationSwipeCommand.Archive(confirms = row.isBot) else null
    }

/** Local, per-device swipe preference for the Bots list. */
class ConversationSwipePreference private constructor(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    var settings by mutableStateOf(load())
        private set

    private fun load(): ConversationSwipeSettings = ConversationSwipeSettings.from(
        leading = prefs.getString(KEY_LEADING, null),
        trailing = prefs.getString(KEY_TRAILING, null),
        fullSwipe = prefs.getBoolean(KEY_FULL_SWIPE, false),
    )

    fun setChoice(edge: ConversationSwipeEdge, choice: ConversationSwipeChoice) {
        when (edge) {
            ConversationSwipeEdge.Leading -> {
                prefs.edit().putString(KEY_LEADING, choice.stored).apply()
                settings = settings.copy(leading = choice)
            }
            ConversationSwipeEdge.Trailing -> {
                prefs.edit().putString(KEY_TRAILING, choice.stored).apply()
                settings = settings.copy(trailing = choice)
            }
        }
    }

    fun setFullSwipe(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_FULL_SWIPE, enabled).apply()
        settings = settings.copy(fullSwipe = enabled)
    }

    companion object {
        private const val PREFS = "mexerica_swipe"
        private const val KEY_LEADING = "leading"
        private const val KEY_TRAILING = "trailing"
        private const val KEY_FULL_SWIPE = "fullSwipe"

        @Volatile
        private var instance: ConversationSwipePreference? = null

        fun shared(context: Context): ConversationSwipePreference =
            instance ?: synchronized(this) {
                instance ?: ConversationSwipePreference(context).also { instance = it }
            }
    }
}
