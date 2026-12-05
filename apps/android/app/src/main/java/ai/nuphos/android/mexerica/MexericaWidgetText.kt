package ai.nuphos.android.mexerica

/**
 * The home screen Bot widgets show and read a Bot's state, never the text of its posts:
 * the home screen and TalkBack sit outside the app (MEP-165).
 */
internal object MexericaWidgetText {
    /** The bubble under a Bot's face: its state alone. */
    fun post(status: String): String = status

    /** What TalkBack reads: the Bot's name and its state. */
    fun label(name: String, status: String): String = listOf(name, status).filter { it.isNotBlank() }.joinToString(", ")
}
