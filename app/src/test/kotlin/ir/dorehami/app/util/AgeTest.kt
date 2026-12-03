package ir.dorehami.app.util

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class AgeTest {
    @Test fun adultBoundary() {
        val today = LocalDate.of(2026, 12, 1)
        assertTrue(Validators.isAtLeastAge("2008-12-01", 18, today)) // دقیقاً ۱۸ ساله می‌شود امروز
        assertFalse(Validators.isAtLeastAge("2008-12-02", 18, today)) // فردا ۱۸ ساله می‌شود
        assertTrue(Validators.isAtLeastAge("1990-01-01", 18, today))
        assertFalse(Validators.isAtLeastAge("garbage", 18, today))
    }
}
