package pl.entervive.lumaire.tv

import android.app.Application
import pl.entervive.lumaire.core.network.LibraryRepository

class LumaireTvApp : Application() {
    lateinit var repository: LibraryRepository
        private set

    override fun onCreate() {
        super.onCreate()
        repository = LibraryRepository(this)
    }
}
