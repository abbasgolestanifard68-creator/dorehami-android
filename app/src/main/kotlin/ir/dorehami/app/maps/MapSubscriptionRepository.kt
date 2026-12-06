package ir.dorehami.app.maps

import ir.dorehami.app.data.SessionStore
import ir.dorehami.app.net.Api
import ir.dorehami.app.net.ApiResult
import org.json.JSONObject

data class MapSubscriptionPlan(
    val durationMonths: Int,
    val version: Int,
    val amountRial: Long,
    val vatRial: Long,
    val currencyCode: String,
)

data class MapSubscriptionAccess(
    val hasAccess: Boolean,
    val planCode: String? = null,
    val durationMonths: Int? = null,
    val expiresAt: String? = null,
    val checkedAt: String? = null,
)

data class MapCheckout(
    val status: String,
    val orderNumber: String?,
    val checkoutUrl: String?,
    val sandbox: Boolean,
)

data class MapRepositoryError(
    val code: String,
    val message: String,
    val httpStatus: Int,
)

sealed class MapRepositoryResult<out T> {
    data class Success<T>(val value: T) : MapRepositoryResult<T>()
    data class Failure(val error: MapRepositoryError) : MapRepositoryResult<Nothing>()
}

class MapSubscriptionRepository(private val store: SessionStore) {
    suspend fun availablePlans(): MapRepositoryResult<List<MapSubscriptionPlan>> {
        return when (val result = Api.getAuthed("/map-subscriptions/plans", store)) {
            is ApiResult.Fail -> failure(result)
            is ApiResult.Ok -> try {
                val array = result.json.optJSONArray("plans")
                val plans = buildList {
                    if (array != null) {
                        for (index in 0 until array.length()) {
                            val item = array.getJSONObject(index)
                            val currency = item.optString("currencyCode", "IRR")
                            if (currency != "IRR") continue
                            val duration = item.optInt("durationMonths")
                            val amount = item.optString("amountMinor").toLongOrNull() ?: continue
                            val vat = item.optString("vatAmountMinor").toLongOrNull() ?: 0L
                            if (duration !in listOf(3, 6) || amount <= 0L || vat < 0L || vat > amount) continue
                            add(
                                MapSubscriptionPlan(
                                    durationMonths = duration,
                                    version = item.optInt("version"),
                                    amountRial = amount,
                                    vatRial = vat,
                                    currencyCode = currency,
                                ),
                            )
                        }
                    }
                }.sortedBy { it.durationMonths }
                MapRepositoryResult.Success(plans)
            } catch (_: Exception) {
                MapRepositoryResult.Failure(
                    MapRepositoryError("invalid_response", "پاسخ فهرست اشتراک از سرور معتبر نبود.", 0),
                )
            }
        }
    }

    suspend fun myAccess(): MapRepositoryResult<MapSubscriptionAccess> {
        return when (val result = Api.getAuthed("/map-subscriptions/me", store)) {
            is ApiResult.Fail -> failure(result)
            is ApiResult.Ok -> try {
                val subscription = result.json.optJSONObject("subscription")
                MapRepositoryResult.Success(
                    MapSubscriptionAccess(
                        hasAccess = result.json.optBoolean("hasMapAccess"),
                        planCode = subscription?.optString("planCode")?.takeIf { it.isNotBlank() },
                        durationMonths = subscription?.optInt("durationMonths")?.takeIf { it > 0 },
                        expiresAt = subscription?.optString("expiresAt")?.takeIf { it.isNotBlank() },
                        checkedAt = result.json.optString("checkedAt").takeIf { it.isNotBlank() && it != "null" },
                    ),
                )
            } catch (_: Exception) {
                MapRepositoryResult.Failure(
                    MapRepositoryError("invalid_response", "پاسخ وضعیت اشتراک از سرور معتبر نبود.", 0),
                )
            }
        }
    }

    suspend fun createCheckout(durationMonths: Int, idempotencyKey: String): MapRepositoryResult<MapCheckout> {
        if (durationMonths !in listOf(3, 6)) {
            return MapRepositoryResult.Failure(
                MapRepositoryError("invalid_duration", "مدت اشتراک انتخاب‌شده معتبر نیست.", 0),
            )
        }
        if (idempotencyKey.isBlank()) {
            return MapRepositoryResult.Failure(
                MapRepositoryError("invalid_idempotency_key", "شناسهٔ درخواست خرید معتبر نیست.", 0),
            )
        }

        val body = JSONObject().put("durationMonths", durationMonths)
        return when (
            val result = Api.postAuthedWithHeaders(
                "/map-subscriptions/checkout",
                body,
                mapOf("Idempotency-Key" to idempotencyKey),
                store,
            )
        ) {
            is ApiResult.Fail -> failure(result)
            is ApiResult.Ok -> MapRepositoryResult.Success(
                MapCheckout(
                    status = result.json.optString("status"),
                    orderNumber = result.json.optString("orderNumber").takeIf { it.isNotBlank() },
                    checkoutUrl = result.json.optString("checkoutUrl").takeIf { it.isNotBlank() },
                    sandbox = result.json.optBoolean("sandbox"),
                ),
            )
        }
    }

    private fun failure(result: ApiResult.Fail) = MapRepositoryResult.Failure(
        MapRepositoryError(result.code, result.message, result.status),
    )
}
