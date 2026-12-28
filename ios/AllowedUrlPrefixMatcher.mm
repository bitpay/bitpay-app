#import "AllowedUrlPrefixMatcher.h"

@interface AllowedUrlPrefixRule : NSObject
@property (nonatomic, copy) NSString *scheme;
@property (nonatomic, copy) NSString *host;
@property (nonatomic, assign) NSInteger port;
@property (nonatomic, copy) NSString *path;
@end

@implementation AllowedUrlPrefixRule
@end

static NSInteger AllowedUrlPrefixDefaultPort(NSString *scheme)
{
  return [scheme isEqualToString:@"https"] ? 443 : 80;
}

static BOOL AllowedUrlPrefixPathMatches(NSString *rulePath, NSString *requestPath)
{
  if ([rulePath hasSuffix:@"/"]) {
    return [requestPath hasPrefix:rulePath];
  }
  // "/api" allows "/api" and "/api/..." but not "/apiX".
  return [requestPath isEqualToString:rulePath] ||
         [requestPath hasPrefix:[rulePath stringByAppendingString:@"/"]];
}

// NSURL doesn't remove "." and ".." segments, so "/api/../other" would
// otherwise match the "/api" prefix while the server resolves it to "/other".
static BOOL AllowedUrlPrefixHasDotSegment(NSString *encodedPath)
{
  for (NSString *segment in [encodedPath componentsSeparatedByString:@"/"]) {
    NSString *decoded = [[segment lowercaseString] stringByReplacingOccurrencesOfString:@"%2e"
                                                                             withString:@"."];
    if ([decoded isEqualToString:@"."] || [decoded isEqualToString:@".."]) {
      return YES;
    }
  }
  return NO;
}

static NSString *AllowedUrlPrefixEncodedPath(NSURLComponents *components)
{
  NSString *path = components.percentEncodedPath;
  return path.length > 0 ? path : @"/";
}

@implementation AllowedUrlPrefixMatcher {
  NSArray<AllowedUrlPrefixRule *> *_rules;
}

- (instancetype)initWithCommaSeparatedPrefixes:(NSString *)prefixes
{
  if (self = [super init]) {
    NSMutableArray<AllowedUrlPrefixRule *> *rules = [NSMutableArray array];
    NSMutableArray<NSString *> *invalid = [NSMutableArray array];

    if ([prefixes isKindOfClass:[NSString class]]) {
      for (NSString *raw in [prefixes componentsSeparatedByString:@","]) {
        NSString *prefix = [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (prefix.length == 0) {
          continue;
        }
        AllowedUrlPrefixRule *rule = [AllowedUrlPrefixMatcher ruleFromPrefix:prefix];
        if (rule) {
          [rules addObject:rule];
        } else {
          [invalid addObject:prefix];
        }
      }
    }

    _rules = [rules copy];
    _invalidPrefixes = [invalid copy];
  }
  return self;
}

+ (AllowedUrlPrefixRule *)ruleFromPrefix:(NSString *)prefix
{
  NSURLComponents *components = [NSURLComponents componentsWithString:prefix];
  if (!components) {
    return nil;
  }

  NSString *scheme = components.scheme.lowercaseString;
  NSString *host = components.host.lowercaseString;
  if (!scheme || host.length == 0) {
    return nil;
  }
  if (![scheme isEqualToString:@"https"] && ![scheme isEqualToString:@"http"]) {
    return nil;
  }
  if (components.user || components.password || components.query || components.fragment) {
    return nil;
  }

  NSString *path = AllowedUrlPrefixEncodedPath(components);
  if (AllowedUrlPrefixHasDotSegment(path)) {
    return nil;
  }

  AllowedUrlPrefixRule *rule = [AllowedUrlPrefixRule new];
  rule.scheme = scheme;
  rule.host = host;
  rule.port = components.port ? components.port.integerValue : AllowedUrlPrefixDefaultPort(scheme);
  rule.path = path;
  return rule;
}

- (NSUInteger)ruleCount
{
  return _rules.count;
}

- (BOOL)isURLAllowed:(NSURL *)url
{
  if (!url) {
    return NO;
  }

  NSURLComponents *components = [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:YES];
  NSString *scheme = components.scheme.lowercaseString;
  NSString *host = components.host.lowercaseString;
  if (!scheme || host.length == 0) {
    return NO;
  }
  if (components.user || components.password) {
    return NO;
  }

  NSString *path = AllowedUrlPrefixEncodedPath(components);
  if (AllowedUrlPrefixHasDotSegment(path)) {
    return NO;
  }

  NSInteger port = components.port ? components.port.integerValue : AllowedUrlPrefixDefaultPort(scheme);

  for (AllowedUrlPrefixRule *rule in _rules) {
    if ([rule.scheme isEqualToString:scheme] &&
        [rule.host isEqualToString:host] &&
        rule.port == port &&
        AllowedUrlPrefixPathMatches(rule.path, path)) {
      return YES;
    }
  }
  return NO;
}

@end
