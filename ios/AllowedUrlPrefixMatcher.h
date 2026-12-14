#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * Matches request URLs against the allowed URL prefixes.
 *
 * Prefixes are compared by component (scheme, host, port and path) instead of
 * by raw string, so URLs like "https://allowed.com.evil.com/" or
 * "https://allowed.com@evil.com/" can't match a prefix such as
 * "https://allowed.com". URLs with user info or dot segments in the path are
 * always rejected.
 *
 * Only depends on Foundation, so it can be tested on its own. Mirrors
 * android/app/src/main/java/com/bitpay/wallet/AllowedUrlPrefixMatcher.java.
 */
@interface AllowedUrlPrefixMatcher : NSObject

- (instancetype)initWithCommaSeparatedPrefixes:(nullable NSString *)prefixes NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

@property (nonatomic, readonly) NSUInteger ruleCount;
@property (nonatomic, readonly, copy) NSArray<NSString *> *invalidPrefixes;

- (BOOL)isURLAllowed:(nullable NSURL *)url;

@end

NS_ASSUME_NONNULL_END
