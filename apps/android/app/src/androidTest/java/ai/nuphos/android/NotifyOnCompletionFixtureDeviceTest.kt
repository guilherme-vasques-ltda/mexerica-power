// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import android.content.res.Configuration
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.core.view.WindowCompat
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.notifications.MexericaPushPreferences
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.ProfileSheet
import ai.nuphos.android.ui.theme.CanvasDark
import ai.nuphos.android.ui.theme.CanvasLight
import ai.nuphos.android.ui.theme.NuphosTheme
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

/**
 * MEP-1350: the account sheet's "Avisar quando uma resposta ficar pronta" switch, in pt-BR, light
 * (`style=claro`) or dark (`style=escuro`), with intercepted network only. `-e shots=true` saves
 * `avisos-ligado-<style>.png` and `avisos-desligado-<style>.png` under the app's external files dir
 * `mepo532/`; without it the same assertions run and nothing is written.
 */
@RunWith(AndroidJUnit4::class)
class NotifyOnCompletionFixtureDeviceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private val inst = InstrumentationRegistry.getInstrumentation()
    private lateinit var app: NuphosApplication
    private lateinit var auth: AuthSession
    private lateinit var tokens: TokenStore
    private lateinit var prefs: SharedPreferences
    private var savedAccess: Any? = null
    private var savedSupports: Boolean? = null
    private var savedNotify: Boolean? = null
    private var savedOrigin = ""
    private val originals = mutableMapOf<String, OkHttpClient>()
    private val requests = CopyOnWriteArrayList<String>()

    private val label = "Avisar quando uma resposta ficar pronta"
    private val help = "Desative para receber avisos só quando uma conversa precisar de você: aprovações, perguntas, planos e erros."
    private val team = "64b5f1c2e4b0a1d2c3e4f5a6"

    @Suppress("UNCHECKED_CAST")
    private fun access() = AiAccess::class.java.getDeclaredField("state")
        .also { it.isAccessible = true }.get(AiAccess) as MutableState<Any?>

    @Before fun before() {
        val target = inst.targetContext
        app = target.applicationContext as NuphosApplication
        prefs = app.getSharedPreferences(MexericaPushPreferences.FILE, Context.MODE_PRIVATE)
        savedSupports = if (prefs.contains(MexericaPushPreferences.SUPPORTS_NOTIFY_ON_COMPLETION))
            prefs.getBoolean(MexericaPushPreferences.SUPPORTS_NOTIFY_ON_COMPLETION, false) else null
        savedNotify = if (prefs.contains(MexericaPushPreferences.NOTIFY_ON_COMPLETION))
            prefs.getBoolean(MexericaPushPreferences.NOTIFY_ON_COMPLETION, true) else null
        savedOrigin = BackendOrigin.current
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            requests += "${request.method} ${request.url.encodedPath}"
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("local fixture")
                .body("{}".toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
        val authContext = object : ContextWrapper(app) {
            override fun getApplicationContext(): Context = this
            override fun getSharedPreferences(name: String, mode: Int): SharedPreferences =
                super.getSharedPreferences("notify_completion_fixture_$name", mode)
        }
        tokens = TokenStore(authContext)
        inst.runOnMainSync {
            savedAccess = access().value
            BackendOrigin.select(BackendOrigin.DEFAULT)
            auth = AuthSession(app, tokens); auth.signOut()
            auth.adoptSynthetic("notify-completion-fixture", NuphosUser.preview)
            AiAccess.activate("notify-completion-fixture"); AiAccess.grant("notify-completion-fixture")
        }
    }

    @After fun after() {
        inst.runOnMainSync {
            if (::auth.isInitialized) auth.signOut()
            access().value = savedAccess
            check(runCatching { BackendOrigin.select(savedOrigin) }.isSuccess)
        }
        if (::tokens.isInitialized) tokens.clear()
        originals.forEach { (name, client) ->
            Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client)
        }
        prefs.edit().apply {
            if (savedSupports == null) remove(MexericaPushPreferences.SUPPORTS_NOTIFY_ON_COMPLETION)
            else putBoolean(MexericaPushPreferences.SUPPORTS_NOTIFY_ON_COMPLETION, savedSupports!!)
            if (savedNotify == null) remove(MexericaPushPreferences.NOTIFY_ON_COMPLETION)
            else putBoolean(MexericaPushPreferences.NOTIFY_ON_COMPLETION, savedNotify!!)
        }.commit()
    }

    private fun style() = (InstrumentationRegistry.getArguments().getString("style") ?: "claro").lowercase()
        .let { if (it == "escuro") it else "claro" }

    private fun render(supported: Boolean) {
        val dark = style() == "escuro"
        prefs.edit()
            .putBoolean(MexericaPushPreferences.SUPPORTS_NOTIFY_ON_COMPLETION, supported)
            .putBoolean(MexericaPushPreferences.NOTIFY_ON_COMPLETION, true)
            .commit()
        inst.runOnMainSync {
            compose.activity.enableEdgeToEdge()
            compose.activity.window.decorView.setBackgroundColor((if (dark) CanvasDark else CanvasLight).toArgb())
            WindowCompat.getInsetsController(compose.activity.window, compose.activity.window.decorView).apply {
                isAppearanceLightStatusBars = !dark
                isAppearanceLightNavigationBars = !dark
            }
        }
        compose.setContent {
            val base = LocalContext.current
            val configuration = LocalConfiguration.current
            val context = remember {
                base.createConfigurationContext(Configuration(configuration).apply {
                    setLocale(Locale.forLanguageTag("pt-BR"))
                })
            }
            CompositionLocalProvider(
                LocalContext provides context,
                LocalResources provides context.resources,
                LocalConfiguration provides context.resources.configuration,
            ) {
                NuphosTheme(darkTheme = dark) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        CompositionLocalProvider(LocalAuthSession provides auth) {
                            ProfileSheet(
                                user = NuphosUser.preview,
                                teamId = team,
                                onDismiss = {},
                            )
                        }
                    }
                }
            }
        }
        compose.waitUntil(10_000) {
            compose.onAllNodesWithTag("settings-notifications").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
        }
        compose.onNodeWithTag("settings-notifications").performScrollTo().performClick()
    }

    @Test fun switchOnThenOffIsSavedForThisPhone() {
        render(supported = true)
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText(label).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
        }
        compose.onNodeWithText(help).performScrollTo().assertIsDisplayed()
        val switch = compose.onNodeWithTag("account-notify-on-completion")
        switch.assertIsDisplayed().assertIsOn()
        capture("avisos-ligado")
        switch.performClick()
        compose.waitForIdle()
        switch.assertIsOff()
        assertFalse(prefs.getBoolean(MexericaPushPreferences.NOTIFY_ON_COMPLETION, true))
        compose.onNodeWithText(help).performScrollTo().assertIsDisplayed()
        capture("avisos-desligado")
    }

    @Test fun switchIsHiddenWithoutServerSupport() {
        render(supported = false)
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Notificações dos computadores").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
        }
        compose.onNodeWithText("Notificações dos computadores").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("account-notify-on-completion").assertDoesNotExist()
    }

    /** Saves under the app's external files dir `mepo532/` only with `-e shots=true`. */
    private fun capture(name: String) {
        if (InstrumentationRegistry.getArguments().getString("shots") != "true") return
        compose.waitForIdle()
        inst.waitForIdleSync()
        Thread.sleep(350)
        val bitmap = inst.uiAutomation.takeScreenshot() ?: error("Screenshot unavailable")
        val directory = File(app.getExternalFilesDir(null), "mepo532").apply { mkdirs() }
        File(directory, "$name-${style()}.png").outputStream().use {
            check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
        bitmap.recycle()
    }
}
