import java.io.File

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.serialization)
}

// Read shared public Firebase/OAuth config directly from repo root firebase-applet-config.json
// so builds work cleanly without requiring a separate google-services.json file.
fun readJsonString(content: String, key: String): String {
    val regex = Regex(""""$key"\s*:\s*"([^"]*)"""")
    return regex.find(content)?.groupValues?.get(1) ?: ""
}

val firebaseConfigFile = File(rootProject.projectDir.parentFile, "firebase-applet-config.json")
val firebaseConfigText = if (firebaseConfigFile.exists()) firebaseConfigFile.readText() else ""
val fbProjectId = readJsonString(firebaseConfigText, "projectId")
val fbApiKey = readJsonString(firebaseConfigText, "apiKey")
val fbDatabaseId = readJsonString(firebaseConfigText, "firestoreDatabaseId")
val fbOAuthClientId = readJsonString(firebaseConfigText, "oAuthClientId")
val defaultServerUrl = (project.findProperty("LUMAIRE_SERVER_URL") as? String)
    ?: "https://lumaire.entervive.pl"

android {
    namespace = "pl.entervive.lumaire.core.network"
    compileSdk = 36

    defaultConfig {
        minSdk = 26
        buildConfigField("String", "DEFAULT_SERVER_URL", "\"$defaultServerUrl\"")
        buildConfigField("String", "FIREBASE_PROJECT_ID", "\"$fbProjectId\"")
        buildConfigField("String", "FIREBASE_API_KEY", "\"$fbApiKey\"")
        buildConfigField("String", "FIREBASE_DATABASE_ID", "\"$fbDatabaseId\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$fbOAuthClientId\"")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }
    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    api(project(":core:model"))
    api(libs.okhttp)
    api(libs.kotlinx.coroutines.core)
    api(libs.kotlinx.coroutines.android)
    api(libs.kotlinx.serialization.json)
    implementation(libs.androidx.core.ktx)
}
