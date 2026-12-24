pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        // Official Google mirror of Maven Central avoids HTTP 429 rate limits on CI runners
        maven("https://maven-central.storage-download.googleapis.com/maven2/")
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        // Official Google mirror of Maven Central avoids HTTP 429 rate limits on CI runners
        maven("https://maven-central.storage-download.googleapis.com/maven2/")
        mavenCentral()
    }
}

rootProject.name = "Lumaire"

include(":core:model")
include(":core:design")
include(":core:network")
include(":core:player")
include(":app-mobile")
include(":app-tv")
