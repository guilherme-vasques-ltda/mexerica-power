// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import ai.nuphos.android.mexerica.MexeriquinhaCatalog

/**
 * A Bot's face is a Mexeriquinha: the role it picked, `base`, or the default role its id selects,
 * as Desktop's `mexeriquinhaArt` and the server's `derivedAvatar`. A face name from before the
 * Mexeriquinhas shows the derived one, as on Desktop.
 */
object BotAvatars {
    const val BASE = "base"

    /** The faces offered when picking one. */
    val choices: List<String> = MexeriquinhaCatalog.defaults

    /** How many defaults an id picks from: fixed, so appending a default changes nobody's face. */
    const val DERIVED_COUNT = 21

    /** The asset of a picked face, or null for a name that is not a Mexeriquinha. */
    fun named(avatar: String): String? =
        (if (avatar == BASE) BASE else MexeriquinhaCatalog.art[avatar])?.let(::asset)

    /** The default role an id selects: FNV-1a over the first UTF-16 unit of each code point. */
    fun derived(id: String): String {
        var hash = 2166136261u
        var i = 0
        while (i < id.length) {
            val unit = id[i]
            hash = (hash xor unit.code.toUInt()) * 16777619u
            i += if (unit.isHighSurrogate() && i + 1 < id.length && id[i + 1].isLowSurrogate()) 2 else 1
        }
        return MexeriquinhaCatalog.defaults[(hash % DERIVED_COUNT.toUInt()).toInt()]
    }

    /** The asset of the face an id selects. */
    fun file(id: String): String = asset(MexeriquinhaCatalog.art.getValue(derived(id)))

    /** A face's name as a person reads it. */
    fun label(avatar: String): String = MexeriquinhaCatalog.names[avatar] ?: avatar

    private fun asset(art: String) = "mexeriquinha-$art.webp"
}
