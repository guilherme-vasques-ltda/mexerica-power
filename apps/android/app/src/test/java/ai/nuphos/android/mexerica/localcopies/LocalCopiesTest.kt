package ai.nuphos.android.mexerica.localcopies

import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LocalCopiesTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun signingOutDropsOnlyTheCopiesTheAppMade() {
        val files = folder.newFolder("files")
        val cache = folder.newFolder("cache")
        listOf(files.resolve("chat-attachments/a.upload"), files.resolve("settings/keep"),
            cache.resolve("image-exports/a.png"), cache.resolve("camera-shots/a.jpg"), cache.resolve("bot-file-1.part"), cache.resolve("fonts/keep"))
            .forEach { it.parentFile!!.mkdirs(); it.writeText("x") }

        LocalCopies.erase(files, cache)

        assertEquals(listOf("settings"), files.list()!!.toList())
        assertEquals(listOf("fonts"), cache.list()!!.toList())
    }
}
