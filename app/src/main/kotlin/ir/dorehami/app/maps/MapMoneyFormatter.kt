package ir.dorehami.app.maps

import java.text.NumberFormat
import java.util.Locale

/**
 * Converts integer Rial values to a Toman display string.
 * Money calculations and API values remain integer Rial.
 */
object MapMoneyFormatter {
    fun rialToTomanParts(rial: Long): Pair<Long, Int> = rial / 10L to kotlin.math.abs(rial % 10L).toInt()

    fun rialToToman(rial: Long): String {
        val (wholeToman, tenth) = rialToTomanParts(rial)
        val number = NumberFormat.getIntegerInstance(Locale("fa", "IR")).format(wholeToman)
        return if (tenth == 0) {
            "$number تومان"
        } else {
            val fraction = NumberFormat.getIntegerInstance(Locale("fa", "IR")).format(tenth)
            "$number٫$fraction تومان"
        }
    }
}
