#import "AllowedUrlPrefixProtocol.h"
#import "AllowedUrlPrefixMatcher.h"

/**
 * Blocks requests whose URL doesn't match the AllowedUrlPrefixes Info.plist
 * entry. canInitWithRequest: returns YES for the requests to block, so this
 * protocol takes them over and fails them in startLoading.
 *
 * Redirects are covered too: URLSession checks the protocol classes again for
 * every redirect hop, so a redirect to a non-allowed URL is blocked.
 *
 * Fails closed: if the Info.plist entry is missing, every request is blocked.
 */
@implementation AllowedUrlPrefixProtocol

+ (AllowedUrlPrefixMatcher *)matcher
{
  static AllowedUrlPrefixMatcher *matcher;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    id prefixes = [[NSBundle mainBundle].infoDictionary objectForKey:@"AllowedUrlPrefixes"];
    if (![prefixes isKindOfClass:[NSString class]]) {
      NSLog(@"AllowedUrlPrefixes not found in Info.plist. All requests will be blocked.");
      prefixes = nil;
    }
    matcher = [[AllowedUrlPrefixMatcher alloc] initWithCommaSeparatedPrefixes:prefixes];
    for (NSString *invalid in matcher.invalidPrefixes) {
      NSLog(@"Ignoring invalid allowed URL prefix: %@", invalid);
    }
  });
  return matcher;
}

+ (BOOL)canInitWithRequest:(NSURLRequest *)request
{
  return ![[self matcher] isURLAllowed:request.URL];
}

+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (NSCachedURLResponse *)cachedResponse { return nil; }

- (void)startLoading
{
    // For every request, emit "didFailWithError:" with an NSError to reflect the network blocking state.
    // Don't include the full URL: it may contain tokens or other sensitive data.
    id<NSURLProtocolClient> client = [self client];
    NSString *host = self.request.URL.host ?: @"";
    NSError* error = [NSError errorWithDomain:NSURLErrorDomain
      code:kCFURLErrorNotConnectedToInternet // = -1009 = error code when network is down
      userInfo:@{NSLocalizedDescriptionKey:[NSString stringWithFormat:@"URL not allowed: %@", host]}];
    [client URLProtocol:self didFailWithError:error];
}
- (void)stopLoading { }

@end
