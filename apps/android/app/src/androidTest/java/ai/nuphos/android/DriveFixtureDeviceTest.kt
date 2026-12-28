package ai.nuphos.android

import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.DriveLink
import ai.nuphos.android.mexerica.files.DrivePage
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** A made-up Drive, answered inside the app: never the network. */
@RunWith(AndroidJUnit4::class)
class DriveFixtureDeviceTest {
    @get:Rule val compose = createComposeRule()
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val dark get() = InstrumentationRegistry.getArguments().getString("darkTheme") == "true"

    private fun file(id: String, name: String, size: Long, type: String) =
        """{"id":"$id","folder":"","name":"$name","size":$size,"contentType":"$type","state":"ready",
            "createdAt":"2026-12-01T10:00:00.000Z","updatedAt":"2026-12-02T10:00:00.000Z"}"""

    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val body = if (request.url.encodedPath.endsWith("/documents")) "[]"
        else """{"files":[${file("f1", "contrato.pdf", 48213, "application/pdf")},${file("f2", "vitrine.jpg", 812000, "image/jpeg")},
            ${file("f3", "vendas.xlsx", 31000, "application/vnd.ms-excel")}],"folders":["Documents","Images","Clients"],
            "canWrite":true,"fileLinks":true,"lockedFolders":["Documents","Images"]}"""
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(body.toResponseBody(null)).build()
    }.build()

    private fun save(name: String) {
        compose.waitForIdle()
        val folder = instrumentation.targetContext.getExternalFilesDir(null) ?: return
        val shot = instrumentation.uiAutomation.takeScreenshot() ?: return
        File(folder, "drive-$name-${if (dark) "escuro" else "claro"}.png").outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun gridDetailsAndSelectionOnADevice() {
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                DrivePage({ BotStorageApi("token", "t1", "", client, "https://fixture.invalid", client, it) }, "me",
                    StorageCapabilities(botStorage = true, shared = true, quota = false, folders = true, drive = true)) {}
            }
        }
        compose.waitUntil(10_000) { compose.onAllNodesWithText("contrato.pdf").fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodesWithContentDescription("Locked folder").assertCountEquals(2)
        save("grade")
        compose.onNodeWithText("contrato.pdf").performTouchInput { longClick() }
        compose.onNodeWithTag("mexerica-drive-selection").assertIsDisplayed()
        save("selecao")
    }

    @Test fun theSitesDriveLinkOpensInTheApp() {
        val context = instrumentation.targetContext
        val url = DriveLink("0123456789abcdef01234567", """browse:link:["team","","Clients/2027",null]""").url
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(context.packageName)
        assertNotNull(context.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY))
    }
}
