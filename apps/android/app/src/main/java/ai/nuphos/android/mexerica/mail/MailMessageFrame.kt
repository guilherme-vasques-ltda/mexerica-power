package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.mexerica.OriginHostGuard
import ai.nuphos.android.ui.components.Visualize
import android.annotation.SuppressLint
import android.view.View
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.viewinterop.AndroidView

/**
 * The document an email's HTML is shown as, with Desktop's rules (`message-frame.ts`). It comes from anyone, so
 * it never runs code, never shares the app's sign-in and reaches no address until the person asks for images.
 */
internal object MailFrame {
    fun csp(images: Boolean) = listOf(
        "default-src 'none'",
        if (images) "img-src data: https:" else "img-src data:",
        "style-src 'unsafe-inline'",
        "base-uri 'none'",
        "form-action 'none'",
    ).joinToString("; ")

    /** Email is written for a white page, so it keeps one in both themes. */
    private const val STYLE = "html{color-scheme:light;background:#fff}" +
        "body{margin:16px;font:16px/1.5 sans-serif;color:#242424;overflow-wrap:anywhere}" +
        "img,table{max-width:100%}img{height:auto}pre{white-space:pre-wrap}"

    fun document(html: String, images: Boolean): String = "<!doctype html><html><head>" +
        "<meta http-equiv=\"Content-Security-Policy\" content=\"${csp(images)}\">" +
        "<meta name=\"referrer\" content=\"no-referrer\">" +
        "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">" +
        "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
        "<style>$STYLE</style></head><body>" + Visualize.stripResourceHints(html) + "</body></html>"

    /** Past this many characters, mostly images inside the message, the page would not fit in the app's memory. */
    const val MAX_LENGTH = 8_000_000

    fun fits(html: String) = html.length <= MAX_LENGTH

    /** Whether the page may fetch [url]: what is inside the message always, an https image once asked for. */
    fun allows(scheme: String?, host: String?, images: Boolean): Boolean = when (scheme?.lowercase()) {
        "data", "about" -> true
        "https" -> images && !host.isNullOrEmpty() && !OriginHostGuard.blocks(host)
        else -> false
    }

    /** A link opens outside the app, and only from the person's own tap. */
    fun link(url: String, tapped: Boolean): String? = if (tapped) Visualize.acceptLink(url) else null
}

@SuppressLint("SetJavaScriptEnabled")
internal fun mailWebView(
    context: android.content.Context, html: String, images: Boolean, open: (String) -> Unit, gone: () -> Unit,
    fetchImage: (String) -> WebResourceResponse = MailImages.shared::fetch,
) =
    WebView(context).apply {
        settings.javaScriptEnabled = false
        settings.domStorageEnabled = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.setGeolocationEnabled(false)
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.cacheMode = WebSettings.LOAD_NO_CACHE
        settings.blockNetworkLoads = !images
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.builtInZoomControls = true
        settings.displayZoomControls = false
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
        isSaveEnabled = false
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (!MailFrame.allows(url.scheme, url.host, images)) return MailImages.unavailable()
                if (url.scheme.equals("https", ignoreCase = true)) {
                    if (request.method != "GET" || request.isForMainFrame) return MailImages.unavailable()
                    return fetchImage(url.toString())
                }
                return null
            }

            // Nothing replaces the message: a tapped link opens outside, anything else goes nowhere.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                MailFrame.link(request.url.toString(), request.hasGesture())?.let(open)
                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                gone()
                return true
            }
        }
        loadDataWithBaseURL(null, MailFrame.document(html, images), "text/html", "utf-8", null)
    }

/** An email's HTML, drawn and never run. [fallback] is shown when the page is too heavy or dies. */
@Composable
internal fun MailMessageFrame(html: String, images: Boolean, modifier: Modifier, fallback: @Composable () -> Unit) {
    val links by rememberUpdatedState(LocalUriHandler.current)
    var failed by remember(html, images) { mutableStateOf(!MailFrame.fits(html)) }
    if (failed) {
        fallback()
        return
    }
    // A new page for new content, so the policy that applies is always the one in it.
    key(html, images) {
        AndroidView(
            modifier = modifier.testTag("mail-frame"),
            factory = { context -> mailWebView(context, html, images, { runCatching { links.openUri(it) } }, { failed = true }) },
            onRelease = { view -> view.destroy() },
        )
    }
}
