#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface AllowedUrlPrefixMatcher : NSObject

- (instancetype)initWithCommaSeparatedPrefixes:(nullable NSString *)prefixes NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

@property (nonatomic, readonly) NSUInteger ruleCount;
@property (nonatomic, readonly, copy) NSArray<NSString *> *invalidPrefixes;

- (BOOL)isURLAllowed:(nullable NSURL *)url;

@end

NS_ASSUME_NONNULL_END
