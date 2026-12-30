package com.zerotohero.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Locale;
import org.junit.Test;

public class SpeechValidationHelperTest {

    @Test
    public void testTextValidationRejectsEmptyOrNull() {
        SpeechValidationHelper.ValidationResult nullRes = SpeechValidationHelper.validateText(null);
        assertFalse(nullRes.isValid());
        assertEquals(SpeechValidationHelper.ERROR_TEXT_EMPTY, nullRes.getErrorCode());
        assertNotNull(nullRes.getErrorMessage());

        SpeechValidationHelper.ValidationResult emptyRes = SpeechValidationHelper.validateText("");
        assertFalse(emptyRes.isValid());
        assertEquals(SpeechValidationHelper.ERROR_TEXT_EMPTY, emptyRes.getErrorCode());

        SpeechValidationHelper.ValidationResult whitespaceRes = SpeechValidationHelper.validateText("   \t\n  ");
        assertFalse(whitespaceRes.isValid());
        assertEquals(SpeechValidationHelper.ERROR_TEXT_EMPTY, whitespaceRes.getErrorCode());
    }

    @Test
    public void testTextValidationAcceptsValidText() {
        SpeechValidationHelper.ValidationResult validRes = SpeechValidationHelper.validateText("Hello world");
        assertTrue(validRes.isValid());
        assertNull(validRes.getErrorCode());
        assertNull(validRes.getErrorMessage());

        SpeechValidationHelper.ValidationResult vietnameseRes = SpeechValidationHelper.validateText("Từ vựng tiếng Anh");
        assertTrue(vietnameseRes.isValid());
    }

    @Test
    public void testTextValidationLengthLimits() {
        StringBuilder sb4000 = new StringBuilder();
        for (int i = 0; i < 4000; i++) sb4000.append('a');
        SpeechValidationHelper.ValidationResult atLimit = SpeechValidationHelper.validateText(sb4000.toString());
        assertTrue(atLimit.isValid());

        sb4000.append('b'); // 4001 characters
        SpeechValidationHelper.ValidationResult overLimit = SpeechValidationHelper.validateText(sb4000.toString());
        assertFalse(overLimit.isValid());
        assertEquals(SpeechValidationHelper.ERROR_TEXT_TOO_LONG, overLimit.getErrorCode());
        assertTrue(overLimit.getErrorMessage().contains("4000"));
        // Privacy check: ensure the 4000 'a's are NOT included in the error message
        assertFalse(overLimit.getErrorMessage().contains("aaaa"));
    }

    @Test
    public void testVietnameseDiacriticsDetection() {
        assertTrue(SpeechValidationHelper.hasVietnameseDiacritics("học phần"));
        assertTrue(SpeechValidationHelper.hasVietnameseDiacritics("thẻ ghi nhớ"));
        assertTrue(SpeechValidationHelper.hasVietnameseDiacritics("định nghĩa"));
        assertTrue(SpeechValidationHelper.hasVietnameseDiacritics("TIẾNG VIỆT"));

        assertFalse(SpeechValidationHelper.hasVietnameseDiacritics("hello world"));
        assertFalse(SpeechValidationHelper.hasVietnameseDiacritics("flashcards and terms"));
        assertFalse(SpeechValidationHelper.hasVietnameseDiacritics(""));
        assertFalse(SpeechValidationHelper.hasVietnameseDiacritics(null));
    }

    @Test
    public void testLocaleResolution() {
        assertEquals(Locale.US, SpeechValidationHelper.resolveLocale("test", "en-US"));
        assertEquals(Locale.US, SpeechValidationHelper.resolveLocale("test", "en"));
        assertEquals(new Locale("vi", "VN"), SpeechValidationHelper.resolveLocale("test", "vi-VN"));
        assertEquals(new Locale("vi", "VN"), SpeechValidationHelper.resolveLocale("test", "vi"));
        assertEquals(new Locale("fr", "FR"), SpeechValidationHelper.resolveLocale("test", "fr-FR"));

        // Auto fallback based on text
        assertEquals(Locale.US, SpeechValidationHelper.resolveLocale("apple", null));
        assertEquals(Locale.US, SpeechValidationHelper.resolveLocale("apple", ""));
        assertEquals(Locale.US, SpeechValidationHelper.resolveLocale("apple", "auto"));

        assertEquals(new Locale("vi", "VN"), SpeechValidationHelper.resolveLocale("quả táo xanh", null));
        assertEquals(new Locale("vi", "VN"), SpeechValidationHelper.resolveLocale("quả táo xanh", "auto"));
    }

    @Test
    public void testRateClamping() {
        assertEquals(1.0f, SpeechValidationHelper.clampRate(null), 0.001f);
        assertEquals(1.0f, SpeechValidationHelper.clampRate(Float.NaN), 0.001f);
        assertEquals(0.25f, SpeechValidationHelper.clampRate(0.1f), 0.001f);
        assertEquals(0.25f, SpeechValidationHelper.clampRate(-1.0f), 0.001f);
        assertEquals(3.0f, SpeechValidationHelper.clampRate(5.0f), 0.001f);
        assertEquals(1.5f, SpeechValidationHelper.clampRate(1.5f), 0.001f);
    }

    @Test
    public void testPitchClamping() {
        assertEquals(1.0f, SpeechValidationHelper.clampPitch(null), 0.001f);
        assertEquals(1.0f, SpeechValidationHelper.clampPitch(Float.NaN), 0.001f);
        assertEquals(0.5f, SpeechValidationHelper.clampPitch(0.2f), 0.001f);
        assertEquals(0.5f, SpeechValidationHelper.clampPitch(-2.0f), 0.001f);
        assertEquals(2.0f, SpeechValidationHelper.clampPitch(3.5f), 0.001f);
        assertEquals(1.2f, SpeechValidationHelper.clampPitch(1.2f), 0.001f);
    }

    @Test
    public void testLanguageAvailabilityMapping() {
        assertEquals(SpeechValidationHelper.STATUS_READY, SpeechValidationHelper.mapLanguageAvailability(SpeechValidationHelper.TTS_LANG_AVAILABLE));
        assertEquals(SpeechValidationHelper.STATUS_READY, SpeechValidationHelper.mapLanguageAvailability(SpeechValidationHelper.TTS_LANG_COUNTRY_AVAILABLE));
        assertEquals(SpeechValidationHelper.STATUS_READY, SpeechValidationHelper.mapLanguageAvailability(SpeechValidationHelper.TTS_LANG_COUNTRY_VAR_AVAILABLE));
        assertEquals(SpeechValidationHelper.STATUS_MISSING_DATA, SpeechValidationHelper.mapLanguageAvailability(SpeechValidationHelper.TTS_LANG_MISSING_DATA));
        assertEquals(SpeechValidationHelper.STATUS_NOT_SUPPORTED, SpeechValidationHelper.mapLanguageAvailability(SpeechValidationHelper.TTS_LANG_NOT_SUPPORTED));
        assertEquals(SpeechValidationHelper.STATUS_ERROR, SpeechValidationHelper.mapLanguageAvailability(-99));
    }

    @Test
    public void testStatusMessagesAreActionableAndSafe() {
        String missingMsg = SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_MISSING_DATA, "en-US");
        assertTrue(missingMsg.contains("gói giọng nói") || missingMsg.contains("Cài đặt"));
        assertTrue(missingMsg.contains("en-US"));

        String notSupportedMsg = SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_NOT_SUPPORTED, "xx-YY");
        assertTrue(notSupportedMsg.contains("không được") || notSupportedMsg.contains("hỗ trợ"));

        String noEngineMsg = SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_NO_ENGINE, null);
        assertTrue(noEngineMsg.contains("Không tìm thấy công cụ"));

        String readyMsg = SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_READY, null);
        assertEquals("Sẵn sàng phát âm", readyMsg);
    }
}
