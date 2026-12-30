package com.zerotohero.mobile;

import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Native TextToSpeech Capacitor plugin for Android.
 *
 * Provides native text-to-speech parity when Android System WebView lacks window.speechSynthesis.
 *
 * Privacy and Safety:
 * - Study text or sensitive card content is NEVER logged.
 * - Caps input text length to 4000 characters.
 * - Accurately reports missing voice data (LANG_MISSING_DATA) as an honest actionable state.
 * - Automatically stops/cancels playback when the app is paused, destroyed, or when requested.
 * - Isolated from remote Quizlet WebView (which has NO Capacitor bridge).
 */
@CapacitorPlugin(name = "TextToSpeech")
public class TextToSpeechPlugin extends Plugin {

    private TextToSpeech tts;
    private volatile boolean isInitialized = false;
    private volatile boolean isInitializing = false;
    private volatile boolean initFailed = false;
    private volatile String initErrorMessage = null;

    private final List<PendingStatusCall> pendingStatusCalls = new ArrayList<>();
    private final Map<String, PluginCall> activeCalls = new ConcurrentHashMap<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private static final class PendingStatusCall {
        final PluginCall call;
        final String lang;

        PendingStatusCall(PluginCall call, String lang) {
            this.call = call;
            this.lang = lang;
        }
    }

    @Override
    public void load() {
        super.load();
        initTtsAsync();
    }

    private synchronized void initTtsAsync() {
        if (tts != null || isInitializing) {
            return;
        }
        Context context = getContext();
        if (context == null) {
            initFailed = true;
            initErrorMessage = "Context is null";
            return;
        }

        isInitializing = true;
        initFailed = false;
        initErrorMessage = null;

        try {
            tts = new TextToSpeech(context.getApplicationContext(), status -> {
                synchronized (TextToSpeechPlugin.this) {
                    isInitializing = false;
                    if (status == TextToSpeech.SUCCESS) {
                        isInitialized = true;
                        initFailed = false;
                        setupUtteranceListener();
                    } else {
                        isInitialized = false;
                        initFailed = true;
                        initErrorMessage = "Khởi tạo công cụ TTS thất bại (mã: " + status + ")";
                    }
                    resolvePendingStatusCalls();
                }
            });
        } catch (Exception e) {
            isInitializing = false;
            isInitialized = false;
            initFailed = true;
            initErrorMessage = "Không thể khởi tạo công cụ TTS: " + e.getMessage();
            resolvePendingStatusCalls();
        }
    }

    private void setupUtteranceListener() {
        if (tts == null) return;
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                // Playback started
            }

            @Override
            public void onDone(String utteranceId) {
                PluginCall call = activeCalls.remove(utteranceId);
                if (call != null) {
                    JSObject ret = new JSObject();
                    ret.put("completed", true);
                    ret.put("utteranceId", utteranceId);
                    call.resolve(ret);
                }
            }

            @Override
            public void onError(String utteranceId) {
                onError(utteranceId, TextToSpeech.ERROR);
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                PluginCall call = activeCalls.remove(utteranceId);
                if (call != null) {
                    call.reject("Phát âm thất bại (mã lỗi: " + errorCode + ")", "PLAYBACK_FAILED");
                }
            }
        });
    }

    private synchronized void resolvePendingStatusCalls() {
        for (PendingStatusCall pending : pendingStatusCalls) {
            resolveStatusForCall(pending.call, pending.lang);
        }
        pendingStatusCalls.clear();
    }

    private void resolveStatusForCall(PluginCall call, String lang) {
        JSObject ret = new JSObject();
        ret.put("supported", true);

        if (initFailed) {
            ret.put("available", false);
            ret.put("status", SpeechValidationHelper.STATUS_ERROR);
            ret.put("message", initErrorMessage != null ? initErrorMessage : SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_ERROR, lang));
            call.resolve(ret);
            return;
        }

        if (isInitializing || !isInitialized || tts == null) {
            ret.put("available", false);
            ret.put("status", SpeechValidationHelper.STATUS_INITIALIZING);
            ret.put("message", SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_INITIALIZING, lang));
            call.resolve(ret);
            return;
        }

        try {
            List<TextToSpeech.EngineInfo> engines = tts.getEngines();
            JSArray engineArray = new JSArray();
            if (engines != null) {
                for (TextToSpeech.EngineInfo engine : engines) {
                    engineArray.put(engine.name);
                }
            }
            ret.put("engines", engineArray);
            ret.put("defaultEngine", tts.getDefaultEngine());

            if (engines == null || engines.isEmpty()) {
                ret.put("available", false);
                ret.put("status", SpeechValidationHelper.STATUS_NO_ENGINE);
                ret.put("message", SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_NO_ENGINE, lang));
                call.resolve(ret);
                return;
            }

            Locale targetLocale = SpeechValidationHelper.resolveLocale("", lang);
            int langResult = tts.isLanguageAvailable(targetLocale);
            String status = SpeechValidationHelper.mapLanguageAvailability(langResult);
            boolean available = SpeechValidationHelper.STATUS_READY.equals(status);

            ret.put("available", available);
            ret.put("status", status);
            ret.put("message", SpeechValidationHelper.getStatusMessage(status, targetLocale.toLanguageTag()));
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("available", false);
            ret.put("status", SpeechValidationHelper.STATUS_ERROR);
            ret.put("message", "Lỗi kiểm tra trạng thái TTS: " + e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        String lang = call.getString("lang", "en-US");
        synchronized (this) {
            if (isInitializing) {
                pendingStatusCalls.add(new PendingStatusCall(call, lang));
                // 5-second fallback timer in case init callback takes too long
                mainHandler.postDelayed(() -> {
                    synchronized (TextToSpeechPlugin.this) {
                        for (int i = pendingStatusCalls.size() - 1; i >= 0; i--) {
                            if (pendingStatusCalls.get(i).call == call) {
                                pendingStatusCalls.remove(i);
                                resolveStatusForCall(call, lang);
                                break;
                            }
                        }
                    }
                }, 5000);
                return;
            }
            if (tts == null && !initFailed) {
                initTtsAsync();
                pendingStatusCalls.add(new PendingStatusCall(call, lang));
                return;
            }
            resolveStatusForCall(call, lang);
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text");
        String lang = call.getString("lang");
        Float rate = call.getFloat("rate");
        Float pitch = call.getFloat("pitch");

        SpeechValidationHelper.ValidationResult validation = SpeechValidationHelper.validateText(text);
        if (!validation.isValid()) {
            call.reject(validation.getErrorMessage(), validation.getErrorCode());
            return;
        }

        if (!isInitialized || tts == null) {
            if (initFailed) {
                call.reject("Công cụ phát âm không khả dụng trên thiết bị", "ENGINE_UNAVAILABLE");
            } else {
                call.reject("Công cụ phát âm đang khởi tạo, vui lòng thử lại sau giây lát", "ENGINE_INITIALIZING");
            }
            return;
        }

        try {
            Locale targetLocale = SpeechValidationHelper.resolveLocale(text, lang);
            int langResult = tts.isLanguageAvailable(targetLocale);

            if (langResult == TextToSpeech.LANG_MISSING_DATA) {
                call.reject(
                    SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_MISSING_DATA, targetLocale.toLanguageTag()),
                    "LANG_MISSING_DATA"
                );
                return;
            } else if (langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                call.reject(
                    SpeechValidationHelper.getStatusMessage(SpeechValidationHelper.STATUS_NOT_SUPPORTED, targetLocale.toLanguageTag()),
                    "LANG_NOT_SUPPORTED"
                );
                return;
            } else if (langResult < 0) {
                call.reject("Ngôn ngữ không được hỗ trợ phát âm", "LANG_ERROR");
                return;
            }

            tts.setLanguage(targetLocale);
            tts.setSpeechRate(SpeechValidationHelper.clampRate(rate));
            tts.setPitch(SpeechValidationHelper.clampPitch(pitch));

            stopUtterances();

            String utteranceId = UUID.randomUUID().toString();
            activeCalls.put(utteranceId, call);

            Bundle params = new Bundle();
            params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);

            int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
            if (result != TextToSpeech.SUCCESS) {
                activeCalls.remove(utteranceId);
                call.reject("Không thể phát âm (TTS trả về mã lỗi: " + result + ")", "SPEAK_FAILED");
            }
        } catch (Exception e) {
            call.reject("Lỗi thực hiện phát âm: " + e.getMessage(), "SPEAK_EXCEPTION");
        }
    }

    private synchronized void stopUtterances() {
        for (Map.Entry<String, PluginCall> entry : activeCalls.entrySet()) {
            try {
                entry.getValue().reject("Phát âm đã bị dừng", "CANCELLED");
            } catch (Exception ignored) {}
        }
        activeCalls.clear();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            if (tts != null) {
                tts.stop();
            }
            stopUtterances();
            call.resolve();
        } catch (Exception e) {
            call.reject("Lỗi dừng phát âm: " + e.getMessage());
        }
    }

    @Override
    protected void handleOnPause() {
        try {
            if (tts != null) {
                tts.stop();
            }
            stopUtterances();
        } catch (Exception ignored) {}
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (tts != null) {
                tts.stop();
                tts.shutdown();
                tts = null;
            }
            stopUtterances();
        } catch (Exception ignored) {}
        super.handleOnDestroy();
    }
}
