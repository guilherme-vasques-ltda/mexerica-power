#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>

@interface NSObject (TestDisplay)
- (instancetype)initWithDescriptor:(id)descriptor;
- (instancetype)initWithWidth:(unsigned int)width height:(unsigned int)height refreshRate:(double)rate;
- (CGDirectDisplayID)displayID;
- (BOOL)applySettings:(id)settings;
@end

static CGDisplayModeRef copyRetinaMode(CGDirectDisplayID id, size_t width, size_t height) {
    NSDictionary *options = @{(__bridge NSString *)kCGDisplayShowDuplicateLowResolutionModes: @YES};
    CFArrayRef modes = CGDisplayCopyAllDisplayModes(id, (__bridge CFDictionaryRef)options);
    if (!modes) return NULL;
    CGDisplayModeRef found = NULL;
    for (CFIndex i = 0; i < CFArrayGetCount(modes); i++) {
        CGDisplayModeRef mode = (CGDisplayModeRef)CFArrayGetValueAtIndex(modes, i);
        if (CGDisplayModeGetWidth(mode) == width && CGDisplayModeGetHeight(mode) == height &&
            CGDisplayModeGetPixelWidth(mode) == width * 2 && CGDisplayModeGetPixelHeight(mode) == height * 2) {
            found = (CGDisplayModeRef)CFRetain(mode);
            break;
        }
    }
    CFRelease(modes);
    return found;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2) return 2;
        CGDirectDisplayID original = CGMainDisplayID();
        Class descriptorClass = NSClassFromString(@"CGVirtualDisplayDescriptor");
        Class displayClass = NSClassFromString(@"CGVirtualDisplay");
        Class settingsClass = NSClassFromString(@"CGVirtualDisplaySettings");
        Class modeClass = NSClassFromString(@"CGVirtualDisplayMode");
        if (!descriptorClass || !displayClass || !settingsClass || !modeClass) return 3;
        const unsigned int w = 1440, h = 900;
        NSObject *descriptor = [[descriptorClass alloc] init];
        [descriptor setValue:dispatch_get_main_queue() forKey:@"queue"];
        [descriptor setValue:@"Retina rehearsal" forKey:@"name"];
        [descriptor setValue:@0xf113 forKey:@"vendorID"];
        [descriptor setValue:@0x0f23 forKey:@"productID"];
        [descriptor setValue:@7 forKey:@"serialNum"];
        [descriptor setValue:@(w * 2) forKey:@"maxPixelsWide"];
        [descriptor setValue:@(h * 2) forKey:@"maxPixelsHigh"];
        [descriptor setValue:[NSValue valueWithSize:NSMakeSize(332, 208)] forKey:@"sizeInMillimeters"];
        NSObject *display = [[displayClass alloc] initWithDescriptor:descriptor];
        if (!display) { fprintf(stderr, "virtual display creation failed\n"); return 4; }
        NSObject *settings = [[settingsClass alloc] init];
        [settings setValue:@1 forKey:@"hiDPI"];
        [settings setValue:@[
            [[modeClass alloc] initWithWidth:w * 2 height:h * 2 refreshRate:60],
            [[modeClass alloc] initWithWidth:w height:h refreshRate:60],
        ] forKey:@"modes"];
        if (![display applySettings:settings]) { fprintf(stderr, "virtual modes rejected\n"); return 5; }
        CGDirectDisplayID virtualID = [display displayID];
        CGDisplayModeRef mode = NULL;
        for (int i = 0; i < 40 && !mode; i++) {
            [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.2]];
            mode = copyRetinaMode(virtualID, w, h);
        }
        if (!mode) { fprintf(stderr, "no 2x mode enumerated for the virtual display\n"); return 6; }
        CGDisplayConfigRef config;
        if (CGBeginDisplayConfiguration(&config) != kCGErrorSuccess) return 7;
        if (CGConfigureDisplayWithDisplayMode(config, virtualID, mode, NULL) != kCGErrorSuccess ||
            CGConfigureDisplayOrigin(config, virtualID, 0, 0) != kCGErrorSuccess ||
            CGConfigureDisplayOrigin(config, original, w, 0) != kCGErrorSuccess) {
            CGCancelDisplayConfiguration(config);
            CFRelease(mode);
            return 8;
        }
        CFRelease(mode);
        CGError completed = CGCompleteDisplayConfiguration(config, kCGConfigureForSession);
        if (completed != kCGErrorSuccess) { fprintf(stderr, "session configuration failed: %d\n", completed); return 9; }
        for (int i = 0; i < 40; i++) {
            [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.2]];
            NSScreen *main = NSScreen.screens.firstObject;
            if (NSScreen.screens.count == 2 && main.backingScaleFactor == 2 &&
                [main.deviceDescription[@"NSScreenNumber"] unsignedIntValue] == virtualID) {
                [@"ready" writeToFile:@(argv[1]) atomically:YES encoding:NSUTF8StringEncoding error:NULL];
                while ([display displayID] == virtualID) {
                    [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:2]];
                }
                return 0;
            }
        }
        fprintf(stderr, "virtual display online: %d; AppKit screens: %lu; primary scale: %.1f\n",
                CGDisplayIsOnline(virtualID), (unsigned long)NSScreen.screens.count, NSScreen.screens.firstObject.backingScaleFactor);
        return 10;
    }
}
