package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.files.StorageForm
import ai.nuphos.android.mexerica.files.StorageGuides
import ai.nuphos.android.mexerica.files.StorageService
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Locale

/** The cards, steps and guides of "Connect my storage" (MEP-1270, round 2). */
class StorageGuidesTest {
    private val res = File("src/main/res")

    @Test fun eachGuideOpensInPortugueseOnlyForPortuguese() {
        val slugs = mapOf(StorageService.R2 to "r2", StorageService.AWS to "aws-s3", StorageService.B2 to "backblaze-b2",
            StorageService.BUNNY to "bunny", StorageService.MAMUTE to "mamute")
        assertEquals(StorageService.entries.toSet(), slugs.keys)
        slugs.forEach { (service, slug) ->
            assertEquals("https://docs.mexerica.app/pt-br/storage/$slug", StorageGuides.url(service, Locale.forLanguageTag("pt-BR")))
            assertEquals("https://docs.mexerica.app/pt-br/storage/$slug", StorageGuides.url(service, Locale.forLanguageTag("pt-PT")))
            listOf("en", "es", "fr", "in", "ja", "ko", "th", "zh-CN", "zh-TW").forEach {
                assertEquals("https://docs.mexerica.app/en/storage/$slug", StorageGuides.url(service, Locale.forLanguageTag(it)))
            }
        }
    }

    @Test fun everyServiceHasItsLogoInTheAssetsWithoutCurrentColor() {
        StorageService.entries.forEach { service ->
            val file = File("src/main/assets/" + StorageGuides.logo(service).removePrefix("file:///android_asset/"))
            assertTrue(file.path, file.isFile && file.length() > 0)
            if (file.extension == "svg") assertFalse(file.path, file.readText().contains("currentColor"))
        }
        assertEquals("file:///android_asset/storage-logos/mamute.png", StorageGuides.logo(StorageService.MAMUTE))
    }

    @Test fun theExamplesFollowTheRulesTheFieldsCheck() {
        val bucketOk = StorageForm(StorageService.AWS, bucket = StorageGuides.BUCKET_EXAMPLE, region = StorageGuides.placeExample(StorageService.AWS),
            keyId = "AKIAEXAMPLE", secret = "segredo-ficticio-123")
        assertTrue(bucketOk.problems().isEmpty())
        listOf(StorageService.B2, StorageService.BUNNY, StorageService.MAMUTE).forEach {
            assertTrue(it.id, it.acceptsAddress(StorageGuides.placeExample(it)))
        }
        assertEquals(StorageGuides.BUCKET_EXAMPLE, StorageGuides.keyExample(StorageService.BUNNY))
        StorageService.entries.forEach { assertTrue(StorageGuides.keyExample(it).length <= 12) }
    }

    @Test fun everyLanguageHasEveryStringWithItsPlaceholderAndNoInternalWord() {
        val names = Regex("name=\"([a-z0-9_]+)\">(.*)</string>")
        fun strings(dir: File) = names.findAll(File(dir, "strings_mexerica_my_storage.xml").readText()).associate { it.groupValues[1] to it.groupValues[2] }
        val base = strings(File(res, "values"))
        val steps = StorageService.entries.flatMap { s -> (1..3).map { "mexerica_my_storage_step_${s.id}_$it" } }
        val pitches = StorageService.entries.map { "mexerica_my_storage_pitch_${it.id}" }
        assertTrue(base.keys.containsAll(steps + pitches + listOf("mexerica_my_storage_how_to_connect", "mexerica_my_storage_get_keys",
            "mexerica_my_storage_no_account", "mexerica_my_storage_example")))
        assertEquals("Access key", base["mexerica_my_storage_key_id"])
        assertEquals("Secret key", base["mexerica_my_storage_secret"])
        val dirs = res.listFiles()!!.filter { it.name.startsWith("values-") && File(it, "strings_mexerica_my_storage.xml").exists() }
        assertEquals(21, dirs.size)
        val internal = Regex("nuphos|engine|runtime|harness|composio|mcp__", RegexOption.IGNORE_CASE)
        (dirs + File(res, "values")).forEach { dir ->
            val translated = strings(dir)
            assertEquals(dir.name, base.keys, translated.keys)
            listOf("mexerica_my_storage_how_to_connect", "mexerica_my_storage_example").forEach { assertTrue(dir.name + it, translated[it]!!.contains("%1\$s")) }
            translated.forEach { (key, text) -> assertFalse("${dir.name} $key", internal.containsMatchIn(text)) }
        }
        assertEquals("Como conectar o %1\$s", strings(File(res, "values-pt-rBR"))["mexerica_my_storage_how_to_connect"])
    }
}
