package com.zerotohero.mobile;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class QuizletNavigationPolicyTest {

    @Test
    public void testValidMainFrameUrls() {
        assertTrue(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com/"));
        assertTrue(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com/latest"));
        assertTrue(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com/login"));
        assertTrue(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com:443/latest"));
        assertTrue(QuizletNavigationPolicy.isAllowedMainFrameUrl("HTTPS://QUIZLET.COM/vn/12345/"));
        assertTrue(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com/vn/1000000001/example-reading-flash-cards/?i=example&x=test"));

        // shouldOverrideUrlLoading returns false (allow)
        assertFalse(QuizletNavigationPolicy.shouldOverrideUrlLoading(true, "https://quizlet.com/vn/1000000001/"));
    }

    @Test
    public void testRejectedMainFrameUrls() {
        // HTTP rejected
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("http://quizlet.com/"));
        // Non-standard port rejected
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com:8080/"));
        // User credentials rejected (both nonempty and empty userinfo)
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://user:pass@quizlet.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://@quizlet.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://@quizlet.com"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://:@quizlet.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://@quizlet.com:443/latest"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://user@quizlet.com/"));
        // Subdomain not allowed on main-frame
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://sub.quizlet.com/"));
        // Similar domains rejected
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://quizlet.com.evil.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://evilquizlet.com/"));
        // Cloudflare challenge not allowed on main-frame
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://challenges.cloudflare.com/"));
        // about:blank not allowed on main-frame
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("about:blank"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("about:srcdoc"));
        // Malicious schemes rejected
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("javascript:alert(1)"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("file:///android_asset/test.html"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("content://contacts/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("intent://scan/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl(null));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl(""));

        // shouldOverrideUrlLoading returns true (block)
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(true, "https://evil.com/"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(true, "https://challenges.cloudflare.com/"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(true, "javascript:void(0)"));
    }

    @Test
    public void testAllowedSubframeUrls() {
        // Cloudflare challenge domains allowed in subframes
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0/rcv/0/"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("https://quizlet.com/iframe"));
        // about:blank and about:srcdoc allowed for Turnstile (including legitimate #fragments)
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("ABOUT:BLANK"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank#anchor"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc#challenge-stage"));
        // Standard network schemes allowed
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("https://example.com/widget"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("http://example.com/widget"));

        // shouldOverrideUrlLoading returns false (allow)
        assertFalse(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "https://challenges.cloudflare.com/turnstile"));
        assertFalse(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "about:blank"));
        assertFalse(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "about:srcdoc"));
    }

    @Test
    public void testRejectedSubframeUrls() {
        // Malicious or local schemes rejected
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("javascript:alert(1)"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("file:///data/local/tmp/exploit"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("content://media/external/images/media"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("intent://scan/#Intent;scheme=zxing;package=com.google.zxing.client.android;end"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("data:text/html,<html>alert(1)</html>"));
        // Subframe with user credentials rejected (nonempty and empty userinfo)
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("https://user:pass@challenges.cloudflare.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("https://@challenges.cloudflare.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("http://@example.com/widget"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("https://:@challenges.cloudflare.com/"));
        // about schemes other than exact blank/srcdoc SSP rejected (startsWith bypasses prevented)
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blanket"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank/exploit"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank?query=1"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc/evil"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:config"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:addons"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl(null));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl(""));

        // shouldOverrideUrlLoading returns true (block)
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "javascript:alert(1)"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "file:///android_asset/secret.txt"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "intent://evil"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "about:blanket"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "https://@challenges.cloudflare.com/"));
    }

    @Test
    public void testEmptyUserInfoSecurityRegression() {
        // Coordinator review requirement: Empty userinfo must be rejected, including https://@quizlet.com
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://@quizlet.com"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://@quizlet.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://@quizlet.com:443/"));
        assertFalse(QuizletNavigationPolicy.isAllowedMainFrameUrl("https://:@quizlet.com/"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(true, "https://@quizlet.com"));

        // Subframe empty userinfo rejection
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("https://@challenges.cloudflare.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("http://@example.com/"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("https://:@challenges.cloudflare.com/"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "https://@challenges.cloudflare.com/"));
    }

    @Test
    public void testAboutSubframeSspBypassesRegression() {
        // Coordinator review requirement: about subframe SSP must equal blank/srcdoc rather than startsWith, while allowing legitimate #fragment
        // Legitimate cases with fragment
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank#fragment"));
        assertTrue(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc#cf-turnstile"));
        assertFalse(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "about:blank#fragment"));

        // startsWith bypass exploits must be rejected
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blanket"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank/exploit"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blank?query=1"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc/evil"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:srcdoc?malicious"));
        assertFalse(QuizletNavigationPolicy.isAllowedSubframeUrl("about:blankevil"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "about:blanket"));
        assertTrue(QuizletNavigationPolicy.shouldOverrideUrlLoading(false, "about:srcdoc/evil"));
    }
}
