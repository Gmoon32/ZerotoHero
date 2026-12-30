package com.zerotohero.mobile;

import java.net.URI;
import java.util.Locale;

/**
 * Pure Java navigation policy for Quizlet remote WebView.
 *
 * Security requirements:
 * 1. Main-frame navigation and native evaluate/open/navigate targets MUST remain strictly
 *    restricted to HTTPS quizlet.com with no user credentials and default/443 port.
 * 2. Subframes permit standard browser network schemes (HTTPS, HTTP) with valid host
 *    and no credentials, as well as about:blank / about:srcdoc required by Turnstile.
 * 3. Dangerous local and pseudo-schemes (file, content, javascript, intent, etc.) are strictly rejected.
 */
public final class QuizletNavigationPolicy {
    private QuizletNavigationPolicy() {}

    /**
     * Determines whether a URL is an allowed main-frame Quizlet target.
     */
    public static boolean isAllowedMainFrameUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            URI uri = new URI(rawUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            int port = uri.getPort();
            String userInfo = uri.getUserInfo();

            if (!"https".equalsIgnoreCase(scheme)) {
                return false;
            }
            if (host == null || !"quizlet.com".equalsIgnoreCase(host.toLowerCase(Locale.ROOT))) {
                return false;
            }
            if (port != -1 && port != 443) {
                return false;
            }
            // Reject any userinfo, including empty credentials like https://@quizlet.com
            if (userInfo != null || uri.getRawUserInfo() != null || (uri.getAuthority() != null && uri.getAuthority().contains("@"))) {
                return false;
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Determines whether a URL is allowed within a subframe (iframe).
     */
    public static boolean isAllowedSubframeUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            URI uri = new URI(rawUrl.trim());
            String scheme = uri.getScheme();
            if (scheme == null) {
                return false;
            }
            String lowerScheme = scheme.toLowerCase(Locale.ROOT);

            // Turnstile requires about:blank and about:srcdoc.
            // Scheme-specific part must equal blank/srcdoc exactly (allowing legitimate #fragment).
            if ("about".equals(lowerScheme)) {
                String ssp = uri.getSchemeSpecificPart();
                if (ssp == null) {
                    return false;
                }
                String lowerSsp = ssp.toLowerCase(Locale.ROOT);
                return "blank".equals(lowerSsp) || "srcdoc".equals(lowerSsp);
            }

            // Normal browser network schemes
            if ("https".equals(lowerScheme) || "http".equals(lowerScheme)) {
                String host = uri.getHost();
                if (host == null || host.trim().isEmpty()) {
                    return false;
                }
                String userInfo = uri.getUserInfo();
                // Reject any userinfo, including empty credentials like https://@subdomain
                if (userInfo != null || uri.getRawUserInfo() != null || (uri.getAuthority() != null && uri.getAuthority().contains("@"))) {
                    return false;
                }
                return true;
            }

            // Reject file, content, javascript, intent, data, etc.
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Determines whether WebViewClient should override (abort) the URL loading.
     * Returns true to abort/block the navigation; false to allow WebView to load the URL.
     */
    public static boolean shouldOverrideUrlLoading(boolean isForMainFrame, String rawUrl) {
        if (isForMainFrame) {
            return !isAllowedMainFrameUrl(rawUrl);
        } else {
            return !isAllowedSubframeUrl(rawUrl);
        }
    }
}
