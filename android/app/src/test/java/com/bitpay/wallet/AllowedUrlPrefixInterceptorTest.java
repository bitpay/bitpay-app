package com.bitpay.wallet;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import okhttp3.HttpUrl;
import org.junit.Test;

public class AllowedUrlPrefixInterceptorTest {
    private final AllowedUrlPrefixMatcher matcher = new AllowedUrlPrefixMatcher(String.join(",",
        "https://bitpay.com/",
        "https://api.bitcore.io/api",
        "https://api.etherscan.io/v2/api"));

    private boolean allowed(String url) {
        return AllowedUrlPrefixInterceptor.isAllowed(matcher, HttpUrl.get(url));
    }

    @Test
    public void allowsUrlsMatchingAPrefix() {
        assertTrue(allowed("https://bitpay.com/api/v2/invoices"));
        assertTrue(allowed("https://BITPAY.com:443/"));
        assertTrue(allowed("https://api.bitcore.io/api/BTC/mainnet/block/tip"));
        assertTrue(allowed("https://api.etherscan.io/v2/api?chainid=1&module=account"));
    }

    @Test
    public void matchesThePathAfterOkHttpResolvesDotSegments() {
        assertFalse(allowed("https://api.bitcore.io/api/../other"));
        assertFalse(allowed("https://api.bitcore.io/api/%2e%2e/other"));
        assertFalse(allowed("https://api.bitcore.io/api/%2E%2E/other"));
        assertFalse(allowed("https://api.bitcore.io/api/.%2e/other"));
        assertFalse(allowed("https://api.bitcore.io/api\\..\\other"));
        assertFalse(allowed("https://api.bitcore.io/api/BTC/../../other"));
        assertTrue(allowed("https://api.bitcore.io/api/./BTC"));
        assertTrue(allowed("https://api.bitcore.io/other/../api/BTC"));
    }

    @Test
    public void blocksOtherHostsSchemesPortsAndUserInfo() {
        assertFalse(allowed("https://bitpay.com.example.com/"));
        assertFalse(allowed("https://bitpay.com@example.com/"));
        assertFalse(allowed("https://user:pass@bitpay.com/"));
        assertFalse(allowed("http://bitpay.com/"));
        assertFalse(allowed("https://bitpay.com:8443/"));
    }

    @Test
    public void matchesIpv6Hosts() {
        AllowedUrlPrefixMatcher ipv6 = new AllowedUrlPrefixMatcher("http://[::1]:3232/bws/api");
        assertTrue(AllowedUrlPrefixInterceptor.isAllowed(ipv6, HttpUrl.get("http://[::1]:3232/bws/api/v1")));
        assertFalse(AllowedUrlPrefixInterceptor.isAllowed(ipv6, HttpUrl.get("http://[::1]:3233/bws/api")));
        assertFalse(AllowedUrlPrefixInterceptor.isAllowed(ipv6, HttpUrl.get("http://[::2]:3232/bws/api")));
    }
}
