package ir.dorehami.app.friends

data class FriendItem(val id: String, val username: String, val detail: String? = null)
data class FriendRequestItem(val id: String, val userId: String, val username: String, val createdAt: String? = null)
data class BlockedUserItem(val id: String, val username: String, val blockedAt: String? = null)

enum class FriendRequestVisibility(val apiValue: String, val label: String, val description: String) {
    EVERYONE("everyone", "همه", "همه کاربران واجد شرایط می‌توانند درخواست دوستی بفرستند."),
    FRIENDS_OF_FRIENDS("friends_of_friends", "دوستانِ دوستان", "فقط کاربرانی که حداقل یک دوست مشترک دارند."),
    NOBODY("nobody", "هیچ‌کس", "هیچ درخواست دوستی جدیدی دریافت نمی‌کنید.");

    companion object {
        fun fromApi(value: String?): FriendRequestVisibility =
            values().firstOrNull { it.apiValue == value } ?: EVERYONE
    }
}
