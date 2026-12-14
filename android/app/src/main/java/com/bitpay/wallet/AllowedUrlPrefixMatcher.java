package com.bitpay.wallet;

import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Matches request URLs against the allowed URL prefixes.
 *
 * Prefixes are compared by component (scheme, host, port and path) instead of
 * by raw string, so URLs like "https://allowed.com.evil.com/" or
 * "https://allowed.com@evil.com/" can't match a prefix such as
 * "https://allowed.com". URLs with user info are always rejected.
 *
 * Kept free of Android and OkHttp dependencies so it can be unit tested.
 */
final class AllowedUrlPrefixMatcher {
    private static final class Rule {
        final String scheme;
        final String host;
        final int port;
        final String path;

        Rule(String scheme, String host, int port, String path) {
            this.scheme = scheme;
            this.host = host;
            this.port = port;
            this.path = path;
        }
    }

    private final List<Rule> rules;
    private final List<String> invalidPrefixes;

    AllowedUrlPrefixMatcher(String commaSeparatedPrefixes) {
        List<Rule> parsedRules = new ArrayList<>();
        List<String> invalid = new ArrayList<>();

        if (commaSeparatedPrefixes != null) {
            for (String raw : commaSeparatedPrefixes.split(",")) {
                String prefix = raw.trim();
                if (prefix.isEmpty()) {
                    continue;
                }
                Rule rule = parseRule(prefix);
                if (rule == null) {
                    invalid.add(prefix);
                } else {
                    parsedRules.add(rule);
                }
            }
        }

        this.rules = Collections.unmodifiableList(parsedRules);
        this.invalidPrefixes = Collections.unmodifiableList(invalid);
    }

    List<String> getInvalidPrefixes() {
        return invalidPrefixes;
    }

    int getRuleCount() {
        return rules.size();
    }

    /**
     * @param scheme      request scheme, e.g. "https"
     * @param host        request host (OkHttp already lowercases it)
     * @param port        effective port (OkHttp resolves default ports)
     * @param encodedPath encoded path, always starting with "/"
     * @param hasUserInfo whether the URL has a username or password
     */
    boolean isAllowed(String scheme, String host, int port, String encodedPath, boolean hasUserInfo) {
        if (hasUserInfo || scheme == null || host == null || encodedPath == null) {
            return false;
        }

        String normalizedScheme = scheme.toLowerCase(Locale.ROOT);
        String normalizedHost = host.toLowerCase(Locale.ROOT);

        for (Rule rule : rules) {
            if (rule.scheme.equals(normalizedScheme)
                && rule.host.equals(normalizedHost)
                && rule.port == port
                && pathMatches(rule.path, encodedPath)) {
                return true;
            }
        }
        return false;
    }

    static boolean pathMatches(String rulePath, String requestPath) {
        if (rulePath.endsWith("/")) {
            return requestPath.startsWith(rulePath);
        }
        // "/api" allows "/api" and "/api/..." but not "/apiX".
        return requestPath.equals(rulePath) || requestPath.startsWith(rulePath + "/");
    }

    private static Rule parseRule(String prefix) {
        try {
            URI uri = new URI(prefix);
            String scheme = uri.getScheme();
            String host = uri.getHost();

            if (scheme == null || host == null || host.isEmpty()) {
                return null;
            }
            if (uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) {
                return null;
            }

            scheme = scheme.toLowerCase(Locale.ROOT);
            if (!scheme.equals("https") && !scheme.equals("http")) {
                return null;
            }

            int port = uri.getPort() != -1 ? uri.getPort() : defaultPort(scheme);
            String path = uri.getRawPath();
            if (path == null || path.isEmpty()) {
                path = "/";
            }

            return new Rule(scheme, host.toLowerCase(Locale.ROOT), port, path);
        } catch (Exception ex) {
            return null;
        }
    }

    private static int defaultPort(String scheme) {
        return scheme.equals("https") ? 443 : 80;
    }
}
