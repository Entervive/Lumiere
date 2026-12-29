package pl.entervive.lumaire.core.network

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import pl.entervive.lumaire.core.model.LumaireUser

data class ActiveSession(
    val user: LumaireUser,
    val driveAccessToken: String,
    val firebaseIdToken: String,
    val mediaSessionId: String? = null,
    val mediaSessionExpiresAt: Long = 0L,
    val driveTokenExpiresAt: Long = 0L,
    val firebaseTokenExpiresAt: Long = 0L,
)

/**
 * Keeps Google OAuth Drive tokens and Firebase ID tokens strictly in memory.
 * Tokens are never persisted to SharedPreferences, DataStore, files, or logs.
 */
class SessionStore {
    private val _session = MutableStateFlow<ActiveSession?>(null)
    val session: StateFlow<ActiveSession?> = _session.asStateFlow()

    val current: ActiveSession?
        get() = _session.value

    fun setSession(active: ActiveSession) {
        _session.value = active
    }

    fun updateMediaSession(sessionId: String, expiresAt: Long) {
        val current = _session.value ?: return
        _session.value = current.copy(
            mediaSessionId = sessionId,
            mediaSessionExpiresAt = expiresAt,
        )
    }

    fun clearMediaSession() {
        val current = _session.value ?: return
        _session.value = current.copy(
            mediaSessionId = null,
            mediaSessionExpiresAt = 0L,
        )
    }

    fun updateDriveToken(token: String, expiresAt: Long) {
        val current = _session.value ?: return
        _session.value = current.copy(
            driveAccessToken = token,
            driveTokenExpiresAt = expiresAt,
        )
    }

    fun updateFirebaseToken(token: String, expiresAt: Long) {
        val current = _session.value ?: return
        _session.value = current.copy(
            firebaseIdToken = token,
            firebaseTokenExpiresAt = expiresAt,
        )
    }

    fun clear() {
        _session.value = null
    }
}
