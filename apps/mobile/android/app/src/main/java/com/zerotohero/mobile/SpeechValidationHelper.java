package com.zerotohero.mobile;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Pure Java helper for speech validation, language resolution, option sanitization,
 * and status code mapping.
 *
 * Privacy and Safety:
 * - Never returns user text or study card content in validation messages or logs.
 * - Caps max text length to standard Android TTS input limit (4000 characters).
 * - Distinguishes honest missing voice data from engine errors or fake passes.
 */
public final class SpeechValidationHelper {

    public static final int MAX_SPEECH_TEXT_LENGTH = 4000;

    public static final String ERROR_TEXT_EMPTY = "TEXT_EMPTY";
    public static final String ERROR_TEXT_TOO_LONG = "TEXT_TOO_LONG";
    public static final String ERROR_INVALID_LOCALE = "INVALID_LOCALE";

    public static final String STATUS_READY = "ready";
    public static final String STATUS_INITIALIZING = "initializing";
    public static final String STATUS_MISSING_DATA = "missing_data";
    public static final String STATUS_NOT_SUPPORTED = "not_supported";
    public static final String STATUS_NO_ENGINE = "no_engine";
    public static final String STATUS_ERROR = "error";

    // Android TextToSpeech standard constants (duplicated here to allow pure JVM testing)
    public static final int TTS_LANG_AVAILABLE = 0;
    public static final int TTS_LANG_COUNTRY_AVAILABLE = 1;
    public static final int TTS_LANG_COUNTRY_VAR_AVAILABLE = 2;
    public static final int TTS_LANG_MISSING_DATA = -1;
    public static final int TTS_LANG_NOT_SUPPORTED = -2;

    private static final Pattern VIETNAMESE_PATTERN = Pattern.compile(
        "[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộùúủũụừứửữựỳýỷỹỵ]",
        Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
    );

    private SpeechValidationHelper() {}

    public static final class ValidationResult {
        private final boolean valid;
        private final String errorCode;
        private final String errorMessage;

        private ValidationResult(boolean valid, String errorCode, String errorMessage) {
            this.valid = valid;
            this.errorCode = errorCode;
            this.errorMessage = errorMessage;
        }

        public static ValidationResult success() {
            return new ValidationResult(true, null, null);
        }

        public static ValidationResult failure(String errorCode, String errorMessage) {
            return new ValidationResult(false, errorCode, errorMessage);
        }

        public boolean isValid() {
            return valid;
        }

        public String getErrorCode() {
            return errorCode;
        }

        public String getErrorMessage() {
            return errorMessage;
        }
    }

    /**
     * Validates input text for speech synthesis.
     * Guaranteed never to include the user's text in the error message for privacy.
     */
    public static ValidationResult validateText(String text) {
        if (text == null || text.trim().isEmpty()) {
            return ValidationResult.failure(ERROR_TEXT_EMPTY, "Văn bản phát âm không được để trống");
        }
        if (text.length() > MAX_SPEECH_TEXT_LENGTH) {
            return ValidationResult.failure(
                ERROR_TEXT_TOO_LONG,
                "Văn bản vượt quá độ dài tối đa cho phép (" + MAX_SPEECH_TEXT_LENGTH + " ký tự)"
            );
        }
        return ValidationResult.success();
    }

    /**
     * Checks if the text contains Vietnamese diacritics.
     */
    public static boolean hasVietnameseDiacritics(String text) {
        if (text == null || text.isEmpty()) {
            return false;
        }
        return VIETNAMESE_PATTERN.matcher(text).find();
    }

    /**
     * Resolves appropriate Locale for speech based on requested language and text content.
     * If requestedLang is not provided or set to 'auto', inspects text for Vietnamese diacritics.
     */
    public static Locale resolveLocale(String text, String requestedLang) {
        if (requestedLang != null && !requestedLang.trim().isEmpty() && !"auto".equalsIgnoreCase(requestedLang.trim())) {
            String tag = requestedLang.trim().replace('_', '-');
            String[] parts = tag.split("-");
            if (parts.length >= 2) {
                return new Locale(parts[0].toLowerCase(Locale.ROOT), parts[1].toUpperCase(Locale.ROOT));
            } else if (parts.length == 1 && !parts[0].isEmpty()) {
                String lang = parts[0].toLowerCase(Locale.ROOT);
                if ("en".equals(lang)) return Locale.US;
                if ("vi".equals(lang)) return new Locale("vi", "VN");
                return new Locale(lang);
            }
        }

        if (hasVietnameseDiacritics(text)) {
            return new Locale("vi", "VN");
        }
        return Locale.US;
    }

    /**
     * Clamps speech rate to a safe range (0.25f - 3.0f).
     */
    public static float clampRate(Float rate) {
        if (rate == null || rate.isNaN() || rate.isInfinite()) {
            return 1.0f;
        }
        if (rate < 0.25f) return 0.25f;
        if (rate > 3.0f) return 3.0f;
        return rate;
    }

    /**
     * Clamps speech pitch to a safe range (0.5f - 2.0f).
     */
    public static float clampPitch(Float pitch) {
        if (pitch == null || pitch.isNaN() || pitch.isInfinite()) {
            return 1.0f;
        }
        if (pitch < 0.5f) return 0.5f;
        if (pitch > 2.0f) return 2.0f;
        return pitch;
    }

    /**
     * Maps Android TextToSpeech isLanguageAvailable result code to honest status string.
     */
    public static String mapLanguageAvailability(int langCode) {
        if (langCode >= TTS_LANG_AVAILABLE) {
            return STATUS_READY;
        }
        if (langCode == TTS_LANG_MISSING_DATA) {
            return STATUS_MISSING_DATA;
        }
        if (langCode == TTS_LANG_NOT_SUPPORTED) {
            return STATUS_NOT_SUPPORTED;
        }
        return STATUS_ERROR;
    }

    /**
     * Returns actionable localized status message without false passes or leaking text.
     */
    public static String getStatusMessage(String status, String langDisplay) {
        String langLabel = (langDisplay != null && !langDisplay.isEmpty()) ? langDisplay : "ngôn ngữ yêu cầu";
        switch (status) {
            case STATUS_READY:
                return "Sẵn sàng phát âm";
            case STATUS_MISSING_DATA:
                return "Thiết bị chưa tải gói giọng nói cho " + langLabel + ". Vui lòng cài đặt trong Cài đặt TTS của máy.";
            case STATUS_NOT_SUPPORTED:
                return "Ngôn ngữ " + langLabel + " không được công cụ giọng nói trên máy hỗ trợ.";
            case STATUS_NO_ENGINE:
                return "Không tìm thấy công cụ chuyển văn bản thành giọng nói (TTS) trên thiết bị.";
            case STATUS_INITIALIZING:
                return "Đang khởi tạo công cụ giọng nói...";
            case STATUS_ERROR:
            default:
                return "Công cụ chuyển văn bản thành giọng nói không khả dụng.";
        }
    }
}
