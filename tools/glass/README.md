# Liquid glass controls

The [catalog source](https://github.com/martin65536/liquid-glass-webgl/tree/0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80/src/components/liquid-glass)
is pinned to commit 0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80. The catalog subset,
lens maps and DOM adapter use the upstream AGPL-3.0 license. See [LICENSE](LICENSE).

From the repository root with dependencies installed, point CHROME_PATH at Chrome
and pass the path of the pinned checkout to both commands.

```sh
node tools/glass/catalog.mjs /path/to/liquid-glass-webgl
node tools/glass/lenses.mjs /path/to/liquid-glass-webgl
```

The generated files are checked in. Deployment needs neither an upstream checkout
nor a GPU. [The adapter](../../docs/assets/js/glass-motion.js) calls buildButtons,
buildBottomTabs and makeThemeToggleButton. It maps their surfaces, icon, shadows
and tab indicator to native DOM elements. The site owns the labels, layout,
keyboard behavior and actions. Motion uses the upstream critical and underdamped
spring solvers, sampled into Web Animations keyframes.

The second command bakes three displacement maps using WebGL 2, the original
signed distance and circleMap functions, and the tab indicator refraction depth.
During a switch, the browser samples the backdrop through an SVG displacement
filter. Unsupported browsers retain the translucent surface and motion.
No full-screen WebGL renderer or continuous animation loop is loaded.

## Glass rim generator

The standalone generator in rim.html adapts sdRoundedRect and gradSdRoundedRect from
[martin65536/liquid-glass-webgl](https://github.com/martin65536/liquid-glass-webgl/blob/0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80/src/components/liquid-glass/shaders/sdf.ts).
It is distributed with the upstream AGPL-3.0 license in this directory.

Open rim.html in a WebGL 2 browser and save the canvas as docs/assets/img/glass-rim.png.
The transparent texture is 128 px square. The CSS uses a 48 px slice for a 24 CSS px
corner. Regenerate when the shader changes. The deployment build embeds the
texture in site.css so the CDN can relocate the stylesheet.

The website uses this precomputed edge, CSS gradients, localized pointer highlights
and backdrop filters. No WebGL canvas or screen capture runs in the page.
