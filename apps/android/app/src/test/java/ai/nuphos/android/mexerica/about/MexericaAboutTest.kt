package ai.nuphos.android.mexerica.about

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MexericaAboutTest {
    @Test fun `only installed version is copied and a refused clipboard is reported`() {
        val copied = mutableListOf<String>()
        assertEquals(AboutCopyResult.done, MexericaAbout.copyVersion("1.49.0") { copied.add(it) })
        for (invalid in listOf(null, "", "1.49.0\n", "1.49.0+build", "1.49.0 user", "1.2.3.4.5")) {
            assertNull(MexericaAbout.version(invalid))
            assertEquals(AboutCopyResult.unavailable, MexericaAbout.copyVersion(invalid) { copied.add(it) })
        }
        assertEquals(listOf("1.49.0"), copied)
        assertEquals(AboutCopyResult.failed, MexericaAbout.copyVersion("1.49.0") { throw SecurityException() })
        assertEquals("1.49.0-rc.1", MexericaAbout.version("1.49.0-rc.1"))
        assertNull(MexericaAbout.version("1-" + "a".repeat(63)))
    }

    @Test fun `links are independent of authentication and leave out unpublished stores`() {
        val french = AboutLinks.forLocale("fr-CA").associateBy { it.id }
        val portuguese = AboutLinks.forLocale("pt_PT").associateBy { it.id }
        val german = AboutLinks.forLocale("de").associateBy { it.id }
        val unknown = AboutLinks.forLocale("id").associateBy { it.id }
        assertEquals("https://docs.mexerica.app/fr/introduction", french[AboutLinkId.documentation]?.href)
        assertEquals("https://docs.mexerica.app/pt-pt/introduction", portuguese[AboutLinkId.documentation]?.href)
        assertEquals("https://docs.mexerica.app/de/introduction", german[AboutLinkId.documentation]?.href)
        assertEquals("https://docs.mexerica.app/en/introduction", unknown[AboutLinkId.documentation]?.href)
        assertEquals("https://mexerica.app/privacidade/", portuguese[AboutLinkId.privacy]?.href)
        assertEquals(
            setOf(AboutLinkId.desktopDownload, AboutLinkId.iosBeta, AboutLinkId.chromeStore),
            portuguese.values.filter { it.group == AboutLinkGroup.downloads }.map { it.id }.toSet(),
        )
    }
}
