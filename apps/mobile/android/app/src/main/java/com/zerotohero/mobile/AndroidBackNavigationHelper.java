package com.zerotohero.mobile;

import android.webkit.WebView;

/**
 * AndroidBackNavigationHelper
 *
 * Lightweight, route-aware system Back navigation helper for Android.
 *
 * Handles system Back (KEYCODE_BACK / gesture back) in Android:
 * 1. Nested React hash routes (e.g. #/set/123/flashcards, #/set/123/learn, #/set/123)
 *    step back in navigation history via WebView.goBack().
 * 2. Top-level route (e.g. #/, #, or root) yields to system exit/background behavior.
 * 3. Does not interfere with native Quizlet dialog cancellation or keyboard dismissal.
 */
public final class AndroidBackNavigationHelper {

    private AndroidBackNavigationHelper() {}

    /**
     * JavaScript executed to perform a direct fallback to root Home
     * when the route is nested but native WebView back history is unavailable.
     */
    public static final String DIRECT_HOME_FALLBACK_SCRIPT = "window.location.hash = '#/';";

    /**
     * Interface to allow testing navigation decisions without requiring
     * Android SDK runtime mocks.
     */
    public interface WebViewBackNavigator {
        String getUrl();
        boolean canGoBack();
        void goBack();
        void executeScript(String script);
    }

    /**
     * Determines whether the given URL represents a top-level route
     * where system Back should exit or background the application.
     */
    public static boolean isTopLevelRoute(String url) {
        if (url == null || url.trim().isEmpty()) {
            return true;
        }

        int hashIdx = url.indexOf('#');
        if (hashIdx == -1) {
            // No hash fragment; root page (e.g. http://localhost/ or index.html)
            return true;
        }

        String hash = url.substring(hashIdx + 1).trim();
        if (hash.isEmpty() || "/".equals(hash)) {
            // Empty hash or #/ (Home / Library root)
            return true;
        }

        // Query parameters on root route (e.g. #/?search=abc or #?search=abc)
        if (hash.startsWith("?") || hash.startsWith("/?")) {
            return true;
        }

        // Any other subpath (e.g. /set/123, /set/123/flashcards, etc.) is a nested route
        return false;
    }

    /**
     * Checks if the WebView can navigate back within nested React hash routes.
     */
    public static boolean canNavigateBack(WebViewBackNavigator navigator) {
        if (navigator == null) {
            return false;
        }
        String url = navigator.getUrl();
        return !isTopLevelRoute(url);
    }

    /**
     * Handles Back navigation on a WebViewBackNavigator instance.
     * Returns true if the Back press was consumed (navigated back in history),
     * or false if the route is top-level and should trigger default system exit/background.
     */
    public static boolean handleBackPress(WebViewBackNavigator navigator) {
        if (navigator == null) {
            return false;
        }

        String url = navigator.getUrl();
        if (isTopLevelRoute(url)) {
            // At top-level: do not navigate; let Activity handle exit/background
            return false;
        }

        if (navigator.canGoBack()) {
            navigator.goBack();
            return true;
        } else {
            // Direct home fallback when native back history is unavailable: route directly to home
            navigator.executeScript(DIRECT_HOME_FALLBACK_SCRIPT);
            return true;
        }
    }

    /**
     * Overload for native Android android.webkit.WebView.
     */
    public static boolean handleBackPress(WebView webView) {
        if (webView == null) {
            return false;
        }
        return handleBackPress(new WebViewBackNavigator() {
            @Override
            public String getUrl() {
                return webView.getUrl();
            }

            @Override
            public boolean canGoBack() {
                return webView.canGoBack();
            }

            @Override
            public void goBack() {
                webView.goBack();
            }

            @Override
            public void executeScript(String script) {
                webView.evaluateJavascript(script, null);
            }
        });
    }
}
