package com.zerotohero.mobile;

import android.app.Dialog;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebStorage;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Remote WebView has NO Capacitor bridge or JavaScript interfaces. */
@CapacitorPlugin(name = "QuizletWebView")
public class QuizletWebViewPlugin extends Plugin {
    private static volatile QuizletWebViewPlugin activeInstance;

    public static boolean isQuizletDialogOpen() {
        QuizletWebViewPlugin plugin = activeInstance;
        return plugin != null && plugin.dialog != null && plugin.dialog.isShowing();
    }

    private Dialog dialog;
    private WebView web;
    private PluginCall navigation;
    private PluginCall verificationCall;
    private boolean cancelled;
    private final java.util.Set<PluginCall> evaluations = new java.util.HashSet<>();
    private final android.os.Handler timer = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable navigationTimeout;
    private Runnable verificationTimeout;

    private int dpToPx(int dp) {
        float density = getActivity().getResources().getDisplayMetrics().density;
        return Math.round(dp * density);
    }

    private boolean quizlet(String url) {
        return QuizletNavigationPolicy.isAllowedMainFrameUrl(url);
    }

    @PluginMethod public void open(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!quizlet(call.getString("url"))) { call.reject("Invalid Quizlet URL"); return; }
            if (web != null) { call.reject("Quizlet session already open"); return; }
            activeInstance = this;
            cancelled = false;
            dialog = new Dialog(getActivity());
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);

            LinearLayout layout = new LinearLayout(getActivity());
            layout.setOrientation(LinearLayout.VERTICAL);
            layout.setBackgroundColor(Color.rgb(250, 246, 238));

            // Top guidance and handoff action container
            LinearLayout header = new LinearLayout(getActivity());
            header.setOrientation(LinearLayout.VERTICAL);
            int p12 = dpToPx(12);
            int p8 = dpToPx(8);
            header.setPadding(p12, p8, p12, p8);
            header.setBackgroundColor(Color.rgb(240, 236, 226));

            TextView titleView = new TextView(getActivity());
            titleView.setText(R.string.quizlet_dialog_title);
            titleView.setTextSize(15);
            titleView.setTypeface(null, Typeface.BOLD);
            titleView.setTextColor(Color.rgb(26, 29, 40));
            header.addView(titleView);

            TextView guideView = new TextView(getActivity());
            guideView.setText(R.string.quizlet_dialog_guide);
            guideView.setTextSize(12);
            guideView.setTextColor(Color.rgb(80, 85, 100));
            guideView.setPadding(0, dpToPx(4), 0, dpToPx(6));
            header.addView(guideView);

            LinearLayout buttonBar = new LinearLayout(getActivity());
            buttonBar.setOrientation(LinearLayout.HORIZONTAL);

            Button cancel = new Button(getActivity());
            cancel.setText(R.string.quizlet_cancel);
            cancel.setOnClickListener(v -> dispose(true));
            LinearLayout.LayoutParams cancelParams = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f);
            cancelParams.rightMargin = dpToPx(4);
            buttonBar.addView(cancel, cancelParams);

            Button continueBtn = new Button(getActivity());
            continueBtn.setText(R.string.quizlet_continue);
            continueBtn.setOnClickListener(v -> {
                if (verificationCall != null) {
                    PluginCall pending = verificationCall;
                    verificationCall = null;
                    clearVerificationTimeout();
                    JSObject ret = new JSObject();
                    ret.put("resumed", true);
                    pending.resolve(ret);
                }
            });
            LinearLayout.LayoutParams contParams = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f);
            contParams.leftMargin = dpToPx(4);
            buttonBar.addView(continueBtn, contParams);

            header.addView(buttonBar);
            layout.addView(header);

            web = new WebView(getActivity());
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);

            // Accept cookies; scope third-party cookies strictly to this remote WebView instance
            CookieManager.getInstance().setAcceptCookie(true);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request == null || request.getUrl() == null) return true;
                    return QuizletNavigationPolicy.shouldOverrideUrlLoading(request.isForMainFrame(), request.getUrl().toString());
                }
                @SuppressWarnings("deprecation")
                @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    return QuizletNavigationPolicy.shouldOverrideUrlLoading(true, url);
                }
                @Override public void onPageFinished(WebView view, String url) {
                    CookieManager.getInstance().flush();
                    if (navigation != null && quizlet(url)) {
                        PluginCall pending = navigation;
                        navigation = null;
                        clearNavigationTimeout();
                        pending.resolve();
                    }
                }
                @Override public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                    if (request.isForMainFrame() && navigation != null) {
                        navigation.reject("Không tải được Quizlet. Hãy kiểm tra kết nối mạng.");
                        navigation = null;
                        clearNavigationTimeout();
                    }
                }
            });
            layout.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
            dialog.setContentView(layout);
            dialog.setOnCancelListener(d -> dispose(true));
            dialog.show();
            dialog.getWindow().setLayout(-1, -1);
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            load(call);
        });
    }
    private void clearNavigationTimeout() {
        if (navigationTimeout != null) timer.removeCallbacks(navigationTimeout);
        navigationTimeout = null;
    }
    private void clearVerificationTimeout() {
        if (verificationTimeout != null) timer.removeCallbacks(verificationTimeout);
        verificationTimeout = null;
    }
    private void load(PluginCall call) {
        if (navigation != null) { call.reject("Navigation already running"); return; }
        navigation = call;
        navigationTimeout = () -> {
            if (navigation == call) { navigation = null; call.reject("Quizlet navigation timed out"); }
        };
        timer.postDelayed(navigationTimeout, 45000);
        web.loadUrl(call.getString("url"));
    }
    @PluginMethod public void navigate(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (web == null || cancelled) { call.reject("Quizlet session closed"); return; }
            if (!quizlet(call.getString("url"))) { call.reject("Invalid Quizlet URL"); return; }
            load(call);
        });
    }
    @PluginMethod public void waitForUserVerification(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (web == null || cancelled) { call.reject("Quizlet session closed"); return; }
            if (verificationCall != null) { call.reject("Verification wait already pending"); return; }
            verificationCall = call;
            int timeoutMs = call.getInt("timeoutMs", 180000);
            if (timeoutMs <= 0 || timeoutMs > 300000) {
                timeoutMs = 180000;
            }
            clearVerificationTimeout();
            verificationTimeout = () -> {
                if (verificationCall == call) {
                    verificationCall = null;
                    clearVerificationTimeout();
                    call.reject("Hết thời gian chờ người dùng xác minh Quizlet");
                }
            };
            timer.postDelayed(verificationTimeout, timeoutMs);
        });
    }
    @PluginMethod public void evaluate(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (web == null || cancelled) { call.reject("Quizlet session closed"); return; }
            if (!quizlet(web.getUrl())) { call.reject("Refusing evaluation outside Quizlet"); return; }
            WebView current = web;
            evaluations.add(call);
            Runnable evalTimeout = () -> {
                if (evaluations.remove(call)) {
                    call.reject("JavaScript evaluation timed out");
                }
            };
            timer.postDelayed(evalTimeout, 15000);
            current.evaluateJavascript(call.getString("script", "null"), value -> {
                timer.removeCallbacks(evalTimeout);
                if (!evaluations.remove(call)) return;
                if (current != web || cancelled) { call.reject("Quizlet session closed"); return; }
                JSObject result = new JSObject();
                result.put("value", value == null ? "null" : value);
                call.resolve(result);
            });
        });
    }
    private void dispose(boolean userCancelled) {
        cancelled = userCancelled;
        clearNavigationTimeout();
        clearVerificationTimeout();
        if (verificationCall != null) {
            verificationCall.reject("Quizlet session closed");
            verificationCall = null;
        }
        for (PluginCall pending : evaluations) pending.reject("Quizlet session closed");
        evaluations.clear();
        if (navigation != null) { navigation.reject("Quizlet session closed"); navigation = null; }
        if (web != null) {
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
            web.stopLoading();
            web.destroy();
            web = null;
        }
        if (dialog != null) { dialog.setOnCancelListener(null); dialog.dismiss(); dialog = null; }
        if (activeInstance == this) activeInstance = null;
        CookieManager.getInstance().flush();
    }
    @PluginMethod public void close(PluginCall call) {
        getActivity().runOnUiThread(() -> { dispose(false); call.resolve(); });
    }
    @PluginMethod public void logout(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            dispose(false);
            // App-private WebView cookie jar only; no Chrome/Windows profile access.
            CookieManager.getInstance().removeAllCookies(done -> {
                CookieManager.getInstance().flush();
                WebStorage.getInstance().deleteOrigin("https://quizlet.com");
                call.resolve();
            });
        });
    }
    @Override protected void handleOnDestroy() { dispose(true); }
}
