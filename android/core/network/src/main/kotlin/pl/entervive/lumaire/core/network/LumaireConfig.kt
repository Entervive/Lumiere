package pl.entervive.lumaire.core.network

object LumaireConfig {
    const val DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly"
    const val DEFAULT_SERVER_URL: String = BuildConfig.DEFAULT_SERVER_URL
    const val FIREBASE_PROJECT_ID: String = BuildConfig.FIREBASE_PROJECT_ID
    const val FIREBASE_API_KEY: String = BuildConfig.FIREBASE_API_KEY
    const val FIREBASE_DATABASE_ID: String = BuildConfig.FIREBASE_DATABASE_ID
    const val GOOGLE_WEB_CLIENT_ID: String = BuildConfig.GOOGLE_WEB_CLIENT_ID

    fun normalizeServerUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return DEFAULT_SERVER_URL.trimEnd('/')
        return if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
            trimmed
        } else {
            "https://$trimmed"
        }
    }
}
