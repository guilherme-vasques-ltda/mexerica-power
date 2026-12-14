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
    const val NO_WEBRTC =
        "(function(){['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel']" +
            ".forEach(function(k){try{delete window[k];Object.defineProperty(window,k,{value:undefined})}catch(e){}})})();"

    /**
     * Under `require-trusted-types-for 'script'`: the page's own script works as before, but a
     * `javascript:` URL, which would run in a new frame before anything else, is refused.
     */
    private const val TRUSTED_TYPES_DEFAULT =
        "try{trustedTypes.createPolicy('default',{createHTML:function(s){return s},createScriptURL:function(s){return s}," +
            "createScript:function(s,type,sink){return /^Location/.test(String(sink))?null:s}})}catch(e){}"
    private val CSP = Visualize.CSP + "; require-trusted-types-for 'script'"

    fun of(html: String): String {
        val viewport = if (VIEWPORT.containsMatchIn(html)) "" else "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        return "<!doctype html><html><head>" +
            "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"$CSP\">" +
            "<meta charset=\"utf-8\">$viewport<script>$TRUSTED_TYPES_DEFAULT$NO_WEBRTC</script></head>" +
            html
    }

    /** The link to hand the browser: a web or mail link, and only right after a real tap on the page. */
    fun linkToOpen(url: String?, tapped: Boolean): String? = if (tapped) Visualize.acceptLink(url) else null
}
