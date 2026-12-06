package ir.dorehami.app.maps

import java.text.NumberFormat
import java.util.Locale

/**
 * Converts integer Rial values to a Toman display string.
 * Money calculations and API values remain integer Rial.
 */
object MapMoneyFormatter {
    fun rialToToman(rial: Long): String {
        val wholeToman = rial / 10L
        val tenth = kotlin.math.abs(rial % 10L)
        val number = NumberFormat.getIntegerInstance(Locale("fa", "IR")).format(wholeToman)
        return if (tenth == 0L) {
            "$number تومان"
        } else {
            val fraction = NumberFormat.getIntegerInstance(Locale("fa", "IR")).format(tenth)
            "$number٫$fraction تومان"
        }
    }
}
