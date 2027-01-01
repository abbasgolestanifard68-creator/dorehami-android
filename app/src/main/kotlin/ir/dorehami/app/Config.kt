package ir.dorehami.app

/**
 * Runtime configuration is generated per Android build variant.
 * The staging variant receives its HTTPS API origin from CI and never inherits
 * the development chat samples or live feature flags.
 */
object Config {
    val API_BASE: String
        get() = BuildConfig.DOREHAMI_API_BASE

    val USE_FAKE_CHAT: Boolean
        get() = BuildConfig.DOREHAMI_USE_FAKE_CHAT

    val USE_CHAT_API: Boolean
        get() = BuildConfig.DOREHAMI_USE_CHAT_API

    val USE_STORIES_API: Boolean
        get() = BuildConfig.DOREHAMI_USE_STORIES_API

    val USE_FRIENDS_API: Boolean
        get() = BuildConfig.DOREHAMI_USE_FRIENDS_API
}
