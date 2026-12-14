package com.bitpay.wallet;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.util.Log;
import java.io.IOException;
import okhttp3.HttpUrl;
import okhttp3.Interceptor;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Blocks requests whose URL doesn't match the AllowedUrlPrefixes meta-data.
 *
 * Register it both as an application interceptor and as a network
 * interceptor: network interceptors run on every redirect hop, so a redirect
 * from an allowed host to a non-allowed one is blocked too.
 *
 * Fails closed: if the meta-data is missing or can't be read, every request
 * is blocked.
 */
public class AllowedUrlPrefixInterceptor implements Interceptor {
    private static final String TAG = "AllowedUrlPrefixInterceptor";
    private final AllowedUrlPrefixMatcher matcher;

    AllowedUrlPrefixInterceptor(Context context) {
        this.matcher = new AllowedUrlPrefixMatcher(readAllowedUrlPrefixes(context));

        for (String invalid : matcher.getInvalidPrefixes()) {
            Log.w(TAG, "Ignoring invalid allowed URL prefix: " + invalid);
        }
    }

    private static String readAllowedUrlPrefixes(Context context) {
        try {
            ApplicationInfo ai = context.getPackageManager()
                .getApplicationInfo(context.getPackageName(), PackageManager.GET_META_DATA);
            if (ai.metaData == null) {
                Log.w(TAG, "AllowedUrlPrefixes meta-data not found. All requests will be blocked.");
                return null;
            }
            return ai.metaData.getString("AllowedUrlPrefixes");
        } catch (Exception ex) {
            Log.w(TAG, "Could not read allowed URL prefixes. All requests will be blocked.", ex);
            return null;
        }
    }

    static boolean isAllowed(AllowedUrlPrefixMatcher matcher, HttpUrl url) {
        boolean hasUserInfo = !url.encodedUsername().isEmpty() || !url.encodedPassword().isEmpty();
        return matcher.isAllowed(url.scheme(), url.host(), url.port(), url.encodedPath(), hasUserInfo);
    }

    @Override
    public Response intercept(Chain chain) throws IOException {
        Request request = chain.request();
        HttpUrl url = request.url();

        if (!isAllowed(matcher, url)) {
            // Don't include the full URL: it may contain tokens or other sensitive data.
            throw new IOException("URL not allowed: " + url.host());
        }

        return chain.proceed(request);
    }
}
