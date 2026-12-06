package ir.dorehami.app.maps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MapMoneyFormatterTest {
    @Test fun exactTomanAmountsConvertFromRialWithoutFloatingPoint() {
        assertEquals(50_000L to 0, MapMoneyFormatter.rialToTomanParts(500_000L))
        assertEquals(150_000L to 0, MapMoneyFormatter.rialToTomanParts(1_500_000L))
        assertEquals(300_000L to 0, MapMoneyFormatter.rialToTomanParts(3_000_000L))
    }

    @Test fun fractionalTomanKeepsTheRialRemainder() {
        assertEquals(125_000L to 5, MapMoneyFormatter.rialToTomanParts(1_250_005L))
    }

    @Test fun formattedAmountsIncludeTomanUnit() {
        assertTrue(MapMoneyFormatter.rialToToman(500_000L).endsWith("تومان"))
        assertTrue(MapMoneyFormatter.rialToToman(1_250_005L).endsWith("تومان"))
    }
}
