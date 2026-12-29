package pl.entervive.lumaire.core.network

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import pl.entervive.lumaire.core.model.LumaireUser
import java.security.InvalidKeyException
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Serializable
data class PersistedSessionHint(
    val user: LumaireUser,
    val firebaseRefreshToken: String,
    val tvDriveRefreshToken: String? = null,
)

/**
 * Stores only refresh tokens (Firebase + server-sealed TV Drive RT) + basic user profile
 * encrypted with Android Keystore AES/GCM so closing the app doesn't force a full re-login.
 * Short-lived Google OAuth Drive access tokens and Firebase ID tokens remain strictly in memory.
 */
class SecureSessionStore(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        gen.init(spec)
        return gen.generateKey()
    }

    fun save(
        user: LumaireUser,
        firebaseRefreshToken: String,
        tvDriveRefreshToken: String? = null,
    ) {
        if (firebaseRefreshToken.isBlank()) return
        try {
            val existingTvRt = if (tvDriveRefreshToken == null) load()?.tvDriveRefreshToken else tvDriveRefreshToken
            val plaintext = json.encodeToString(
                PersistedSessionHint(user, firebaseRefreshToken, existingTvRt)
            ).toByteArray(Charsets.UTF_8)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            val encrypted = cipher.doFinal(plaintext)
            prefs.edit()
                .putString(KEY_IV, Base64.encodeToString(iv, Base64.NO_WRAP))
                .putString(KEY_DATA, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .apply()
        } catch (_: KeyPermanentlyInvalidatedException) {
            clear()
        } catch (_: InvalidKeyException) {
            clear()
        } catch (_: AEADBadTagException) {
            clear()
        } catch (_: Exception) {
            // Preserve existing session blob on transient errors
        }
    }

    fun load(): PersistedSessionHint? {
        val ivB64 = prefs.getString(KEY_IV, null) ?: return null
        val dataB64 = prefs.getString(KEY_DATA, null) ?: return null
        return try {
            val iv = Base64.decode(ivB64, Base64.NO_WRAP)
            val encrypted = Base64.decode(dataB64, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            val plaintext = cipher.doFinal(encrypted).toString(Charsets.UTF_8)
            json.decodeFromString<PersistedSessionHint>(plaintext)
        } catch (_: AEADBadTagException) {
            clear()
            null
        } catch (_: InvalidKeyException) {
            clear()
            null
        } catch (_: KeyPermanentlyInvalidatedException) {
            clear()
            null
        } catch (_: SerializationException) {
            clear()
            null
        } catch (_: Exception) {
            null
        }
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "lumaire_session_key_v1"
        private const val PREFS_NAME = "lumaire_secure_session_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val KEY_IV = "iv"
        private const val KEY_DATA = "data"
    }
}
