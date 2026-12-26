#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

static float hash21(float2 p) { p = fract(p * float2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
static float noise21(float2 p) {
    float2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + float2(1, 0)), f.x), mix(hash21(i + float2(0, 1)), hash21(i + float2(1, 1)), f.x), f.y);
}
static float fbm(float2 p) { float v = 0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise21(p); p *= 2.03; a *= 0.5; } return v; }

/// Sun through a window with leaves outside, falling across the table.
[[ stitchable ]] half4 windowLight(float2 position, half4 color, float2 size, float time, float2 tilt) {
    float2 uv = position / size.y;
    float2 p = float2(uv.x * 0.86 + uv.y * 0.5, uv.y * 0.86 - uv.x * 0.5) + tilt * 0.04;
    float pane = smoothstep(0.04, 0.10, abs(fract(p.x * 2.1) - 0.5)) * smoothstep(0.03, 0.09, abs(fract(p.y * 1.25 + 0.2) - 0.5));
    float leaves = smoothstep(0.34, 0.72, fbm(uv * 5.0 + float2(sin(time * 0.35) * 0.25, time * 0.04)));
    float sun = pane * (0.45 + 0.55 * leaves);
    float fall = 1.0 - smoothstep(0.1, 1.25, distance(uv, float2(0.05, 0.05)));
    half3 lit = color.rgb + half3(1.0, 0.90, 0.72) * half(sun * fall * 0.30);
    lit *= half(0.93 + 0.07 * sun);
    lit += half((hash21(position + fract(time)) - 0.5) * 0.022);
    return half4(lit, color.a);
}

/// Steam lifting off hot food.
[[ stitchable ]] half4 steam(float2 position, half4 color, float2 size, float time) {
    float2 uv = position / size;
    float rise = 1.0 - uv.y;
    float2 q = float2(uv.x * 3.2 + fbm(float2(uv.x * 2.0, uv.y * 2.0 + time * 0.18)) * 1.6, uv.y * 2.4 + time * 0.42);
    float wisp = smoothstep(0.48, 0.86, fbm(q));
    float shape = smoothstep(0.0, 0.3, uv.x) * smoothstep(1.0, 0.7, uv.x) * smoothstep(0.0, 0.45, uv.y) * smoothstep(1.0, 0.72, uv.y);
    float a = wisp * shape * (0.5 - rise * 0.15);
    return half4(half3(a), half(a));
}
