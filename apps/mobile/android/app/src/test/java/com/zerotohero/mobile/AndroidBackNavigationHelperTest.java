package com.zerotohero.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.webkit.WebView;
import org.junit.Test;

public class AndroidBackNavigationHelperTest {

    private static class MockNavigator implements AndroidBackNavigationHelper.WebViewBackNavigator {
        String url;
        boolean canGoBackResult = true;
        int goBackCalls = 0;
        String executedScript = null;

        MockNavigator(String url, boolean canGoBackResult) {
            this.url = url;
            this.canGoBackResult = canGoBackResult;
        }

        @Override
        public String getUrl() {
            return url;
        }

        @Override
        public boolean canGoBack() {
            return canGoBackResult;
        }

        @Override
        public void goBack() {
            goBackCalls++;
        }

        @Override
        public void executeScript(String script) {
            this.executedScript = script;
        }
    }

    @Test
    public void testTopLevelRouteDetection() {
        // Null, empty, whitespace
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute(null));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute(""));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("   "));

        // No hash fragment
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/index.html"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("https://localhost/"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("capacitor://localhost/"));

        // Root hash routes
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/index.html#/"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("https://localhost/#/"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("capacitor://localhost/#/"));

        // Root hash routes with query parameters
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#?search=test"));
        assertTrue(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/?search=test&mode=view"));
    }

    @Test
    public void testNestedRouteDetection() {
        // Set overview
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001"));
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("https://localhost/#/set/1000000001/"));

        // Study modes
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001/flashcards"));
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001/learn"));
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001/test"));

        // Mini games
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001/match"));
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001/match?game=match"));
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("http://localhost/#/set/1000000001/match?game=snake"));

        // Different origin schemes
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("capacitor://localhost/#/set/42/flashcards"));
        assertFalse(AndroidBackNavigationHelper.isTopLevelRoute("https://localhost/#/set/42/learn"));
    }

    @Test
    public void testCanNavigateBack() {
        MockNavigator topLevel = new MockNavigator("http://localhost/#/", true);
        assertFalse(AndroidBackNavigationHelper.canNavigateBack(topLevel));

        MockNavigator nested = new MockNavigator("http://localhost/#/set/123/flashcards", true);
        assertTrue(AndroidBackNavigationHelper.canNavigateBack(nested));

        assertFalse(AndroidBackNavigationHelper.canNavigateBack(null));
    }

    @Test
    public void testHandleBackPressOnTopLevelRoutePreservesExit() {
        // Even if canGoBack is true (e.g. user previously navigated to a set and came back to home),
        // pressing Back at top level must yield false so activity can exit/background cleanly.
        MockNavigator topLevel = new MockNavigator("http://localhost/#/", true);
        boolean handled = AndroidBackNavigationHelper.handleBackPress(topLevel);

        assertFalse("Top level route must NOT consume Back event", handled);
        assertEquals("goBack must not be called on top level route", 0, topLevel.goBackCalls);
    }

    @Test
    public void testHandleBackPressOnNestedRouteNavigatesBack() {
        MockNavigator nested = new MockNavigator("http://localhost/#/set/1000000001/flashcards", true);
        boolean handled = AndroidBackNavigationHelper.handleBackPress(nested);

        assertTrue("Nested route must consume Back event", handled);
        assertEquals("goBack must be called once", 1, nested.goBackCalls);
        assertEquals("No fallback script should be executed when native canGoBack is true", null, nested.executedScript);
    }

    @Test
    public void testHandleBackPressOnNestedRouteFallbackWhenCannotGoBack() {
        // When native canGoBack is false, helper must directly navigate to home route
        // without relying on window.history.length / history.back() which mismatches native history.
        MockNavigator nestedNoHistory = new MockNavigator("http://localhost/#/set/1000000001/learn", false);
        boolean handled = AndroidBackNavigationHelper.handleBackPress(nestedNoHistory);

        assertTrue("Nested route must consume Back event even if canGoBack is false", handled);
        assertEquals("goBack should not be called when canGoBack is false", 0, nestedNoHistory.goBackCalls);
        assertEquals("Direct home fallback script must be executed",
            AndroidBackNavigationHelper.DIRECT_HOME_FALLBACK_SCRIPT, nestedNoHistory.executedScript);
        assertFalse("Must NOT attempt window.history.back() when native history cannot go back",
            nestedNoHistory.executedScript.contains("history.back"));
    }

    @Test
    public void testDirectHomeFallbackAcrossNestedRoutes() {
        String[] nestedRoutes = {
            "http://localhost/#/set/1000000001",
            "http://localhost/#/set/1000000001/flashcards",
            "http://localhost/#/set/1000000001/learn",
            "http://localhost/#/set/1000000001/test",
            "http://localhost/#/set/1000000001/match?game=snake"
        };

        for (String route : nestedRoutes) {
            MockNavigator nav = new MockNavigator(route, false);
            boolean handled = AndroidBackNavigationHelper.handleBackPress(nav);
            assertTrue("Nested route must consume Back: " + route, handled);
            assertEquals("Must not call native goBack", 0, nav.goBackCalls);
            assertEquals("Must execute direct home fallback script for: " + route,
                AndroidBackNavigationHelper.DIRECT_HOME_FALLBACK_SCRIPT, nav.executedScript);
        }
    }

    @Test
    public void testTopLevelRouteWithCannotGoBackYieldsToSystem() {
        MockNavigator topLevelNoHistory = new MockNavigator("http://localhost/#/", false);
        boolean handled = AndroidBackNavigationHelper.handleBackPress(topLevelNoHistory);

        assertFalse("Top level route without back history must NOT consume Back event", handled);
        assertEquals("goBack must not be called", 0, topLevelNoHistory.goBackCalls);
        assertEquals("No script must be executed at top level", null, topLevelNoHistory.executedScript);
    }

    @Test
    public void testDirectHomeFallbackScriptConstant() {
        assertEquals("window.location.hash = '#/';", AndroidBackNavigationHelper.DIRECT_HOME_FALLBACK_SCRIPT);
    }

    @Test
    public void testFallbackCycleToHomeAllowsSubsequentExit() {
        // Step 1: User enters a nested route directly with no prior history (canGoBack = false)
        MockNavigator nav = new MockNavigator("http://localhost/#/set/1000000001/learn", false);

        // Step 2: First back press triggers direct fallback to root Home
        boolean handledFirst = AndroidBackNavigationHelper.handleBackPress(nav);
        assertTrue("First Back on nested route with no history must be consumed by fallback", handledFirst);
        assertEquals("goBack must not be called", 0, nav.goBackCalls);
        assertEquals("Must execute direct home fallback script",
            AndroidBackNavigationHelper.DIRECT_HOME_FALLBACK_SCRIPT, nav.executedScript);

        // Step 3: Script execution simulates navigation to root Home
        nav.url = "http://localhost/#/";
        nav.executedScript = null;

        // Step 4: Second back press at root Home must NOT be consumed, allowing system exit/background
        boolean handledSecond = AndroidBackNavigationHelper.handleBackPress(nav);
        assertFalse("Second Back at root Home must yield false to permit system exit/background", handledSecond);
        assertEquals("goBack must not be called at top level", 0, nav.goBackCalls);
        assertEquals("No fallback script should execute at top level", null, nav.executedScript);
    }

    @Test
    public void testNestedRouteWithQueryParams() {
        MockNavigator navWithQuery = new MockNavigator("http://localhost/#/set/1000000001?view=detail", false);
        boolean handled = AndroidBackNavigationHelper.handleBackPress(navWithQuery);
        assertTrue("Nested route with query parameters must be recognized as nested and handled", handled);
        assertEquals(AndroidBackNavigationHelper.DIRECT_HOME_FALLBACK_SCRIPT, navWithQuery.executedScript);
    }

    @Test
    public void testNullNavigatorSafelyIgnored() {
        assertFalse(AndroidBackNavigationHelper.handleBackPress((AndroidBackNavigationHelper.WebViewBackNavigator) null));
    }

    @Test
    public void testNullWebViewSafelyIgnored() {
        assertFalse(AndroidBackNavigationHelper.handleBackPress((WebView) null));
    }
}
