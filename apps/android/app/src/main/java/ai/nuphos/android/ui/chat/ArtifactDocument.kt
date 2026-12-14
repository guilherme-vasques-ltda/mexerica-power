package ai.nuphos.android.ui.chat

import ai.nuphos.android.ui.components.Visualize

/**
 * An artifact's page under the same rules as the inline visualization and Desktop's artifact frame:
 * scripts, styles and fonts from a few CDNs, nothing else from the network, and no WebRTC, which no
 * policy covers. Our head always comes first, so nothing the page writes can precede the policy.
 */
internal object ArtifactDocument {
    private val VIEWPORT = Regex("<meta[^>]*name\\s*=\\s*[\"']?viewport", RegexOption.IGNORE_CASE)
    private const val NO_WEBRTC =
        "(function(){['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel']" +
            ".forEach(function(k){try{delete window[k];window[k]=undefined}catch(e){}})})();"

    fun of(html: String): String {
        val viewport = if (VIEWPORT.containsMatchIn(html)) "" else "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        return "<!doctype html><html><head>" +
            "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"${Visualize.CSP}\">" +
            "<meta charset=\"utf-8\">$viewport<script>$NO_WEBRTC</script></head>" +
            html
    }

    /** The link to hand the browser: a web or mail link, and only right after a real tap on the page. */
    fun linkToOpen(url: String?, tapped: Boolean): String? = if (tapped) Visualize.acceptLink(url) else null
}
