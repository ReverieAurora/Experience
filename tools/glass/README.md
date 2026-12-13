# Glass rim generator

The standalone generator in rim.html adapts sdRoundedRect and gradSdRoundedRect from
[martin65536/liquid-glass-webgl](https://github.com/martin65536/liquid-glass-webgl/blob/0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80/src/components/liquid-glass/shaders/sdf.ts).
It is distributed with the upstream AGPL-3.0 license in this directory.

Open rim.html in a WebGL 2 browser and save the canvas as docs/assets/img/glass-rim.png.
The transparent texture is 128 px square. The CSS uses a 48 px slice for a 24 CSS px
corner. Regenerate when the shader changes. The deployment build embeds the
texture in site.css so the CDN can relocate the stylesheet.

The website uses this precomputed edge, CSS gradients, localized pointer highlights
and backdrop filters. No WebGL canvas or screen capture runs in the page.
