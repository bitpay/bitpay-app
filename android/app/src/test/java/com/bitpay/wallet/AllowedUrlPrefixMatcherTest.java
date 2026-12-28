package com.bitpay.wallet;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AllowedUrlPrefixMatcherTest {
    private static final String PREFIXES = String.join(",",
        "https://bitpay.com/",
        "https://sandbox.test-simplexcc.com",
        "https://api.bitcore.io/api",
        "https://api.etherscan.io/v2/api",
        "http://localhost:8081");

    private final AllowedUrlPrefixMatcher matcher = new AllowedUrlPrefixMatcher(PREFIXES);

    private boolean allowed(String scheme, String host, int port, String path) {
        return matcher.isAllowed(scheme, host, port, path, false);
    }

    @Test
    public void allowsUrlsMatchingAPrefix() {
        assertTrue(allowed("https", "bitpay.com", 443, "/api/v2/invoices"));
        assertTrue(allowed("https", "sandbox.test-simplexcc.com", 443, "/"));
        assertTrue(allowed("https", "api.bitcore.io", 443, "/api/BTC/mainnet/fee/2"));
        assertTrue(allowed("https", "api.etherscan.io", 443, "/v2/api"));
        assertTrue(allowed("http", "localhost", 8081, "/index.bundle"));
    }

    @Test
    public void blocksUrlsNotInTheList() {
        assertFalse(allowed("https", "example.com", 443, "/"));
        assertFalse(allowed("https", "evil.com", 443, "/bitpay.com/"));
    }

    @Test
    public void blocksHostsThatOnlyShareAPrefixString() {
        // Previously allowed by String.startsWith("https://sandbox.test-simplexcc.com").
        assertFalse(allowed("https", "sandbox.test-simplexcc.com.evil.com", 443, "/"));
        assertFalse(allowed("https", "bitpay.com.evil.com", 443, "/"));
        assertFalse(allowed("https", "evilbitpay.com", 443, "/"));
    }

    @Test
    public void blocksUrlsWithUserInfo() {
        // "https://sandbox.test-simplexcc.com@evil.com/" has host evil.com, and
        // a URL with user info is never allowed even if the host matches.
        assertFalse(matcher.isAllowed("https", "evil.com", 443, "/", true));
        assertFalse(matcher.isAllowed("https", "bitpay.com", 443, "/", true));
    }

    @Test
    public void blocksDifferentSchemeOrPort() {
        assertFalse(allowed("http", "bitpay.com", 80, "/"));
        assertFalse(allowed("https", "bitpay.com", 8443, "/"));
        assertFalse(allowed("http", "localhost", 8082, "/"));
    }

    @Test
    public void matchesPathPrefixesOnSegmentBoundaries() {
        assertFalse(allowed("https", "api.bitcore.io", 443, "/apiX"));
        assertFalse(allowed("https", "api.bitcore.io", 443, "/"));
        assertFalse(allowed("https", "api.etherscan.io", 443, "/v2/apis"));
    }

    @Test
    public void comparesSchemeAndHostCaseInsensitively() {
        assertTrue(allowed("HTTPS", "BitPay.com", 443, "/"));
    }

    @Test
    public void failsClosedWhenThereAreNoPrefixes() {
        AllowedUrlPrefixMatcher empty = new AllowedUrlPrefixMatcher(null);
        assertFalse(empty.isAllowed("https", "bitpay.com", 443, "/", false));

        AllowedUrlPrefixMatcher placeholder = new AllowedUrlPrefixMatcher("ALLOWED-URL-PREFIXES-REPLACE-ME");
        assertEquals(0, placeholder.getRuleCount());
        assertFalse(placeholder.isAllowed("https", "bitpay.com", 443, "/", false));
    }

    @Test
    public void ignoresInvalidPrefixes() {
        AllowedUrlPrefixMatcher m = new AllowedUrlPrefixMatcher(
            " , ftp://bitpay.com/,https://user@bitpay.com/,https://bitpay.com/?a=1,not a url,https://bws.bitpay.com/ ");
        assertEquals(1, m.getRuleCount());
        assertEquals(4, m.getInvalidPrefixes().size());
        assertTrue(m.isAllowed("https", "bws.bitpay.com", 443, "/bws/api/v1", false));
    }
}
