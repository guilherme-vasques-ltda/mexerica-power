package ai.nuphos.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

class VaultStringsTest {
    private val values = File(System.getProperty("nuphos.strings")!!)

    private val expected = mapOf(
        "values" to "Shared with %1\$s",
        "values-b+gn" to "Oñemboja\\'o %1\$s ndive.",
        "values-bn" to "%1\$s এর সাথে শেয়ার করা হয়েছে",
        "values-de" to "Geteilt mit %1\$s",
        "values-es" to "Compartido con %1\$s",
        "values-es-rAR" to "Compartido con %1\$s",
        "values-fr" to "Partagé avec %1\$s",
        "values-hi" to "%1\$s के साथ साझा किया गया",
        "values-in" to "Dibagikan ke %1\$s",
        "values-it" to "Condiviso con %1\$s",
        "values-ja" to "共有先: %1\$s",
        "values-ko" to "공유 대상: %1\$s",
        "values-pl" to "Udostępnione %1\$s",
        "values-pt" to "Compartilhado com %1\$s",
        "values-pt-rBR" to "Compartilhado com %1\$s",
        "values-pt-rPT" to "Partilhado com %1\$s",
        "values-ru" to "Совместно с %1\$s",
        "values-th" to "แชร์กับ %1\$s",
        "values-uk" to "Спільно з %1\$s",
        "values-ur" to "%1\$s کے ساتھ اشتراک کیا گیا",
        "values-zh-rCN" to "共享给 %1\$s",
        "values-zh-rTW" to "共享給 %1\$s",
    )

    private fun string(dir: File, key: String) =
        Regex("<string name=\"$key\">([^<]*)</string>").find(File(dir, "strings_vault.xml").readText())?.groupValues?.get(1)

    @Test fun sharedWithListsDeviceNamesInEveryLocale() {
        val locales = values.parentFile!!.listFiles { dir -> dir.name == "values" || dir.name.startsWith("values-") }!!
            .filter { File(it, "strings_vault.xml").exists() }
        assertEquals(expected.keys, locales.map { it.name }.toSet())
        for (dir in locales) {
            assertEquals("vault_shared_with in ${dir.name}", expected[dir.name], string(dir, "vault_shared_with"))
        }
    }
}
