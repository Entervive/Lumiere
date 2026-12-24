package pl.entervive.lumaire

import android.app.Application
import pl.entervive.lumaire.core.network.LibraryRepository

class LumaireMobileApp : Application() {
    lateinit var repository: LibraryRepository
        private set

    override fun onCreate() {
        super.onCreate()
        repository = LibraryRepository(this)
    }
}
