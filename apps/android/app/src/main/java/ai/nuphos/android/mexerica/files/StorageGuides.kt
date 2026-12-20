package ai.nuphos.android.mexerica.files

import java.util.Locale

/**
 * What the connect page shows for each service besides its fields (MEP-1270): its mark in assets/storage-logos, the
 * guide on docs.mexerica.app that says how to get the keys, and the examples written inside the empty fields.
 */
object StorageGuides {
    /** The service's mark, as a path the image loader opens. */
    fun logo(service: StorageService): String = "file:///android_asset/storage-logos/" + when (service) {
        StorageService.MAMUTE -> "mamute.png"
        else -> "${service.id}.svg"
    }

    /** The guide in Portuguese when the app speaks Portuguese, in English for every other language. */
    fun url(service: StorageService, locale: Locale): String {
        val language = if (locale.language == "pt") "pt-br" else "en"
        return "https://docs.mexerica.app/$language/storage/${slug(service)}"
    }

    private fun slug(service: StorageService) = when (service) {
        StorageService.R2 -> "r2"
        StorageService.AWS -> "aws-s3"
        StorageService.B2 -> "backblaze-b2"
        StorageService.BUNNY -> "bunny"
        StorageService.MAMUTE -> "mamute"
    }

    const val BUCKET_EXAMPLE = "team-files"

    /** The example of the address, or of the region for Amazon S3. */
    fun placeExample(service: StorageService) = when (service) {
        StorageService.R2 -> "https://…r2.cloudflarestorage.com"
        StorageService.AWS -> "sa-east-1"
        StorageService.B2 -> "https://s3.us-west-004.backblazeb2.com"
        StorageService.BUNNY -> "https://de-s3.storage.bunnycdn.com"
        StorageService.MAMUTE -> "https://s3-us-east-1.mamutecloud.com"
    }

    /** The example of the access key; Bunny's is the zone's name. */
    fun keyExample(service: StorageService) = when (service) {
        StorageService.R2 -> "a1b2c3..."
        StorageService.AWS -> "AKIA..."
        StorageService.B2 -> "004a1b2c..."
        StorageService.BUNNY -> BUCKET_EXAMPLE
        StorageService.MAMUTE -> "MAMU..."
    }
}
