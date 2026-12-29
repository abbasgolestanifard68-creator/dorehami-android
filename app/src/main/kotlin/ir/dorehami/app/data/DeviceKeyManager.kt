package ir.dorehami.app.data

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Signature

/**
 * Non-exportable P-256 device signing key, scoped to one account on this installation.
 * The private key never leaves Android Keystore and each signature requires strong biometrics.
 */
class DeviceKeyManager(accountKey: String = "") {
    companion object {
        private const val KEY_ALIAS_PREFIX = "dorehami_device_signing_key_v1_"
    }

    private val keyAlias: String = KEY_ALIAS_PREFIX + MessageDigest.getInstance("SHA-256")
        .digest(accountKey.trim().lowercase().toByteArray(Charsets.UTF_8))
        .take(16)
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }

    private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    /** Biometric/Keystore availability is optional; vendor Keystore failures must never crash app startup. */
    fun hasKey(): Boolean = runCatching {
        keyStore().containsAlias(keyAlias)
    }.getOrDefault(false)

    fun getOrCreateKeyPair(): KeyPair {
        val store = keyStore()
        val existing = store.getKey(keyAlias, null)
        if (existing != null) {
            val certificate = store.getCertificate(keyAlias)
                ?: throw IllegalStateException("Device key certificate is missing")
            return KeyPair(certificate.publicKey, store.getKey(keyAlias, null) as java.security.PrivateKey)
        }

        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
        val builder = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY,
        )
            .setAlgorithmParameterSpec(java.security.spec.ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true)

        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            builder.setUserAuthenticationParameters(
                0,
                KeyProperties.AUTH_BIOMETRIC_STRONG,
            )
        } else {
            @Suppress("DEPRECATION")
            builder.setUserAuthenticationValidityDurationSeconds(-1)
        }

        generator.initialize(builder.build())
        return generator.generateKeyPair()
    }

    fun publicKeyBase64(): String {
        val publicKey = getOrCreateKeyPair().public
        return Base64.encodeToString(publicKey.encoded, Base64.NO_WRAP)
    }

    fun prepareSignature(): Signature {
        val signature = Signature.getInstance("SHA256withECDSA")
        try {
            signature.initSign(getOrCreateKeyPair().private)
        } catch (error: KeyPermanentlyInvalidatedException) {
            deleteKey()
            throw error
        }
        return signature
    }

    fun signAuthenticatedChallenge(signature: Signature, challenge: ByteArray): String {
        require(challenge.isNotEmpty()) { "Server challenge must not be empty" }
        signature.update(challenge)
        return Base64.encodeToString(signature.sign(), Base64.NO_WRAP)
    }

    fun deleteKey() {
        keyStore().deleteEntry(keyAlias)
    }
}
