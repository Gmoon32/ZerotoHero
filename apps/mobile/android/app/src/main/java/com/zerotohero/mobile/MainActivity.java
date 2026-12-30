package com.zerotohero.mobile;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(QuizletWebViewPlugin.class);
        registerPlugin(TextToSpeechPlugin.class);
        super.onCreate(savedInstanceState);

        // Modern AndroidX Back navigation callback handling predictive gestures & KEYCODE_BACK
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // 1. Preserve native Quizlet verification dialog Back cancellation
                if (QuizletWebViewPlugin.isQuizletDialogOpen()) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }

                // 2. Route-aware system Back for nested React hash routes
                Bridge bridge = getBridge();
                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView != null && AndroidBackNavigationHelper.handleBackPress(webView)) {
                    return;
                }

                // 3. Top-level route (e.g. #/ or root): pass through to default exit/background
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }

    @Override
    public void onBackPressed() {
        // Fallback for direct onBackPressed invocations
        if (QuizletWebViewPlugin.isQuizletDialogOpen()) {
            super.onBackPressed();
            return;
        }

        Bridge bridge = getBridge();
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView != null && AndroidBackNavigationHelper.handleBackPress(webView)) {
            return;
        }

        super.onBackPressed();
    }
}
