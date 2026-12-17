// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chat

import ai.nuphos.android.ui.components.Visualize

/**
 * An artifact's page under the same rules as the inline visualization and Desktop's artifact frame:
 * scripts, styles and fonts from a few CDNs, nothing else from the network, and no WebRTC, which no
 * policy covers. Our head always comes first, so nothing the page writes can precede the policy.
 */
internal object ArtifactDocument {
    private val VIEWPORT = Regex("<meta[^>]*name\\s*=\\s*[\"']?viewport", RegexOption.IGNORE_CASE)
    /** Runs first in the page and, through the web view, in every frame the page creates. */
    const val NO_WEBRTC = Visualize.NO_WEBRTC

    private val CSP = Visualize.CSP
    const val SANDBOX = "allow-scripts allow-top-navigation-by-user-activation"

    /** The artifact's own document: our head first, then the page. It runs inside [of]'s sandboxed frame. */
    fun page(html: String): String {
        val viewport = if (VIEWPORT.containsMatchIn(html)) "" else "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        return "<!doctype html><html><head>" +
            "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"$CSP\">" +
            "<meta charset=\"utf-8\">$viewport<base target=\"_top\"><script>${Visualize.TRUSTED_TYPES_DEFAULT}$NO_WEBRTC${Visualize.SANDBOX_FRAME_GUARD}</script></head>" +
            Visualize.stripResourceHints(html)
    }

    /**
     * What the web view loads: a shell with no script whose only content is [page] in a sandboxed frame,
     * as on Desktop. The page gets an opaque origin, so a blank frame it creates is another origin it
     * cannot reach into before the document-start script runs there. A tapped link leaves through the
     * top window, which the web view hands to the browser.
     */
    fun of(html: String): String =
        "<!doctype html><html><head>" +
            "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"$CSP\">" +
            "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<style>html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100%}</style></head>" +
            "<body><iframe sandbox=\"$SANDBOX\" srcdoc=\"${page(html).replace("&", "&amp;").replace("\"", "&quot;")}\"></iframe></body></html>"

    /** The link to hand the browser: a web or mail link, and only right after a real tap on the page. */
    fun linkToOpen(url: String?, tapped: Boolean): String? = if (tapped) Visualize.acceptLink(url) else null
}
