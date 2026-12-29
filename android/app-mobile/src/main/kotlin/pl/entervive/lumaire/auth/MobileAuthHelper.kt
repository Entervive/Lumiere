package pl.entervive.lumaire.auth

import android.accounts.Account
import android.app.Activity
import android.content.IntentSender
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.suspendCancellableCoroutine
import pl.entervive.lumaire.core.network.LumaireConfig
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

sealed interface DriveAuthOutcome {
    data class TokenReady(val accessToken: String) : DriveAuthOutcome
    data class NeedsConsent(val intentSender: IntentSender) : DriveAuthOutcome
}

/**
 * Modern Android Google authentication:
 * 1) Credential Manager for Google ID token -> Firebase Auth REST exchange
 * 2) Identity AuthorizationClient for strictly read-only Google Drive access (`drive.readonly`)
 */
class MobileAuthHelper {
    suspend fun requestGoogleIdToken(activity: Activity): String {
        val webClientId = LumaireConfig.GOOGLE_WEB_CLIENT_ID
        require(webClientId.isNotBlank()) {
            "Missing Google OAuth Web Client ID in firebase-applet-config.json."
        }
        val option = GetSignInWithGoogleOption.Builder(webClientId)
            .build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(option)
            .build()
        val credentialManager = CredentialManager.create(activity)
        val result = credentialManager.getCredential(activity, request)
        val cred = result.credential
        if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            return GoogleIdTokenCredential.createFrom(cred.data).idToken
        }
        throw IllegalStateException("Unexpected Google credential type.")
    }

    suspend fun requestDriveReadonlyAuthorization(
        activity: Activity,
        accountEmail: String? = null,
    ): DriveAuthOutcome =
        suspendCancellableCoroutine { cont ->
            val authClient = Identity.getAuthorizationClient(activity)
            val builder = AuthorizationRequest.builder()
                .setRequestedScopes(listOf(Scope(LumaireConfig.DRIVE_READONLY_SCOPE)))
            if (!accountEmail.isNullOrBlank()) {
                builder.setAccount(Account(accountEmail, "com.google"))
            }
            val request = builder.build()
            authClient.authorize(request)
                .addOnSuccessListener { result: AuthorizationResult ->
                    val token = result.accessToken
                    if (result.hasResolution() && result.pendingIntent != null) {
                        cont.resume(DriveAuthOutcome.NeedsConsent(result.pendingIntent!!.intentSender))
                    } else if (!token.isNullOrBlank()) {
                        cont.resume(DriveAuthOutcome.TokenReady(token))
                    } else {
                        cont.resumeWithException(IllegalStateException("Could not obtain read-only Google Drive token."))
                    }
                }
                .addOnFailureListener { e ->
                    cont.resumeWithException(e)
                }
        }

    suspend fun clearCredentialState(activity: Activity) {
        try {
            CredentialManager.create(activity).clearCredentialState(ClearCredentialStateRequest())
        } catch (_: Exception) {
        }
    }
}
