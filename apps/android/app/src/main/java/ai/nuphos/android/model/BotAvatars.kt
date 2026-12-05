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

    /** The faces before the Mexeriquinhas, which a server without them still pushes. */
    val legacyFaces = listOf(
        "01-vermeer-girl", "02-leonardo", "03-mona-lisa", "04-venus", "05-rembrandt", "06-beethoven", "07-ada", "08-socrates", "09-frida", "10-van-gogh", "11-mozart", "12-newton", "13-shakespeare", "14-napoleon", "15-cleopatra", "16-athena", "17-the-scream", "18-american-gothic", "19-the-fifer", "20-son-of-man", "21-the-milkmaid", "22-lady-with-an-ermine", "23-girl-with-peaches", "24-the-blue-boy", "25-infanta", "26-the-swing", "27-the-astronomer", "28-the-sleeping-gypsy", "29-amelia-earhart",
    )

    /**
     * The Mexeriquinha a push carrying only a face from before them shows: one per old face,
     * so a Bot keeps one face across its pushes without its id.
     */
    fun legacyMexeriquinha(avatar: String): String? =
        legacyFaces.indexOf(avatar).takeIf { it >= 0 }?.let { MexeriquinhaCatalog.defaults[it % DERIVED_COUNT] }

    /** A face's name as a person reads it. */
    fun label(avatar: String): String = MexeriquinhaCatalog.names[avatar] ?: avatar

    private fun asset(art: String) = "mexeriquinha-$art.webp"
}
