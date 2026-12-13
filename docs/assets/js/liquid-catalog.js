// SPDX-License-Identifier: AGPL-3.0
// Bundled subset of https://github.com/martin65536/liquid-glass-webgl/tree/0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80
// Generated with tools/glass/catalog.mjs. License: ./liquid-catalog.LICENSE.txt

// catalog/constants.ts
var BUTTON_HEIGHT = 48, BUTTON_HORIZONTAL_PADDING = 16, TEXT_FONT_SIZE_PX = 15;
var FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', GLASS_PARAMS = {
  refractionHeight: 12,
  refractionAmount: -24,
  depthEffect: !1,
  chromaticAberration: !1,
  blurRadius: 2,
  saturation: 1.5,
  brightness: 0,
  contrast: 1
}, DEFAULT_HIGHLIGHT = {
  mode: 0,
  color: [1, 1, 1],
  angle: 45 * Math.PI / 180,
  falloff: 1,
  alpha: 0.5,
  // faithful to HighlightStyle.Default: color = White.copy(alpha = 0.5f)
  widthDp: 0.5
}, DEFAULT_SHADOW = {
  radius: 24,
  alpha: 0.1,
  offsetX: 0,
  offsetY: 24 / 6 * 1,
  color: [0, 0, 0]
};
var FLIGHT_ICON_PATH = "M400 552 L147 653 q-24 10 -45.5 -4.5 T80 608 v-22 q0 -12 5.5 -23 t15.5 -18 l299 -209 v-176 q0 -33 23.5 -56.5 T480 80 q33 0 56.5 23.5 T560 160 v176 l299 209 q10 7 15.5 18 t5.5 23 v22 q0 26 -21.5 40.5 T813 653 L560 552 v144 l103 72 q8 6 12.5 14.5 T680 801 v24 q0 20 -16.5 32.5 T627 864 l-147 -44 l-147 44 q-20 6 -36.5 -6.5 T280 825 v-24 q0 -10 4.5 -18.5 T297 768 l103 -72 v-144 Z";

// catalog/palettes.ts
var LIGHT_PALETTE = {
  homeContentColor: [0, 0, 0, 1],
  homeSubtitleColor: [0 / 255, 136 / 255, 255 / 255, 1],
  homeTextHalo: "dark",
  toggleAccent: [52 / 255, 199 / 255, 89 / 255],
  toggleTrackOff: [120 / 255, 120 / 255, 120 / 255, 0.2],
  toggleCardBg: [1, 1, 1, 1],
  sliderAccent: [0 / 255, 136 / 255, 255 / 255],
  sliderTrackOff: [120 / 255, 120 / 255, 120 / 255, 0.2],
  sliderCardBg: [1, 1, 1, 1],
  tabsContentColor: [0, 0, 0, 1],
  tabsAccent: [0 / 255, 136 / 255, 255 / 255],
  tabsContainer: [250 / 255, 250 / 255, 250 / 255, 0.4],
  tabsTextHalo: "dark",
  dialogContentColor: [0, 0, 0, 1],
  dialogAccent: [0 / 255, 136 / 255, 255 / 255, 1],
  dialogContainer: [250 / 255, 250 / 255, 250 / 255, 0.6],
  dialogDim: [41 / 255, 41 / 255, 58 / 255, 0.23],
  dialogBlurRadius: 16,
  dialogBrightness: 0.2,
  magnifierContentColor: [0, 0, 0, 1],
  magnifierAccent: [0 / 255, 136 / 255, 255 / 255, 1],
  magnifierCardBg: [1, 1, 1, 0.9],
  controlCenterAccent: [0 / 255, 136 / 255, 255 / 255, 1],
  progressiveContentColor: [0, 0, 0, 1],
  progressiveTint: [1, 1, 1, 1],
  progressiveTextHalo: "dark",
  adaptiveContentColor: [0, 0, 0, 1],
  backIconColor: [0, 0, 0, 1],
  buttonSurface: [1, 1, 1, 0.3]
}, DARK_PALETTE = {
  homeContentColor: [1, 1, 1, 1],
  homeSubtitleColor: [0 / 255, 136 / 255, 255 / 255, 1],
  homeTextHalo: "light",
  toggleAccent: [48 / 255, 209 / 255, 88 / 255],
  toggleTrackOff: [120 / 255, 120 / 255, 128 / 255, 0.36],
  toggleCardBg: [18 / 255, 18 / 255, 18 / 255, 1],
  sliderAccent: [0 / 255, 145 / 255, 255 / 255],
  sliderTrackOff: [120 / 255, 120 / 255, 128 / 255, 0.36],
  sliderCardBg: [18 / 255, 18 / 255, 18 / 255, 1],
  tabsContentColor: [1, 1, 1, 1],
  tabsAccent: [0 / 255, 145 / 255, 255 / 255],
  tabsContainer: [18 / 255, 18 / 255, 18 / 255, 0.4],
  tabsTextHalo: "light",
  dialogContentColor: [1, 1, 1, 1],
  dialogAccent: [0 / 255, 145 / 255, 255 / 255, 1],
  dialogContainer: [18 / 255, 18 / 255, 18 / 255, 0.4],
  dialogDim: [18 / 255, 18 / 255, 18 / 255, 0.56],
  dialogBlurRadius: 8,
  dialogBrightness: 0,
  magnifierContentColor: [1, 1, 1, 1],
  magnifierAccent: [0 / 255, 145 / 255, 255 / 255, 1],
  magnifierCardBg: [18 / 255, 18 / 255, 18 / 255, 0.9],
  controlCenterAccent: [0 / 255, 145 / 255, 255 / 255, 1],
  progressiveContentColor: [1, 1, 1, 1],
  progressiveTint: [128 / 255, 128 / 255, 128 / 255, 1],
  progressiveTextHalo: "light",
  adaptiveContentColor: [1, 1, 1, 1],
  backIconColor: [1, 1, 1, 1],
  buttonSurface: [18 / 255, 18 / 255, 18 / 255, 0.4]
};
function getPalette(isLightTheme) {
  return isLightTheme ? LIGHT_PALETTE : DARK_PALETTE;
}
var TOGGLE_ACCENT = LIGHT_PALETTE.toggleAccent, TOGGLE_TRACK = LIGHT_PALETTE.toggleTrackOff, SLIDER_ACCENT = LIGHT_PALETTE.sliderAccent, SLIDER_TRACK = LIGHT_PALETTE.sliderTrackOff, DIALOG_CONTAINER = LIGHT_PALETTE.dialogContainer, DIALOG_ACCENT = LIGHT_PALETTE.dialogAccent, DIALOG_DIM = LIGHT_PALETTE.dialogDim;

// catalog/text-utils.ts
var _measureCtx = null;
function measureTextWidth(text, fontPx, weight = 400) {
  return typeof document < "u" && (_measureCtx || (_measureCtx = document.createElement("canvas").getContext("2d")), _measureCtx) ? (_measureCtx.font = `${weight} ${fontPx}px ${FONT_FAMILY}`, _measureCtx.measureText(text).width) : text.length * fontPx * 0.55;
}

// catalog/types.ts
var draggingGroups = /* @__PURE__ */ new Set();

// catalog/helpers-drag.ts
var dragStates = /* @__PURE__ */ new Map();
function makeTabDragInteractions(groupId, tabWidth, tabsCount, onSelect, rendererRef) {
  dragStates.has(groupId) || dragStates.set(groupId, { fraction: 0, x: 0, didDrag: !1 });
  let ds = dragStates.get(groupId);
  return {
    onTap: () => {
    },
    onDragStart: (pos) => {
      let r = rendererRef?.current;
      r && (draggingGroups.add(groupId), ds.fraction = r.getTabTarget(groupId), ds.x = pos.x, ds.didDrag = !1, r.beginTabDrag(groupId, ds.fraction, tabsCount));
    },
    onDrag: (pos) => {
      let r = rendererRef?.current;
      r && (Math.abs(pos.x - ds.x) > 3 && (ds.didDrag = !0), r.dragTab(groupId, ds.fraction, pos.x, ds.x, tabWidth, tabsCount));
    },
    onDragEnd: () => {
      let r = rendererRef?.current;
      if (!r) return;
      let finalIndex = r.endTabDrag(groupId, tabsCount);
      ds.didDrag && onSelect(finalIndex), draggingGroups.delete(groupId);
    }
  };
}

// catalog/helpers-elements.ts
function makeButton(id, rect, spec, scroll = !0) {
  return {
    id,
    kind: "button",
    rect,
    ...GLASS_PARAMS,
    cornerRadius: rect.h / 2,
    tintColor: spec.tintColor,
    surfaceColor: spec.surfaceColor,
    highlight: { ...DEFAULT_HIGHLIGHT },
    outerShadow: { ...DEFAULT_SHADOW },
    label: spec.label,
    labelColor: spec.labelColor,
    labelFontSizePx: spec.labelFontSizePx,
    showChevron: !1,
    isInteractive: !0,
    scroll,
    // Buttons use the NON-independent backdrop path so they pick up the
    // separable 2-pass Gaussian blur (useSeparableBlur, set globally in
    // catalog/index.ts). On solid-background pages `independent` is forced
    // false anyway (backgroundColor is set), so this only changes wallpaper
    // pages: there, buttons now sample the scene FBO (curTex) instead of the
    // raw wallpaper. Enable the `isolateBackdrop` quick-toggle to make them
    // sample the wallpaper snapshot (bgOnlyTex) instead — faithful to the
    // original LayerBackdrop, with separableBlur quality.
    independentBackdrop: !1,
    // Mark as LayerBackdrop-eligible: when the renderer's directBackdropSample
    // toggle is ON (default), computeElementTransform treats this button as
    // independent (sampling the clean wallpaper) — matching the original
    // Android source where buttons use LayerBackdrop via RenderEffect. This
    // gives elFbo cache HIT every frame on static pages (no backdrop_overlap).
    directBackdropSample: !0
  };
}
function makeText(id, rect, text, opts = {}, scroll = !0) {
  return {
    id,
    kind: "text",
    rect,
    cornerRadius: 0,
    refractionHeight: 0,
    refractionAmount: 0,
    depthEffect: !1,
    chromaticAberration: !1,
    blurRadius: 0,
    saturation: 1,
    brightness: 0,
    contrast: 1,
    tintColor: [0, 0, 0, 0],
    surfaceColor: [0, 0, 0, 0],
    highlight: null,
    outerShadow: null,
    label: "",
    labelColor: [0, 0, 0, 1],
    showChevron: !1,
    isInteractive: !1,
    pressTintColor: opts.pressTintColor,
    scroll,
    text: {
      content: text,
      color: opts.color ?? [0, 0, 0, 1],
      fontSizePx: opts.fontSizePx ?? TEXT_FONT_SIZE_PX,
      fontWeight: opts.fontWeight ?? 400,
      align: opts.align ?? "left",
      wrap: opts.wrap ?? !1,
      paddingPx: opts.paddingPx ?? 16,
      valign: opts.valign,
      maxLines: opts.maxLines,
      halo: opts.halo ?? "auto",
      icon: opts.icon
    }
  };
}
function makeGlassShape(id, rect, opts = {}, scroll = !0) {
  return {
    id,
    kind: "glass-shape",
    rect,
    cornerRadius: opts.cornerRadius ?? rect.h / 2,
    refractionHeight: opts.refractionHeight ?? 12,
    refractionAmount: opts.refractionAmount ?? -24,
    depthEffect: opts.depthEffect ?? !1,
    chromaticAberration: opts.chromaticAberration ?? !1,
    blurRadius: opts.blurRadius ?? 2,
    saturation: opts.saturation ?? 1.5,
    brightness: opts.brightness ?? 0,
    contrast: opts.contrast ?? 1,
    tintColor: [0, 0, 0, 0],
    surfaceColor: opts.surfaceColor ?? [0, 0, 0, 0],
    highlight: opts.highlight !== void 0 ? opts.highlight : { ...DEFAULT_HIGHLIGHT },
    outerShadow: opts.outerShadow !== void 0 ? opts.outerShadow : { ...DEFAULT_SHADOW },
    // faithful to drawBackdrop default: shadow = Shadow.Default
    label: "",
    labelColor: [0, 0, 0, 1],
    showChevron: !1,
    isInteractive: !1,
    scroll,
    innerShadow: opts.innerShadow ?? null,
    // Most glass-shapes sample the wallpaper directly (matching the original's
    // LayerBackdrop). Ignored on solid-background pages (Home/Settings/About).
    // Override to false for elements that need the scene FBO (tab indicator,
    // dialog card, magnifier, etc.).
    independentBackdrop: !0
  };
}

// catalog/helpers-buttons.ts
var ARROW_BACK_ICON_PATH = "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z", SUN_ICON_PATH = "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-5a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0V3a1 1 0 0 1 1-1zm0 17a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0v-2a1 1 0 0 1 1-1zM4.22 4.22a1 1 0 0 1 1.41 0l1.42 1.42a1 1 0 1 1-1.42 1.41L4.22 5.63a1 1 0 0 1 0-1.41zm12.73 12.73a1 1 0 0 1 1.41 0l1.42 1.42a1 1 0 1 1-1.42 1.41l-1.41-1.42a1 1 0 0 1 0-1.41zM2 12a1 1 0 0 1 1-1h2a1 1 0 1 1 0 2H3a1 1 0 0 1-1-1zm17 0a1 1 0 0 1 1-1h2a1 1 0 1 1 0 2h-2a1 1 0 0 1-1-1zM4.22 19.78a1 1 0 0 1 0-1.41l1.42-1.42a1 1 0 1 1 1.41 1.42l-1.41 1.41a1 1 0 0 1-1.42 0zM16.95 7.05a1 1 0 0 1 0-1.41l1.42-1.42a1 1 0 1 1 1.41 1.42l-1.41 1.41a1 1 0 0 1-1.42 0z", MOON_ICON_PATH = "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z";
function makeBackButton(onBack, palette, scroll = !1) {
  let size = 56, iconSize = 32;
  return {
    element: {
      id: "__back__",
      kind: "button",
      rect: { x: 16, y: 16, w: size, h: size },
      ...GLASS_PARAMS,
      cornerRadius: size / 2,
      // circular
      tintColor: [0, 0, 0, 0],
      surfaceColor: palette.buttonSurface,
      // Use the separable-blur backdrop path (see makeButton). The previous
      // independentBackdrop=true was for elFbo caching, but `cacheable` no
      // longer depends on `independent` (see methods-render-glass.ts), so this
      // is safe. Non-independent buttons still cache-hit when idle; they miss
      // on backdrop_overlap (scroll / overlapping element changes), same as
      // the dialog card and bottom-tab container.
      independentBackdrop: !1,
      // LayerBackdrop-eligible (see makeButton): when directBackdropSample is
      // ON (default), samples the clean wallpaper — original LayerBackdrop
      // behavior, elFbo cache HIT every frame on static pages.
      directBackdropSample: !0,
      highlight: null,
      // no edge highlight on the back button
      outerShadow: { ...DEFAULT_SHADOW },
      // faithful to drawBackdrop default: Shadow.Default
      label: "",
      // no text label — icon replaces it
      labelColor: palette.backIconColor,
      showChevron: !1,
      isInteractive: !0,
      scroll,
      icon: {
        path: ARROW_BACK_ICON_PATH,
        size: iconSize,
        color: palette.backIconColor
      }
    },
    interaction: { onTap: () => onBack() }
  };
}
function makeThemeToggleButton(onToggleTheme, palette, isLightTheme, canvasW, scroll = !1) {
  let size = 56, iconSize = 32;
  return {
    element: {
      id: "__theme__",
      kind: "button",
      rect: { x: canvasW - 16 - size, y: 16, w: size, h: size },
      ...GLASS_PARAMS,
      cornerRadius: size / 2,
      // circular
      tintColor: [0, 0, 0, 0],
      surfaceColor: palette.buttonSurface,
      // Use the separable-blur backdrop path (see makeButton / makeBackButton).
      independentBackdrop: !1,
      // LayerBackdrop-eligible (see makeButton): when directBackdropSample is
      // ON (default), samples the clean wallpaper.
      directBackdropSample: !0,
      highlight: null,
      // no edge highlight (matches back button)
      outerShadow: { ...DEFAULT_SHADOW },
      // faithful to drawBackdrop default: Shadow.Default
      label: "",
      labelColor: palette.backIconColor,
      showChevron: !1,
      isInteractive: !0,
      scroll,
      icon: {
        // Sun in dark mode (click → light); moon in light mode (click → dark).
        path: isLightTheme ? MOON_ICON_PATH : SUN_ICON_PATH,
        size: iconSize,
        color: palette.backIconColor
      }
    },
    interaction: { onTap: () => onToggleTheme() }
  };
}

// catalog/helpers-layout.ts
function applyVerticalCenter(elements, contentTop, contentHeight, H) {
  let contentSize = contentHeight - contentTop;
  if (contentSize >= H) return contentHeight;
  let yOffset = Math.max(0, (H - contentSize) / 2 - contentTop);
  if (yOffset <= 0) return contentHeight;
  for (let el of elements)
    el.id === "__back__" || el.id === "__theme__" || el.scroll === !1 && el.id !== "__pickimage__" || (el.rect = { ...el.rect, y: el.rect.y + yOffset }, el.hitRect && (el.hitRect = { ...el.hitRect, y: el.hitRect.y + yOffset }), el.isToggleKnob && el.isToggleKnob.trackOriginalY != null && (el.isToggleKnob.trackOriginalY += yOffset), el.isBottomTabIndicator && el.isBottomTabIndicator.containerRect && (el.isBottomTabIndicator.containerRect = {
      ...el.isBottomTabIndicator.containerRect,
      y: el.isBottomTabIndicator.containerRect.y + yOffset
    }), el.isBottomTabContent && el.isBottomTabContent.containerCenterY != null && (el.isBottomTabContent.containerCenterY += yOffset), el.isBottomTabIndicator && el.isBottomTabIndicator.containerCenterY != null && (el.isBottomTabIndicator.containerCenterY += yOffset), el.isBottomTabIndicator && el.isBottomTabIndicator.tabContentRects && (el.isBottomTabIndicator.tabContentRects = el.isBottomTabIndicator.tabContentRects.map((r) => ({
      ...r,
      y: r.y + yOffset
    }))));
  return contentHeight + yOffset;
}

// catalog/build-buttons.ts
function buildButtons(W, H, onBack, state, palette) {
  let elements = [], interactions = {}, back = makeBackButton(onBack, palette);
  elements.push(back.element), interactions[back.element.id] = back.interaction;
  let specs = [
    {
      id: "btn-transparent",
      label: "Transparent Liquid Button",
      tintColor: [0, 0, 0, 0],
      surfaceColor: [0, 0, 0, 0],
      labelColor: [0, 0, 0, 1]
    },
    {
      id: "btn-surface",
      label: "Surface Liquid Button",
      tintColor: [0, 0, 0, 0],
      surfaceColor: [1, 1, 1, 0.3],
      labelColor: [0, 0, 0, 1]
    },
    {
      id: "btn-tinted-blue",
      label: "Tinted Liquid Button",
      tintColor: [0 / 255, 136 / 255, 255 / 255, 1],
      surfaceColor: [0, 0, 0, 0],
      labelColor: [1, 1, 1, 1]
    },
    {
      id: "btn-tinted-orange",
      label: "Tinted Liquid Button",
      tintColor: [255 / 255, 141 / 255, 40 / 255, 1],
      surfaceColor: [0, 0, 0, 0],
      labelColor: [1, 1, 1, 1]
    }
  ], spacing = 16, cursorY = 0;
  for (let spec of specs) {
    let textW = measureTextWidth(spec.label, TEXT_FONT_SIZE_PX), w = Math.ceil(textW + 2 * BUTTON_HORIZONTAL_PADDING), x = (W - w) / 2, btn = makeButton(spec.id, { x, y: cursorY, w, h: BUTTON_HEIGHT }, spec);
    state.capsuleShape && (btn.useContinuousSdf = !0), elements.push(btn), cursorY += BUTTON_HEIGHT + spacing;
  }
  let contentHeight = cursorY - spacing, finalHeight = applyVerticalCenter(elements, 0, contentHeight, H);
  return { elements, interactions, contentHeight: finalHeight };
}

// catalog/build-bottom-tabs.ts
function buildBottomTabs(W, H, onBack, state, setState, rendererRef = null, palette = LIGHT_PALETTE) {
  let elements = [], interactions = {}, back = makeBackButton(onBack, palette);
  elements.push(back.element), interactions[back.element.id] = back.interaction;
  let TABS_PAD = 36, TABS_W = W - 2 * TABS_PAD, iconColor = palette.tabsContentColor, containerColor = palette.tabsContainer, accentT = palette.tabsAccent, CONTAINER_H = 64, GLASS_H = 56, GLASS_PAD = 4, containerX = TABS_PAD, containerW = TABS_W, containerR = CONTAINER_H / 2, glassX = TABS_PAD + GLASS_PAD, glassW = TABS_W - 2 * GLASS_PAD, glassR = GLASS_H / 2;
  function buildTabBar(idPrefix, tabsCount, selectedTab, onSelect, y) {
    let tabW = glassW / tabsCount, glassY = y + GLASS_PAD, containerEl = makeGlassShape(
      `${idPrefix}-container`,
      { x: containerX, y, w: containerW, h: CONTAINER_H },
      {
        cornerRadius: containerR,
        // 32dp capsule
        refractionHeight: 24,
        refractionAmount: -24,
        blurRadius: 8,
        saturation: 1.5,
        surfaceColor: containerColor,
        // 容器 uses default Highlight.Default (alpha=0.5, width=0.5dp).
        // The original Container Row doesn't pass highlight= → uses DefaultHighlight.
        // Shadow defaults to Shadow.Default (24dp, Black@0.1).
        highlight: { ...DEFAULT_HIGHLIGHT, alpha: 0.5 },
        depthEffect: !0
      }
    );
    containerEl.isBottomTabContainer = { groupId: idPrefix, tabsCount }, containerEl.independentBackdrop = !0, state.capsuleShape && (containerEl.useContinuousSdf = !0), elements.push(containerEl);
    let dragInteractions = makeTabDragInteractions(idPrefix, tabW, tabsCount, onSelect, rendererRef);
    for (let i = 0; i < tabsCount; i++) {
      let id = `${idPrefix}-tab-${i}`, tabEl = makeText(
        id,
        { x: glassX + tabW * i, y: glassY, w: tabW, h: GLASS_H },
        `Tab ${i + 1}`,
        {
          color: palette.tabsContentColor,
          fontSizePx: 12,
          fontWeight: 400,
          align: "center",
          paddingPx: 0,
          halo: palette.tabsTextHalo,
          icon: { path: FLIGHT_ICON_PATH, size: 24, layoutSize: 28, color: iconColor, viewport: 960 }
        }
      );
      tabEl.isBottomTabContent = {
        groupId: idPrefix,
        // Container center = scale origin for the whole bar. Tab content
        // scales around this point (not its own center), matching the
        // original where container is the parent and its transform applies
        // uniformly to all children.
        containerCenterX: containerX + containerW / 2,
        containerCenterY: y + CONTAINER_H / 2,
        containerWidth: containerW
      }, elements.push(tabEl), interactions[id] = {
        onTap: () => onSelect(i),
        onDragStart: dragInteractions.onDragStart,
        onDrag: dragInteractions.onDrag,
        onDragEnd: dragInteractions.onDragEnd
      };
    }
    interactions[`${idPrefix}-container`] = dragInteractions;
    let indicatorEl = makeGlassShape(
      `${idPrefix}-indicator`,
      // Indicator glass x = TABS_PAD + 4dp. The renderer adds fraction*tabW
      // via toggleXOffset (isBottomTabIndicator.dragWidth = tabW).
      { x: TABS_PAD + GLASS_PAD, y: glassY, w: tabW, h: GLASS_H },
      {
        cornerRadius: glassR,
        refractionHeight: 10,
        refractionAmount: -14,
        // Faithful to original: indicator has NO blur and NO vibrancy (only
        // lens when pressed). The original indicator's effects block contains
        // ONLY lens — no vibrancy(), no blur().
        blurRadius: 0,
        saturation: 1,
        // Indicator surface is TRANSPARENT (no tint, no surface color).
        // Faithful to LiquidBottomTabs.kt: the indicator's onDrawSurface is
        //   drawRect(dimColor 0.1, alpha=1-progress)  (dim at rest, clear pressed)
        //   drawRect(Black 0.03*progress)             (slight darken when pressed)
        // This dim overlay is handled by the isBottomTabIndicator dimColor path
        // in post-passes. The indicator is NOT blue — it's transparent glass
        // that refracts the content beneath. (The original's blue appearance
        // comes from CombinedBackdrop with a hidden tinted layer, which we
        // don't replicate — the indicator shows the scene as-is.)
        tintColor: [0, 0, 0, 0],
        surfaceColor: [0, 0, 0, 0],
        // Faithful to original: highlight = Highlight.Default.copy(alpha=progress).
        // alpha=0 at rest (no edge highlight), max=0.5 when pressed (Default style alpha).
        highlight: { ...DEFAULT_HIGHLIGHT, alpha: 0.5 },
        // Outer shadow: Shadow.Default.copy(alpha=pressProgress) — faithful to
        //   shadow = { val progress = dampedDragAnimation.pressProgress; Shadow(alpha = progress) }
        // At rest (progress=0): shadow alpha=0 → invisible. When pressed: Shadow.Default visible.
        // The renderer modulates this by state.togglePressProgress in renderGlassShadowPass.
        outerShadow: { ...DEFAULT_SHADOW },
        // InnerShadow(radius=8dp*progress, alpha=progress) — offset=(0, radius).
        // alpha=0.3: previous 0.15/0.2 were too faint; 0.3 was previously "too heavy"
        // but that was due to a radius/sigma bug, now fixed.
        innerShadow: { radius: 8, alpha: 0.3, offsetX: 0, offsetY: 8 },
        chromaticAberration: !0
      }
    );
    indicatorEl.independentBackdrop = !1, indicatorEl.isBottomTabIndicator = {
      groupId: idPrefix,
      dragWidth: tabW,
      dimColor: palette.backIconColor,
      // CombinedBackdrop: faithful to LiquidBottomTabs.kt 指示器's
      //   rememberCombinedBackdrop(backdrop, tabsBackdrop)
      // - backdrop (outer) = LayerBackdrop (wallpaper)
      // - tabsBackdrop (inner) = 内层背景板 (hidden Row's 56dp glass),
      //   inset 4dp on all sides relative to the 指示器.
      // The 指示器 samples wallpaper (outer) + the scene FBO (容器
      // glass + content) composited inside an inset capsule SDF.
      accentColor: [...accentT],
      // containerRect = the 内层背景板 capsule (hidden Row's 56dp glass),
      // inset 4dp on all sides from the 容器. Faithful to LiquidBottomTabs.kt:
      //   hidden Row = height(56dp).fillMaxWidth().padding(horizontal=4dp)
      //   drawBackdrop paints 56dp × (TABS_W - 8dp) = 56dp × glassW.
      containerRect: { x: glassX - GLASS_PAD, y: glassY, w: glassW + 2 * GLASS_PAD, h: GLASS_H },
      // Container center + width — the indicator scales around the container
      // center (like tab-content), matching the original parent-child transform.
      containerCenterX: containerX + containerW / 2,
      containerCenterY: y + CONTAINER_H / 2,
      containerWidth: containerW,
      // Tab content IDs + rects — for the blue tint mask. The renderer looks
      // up each tab's fgTexture (icon+label alpha) and uses it to tint only
      // the opaque icon/label pixels blue inside the indicator.
      tabContentIds: Array.from({ length: tabsCount }, (_, i) => `${idPrefix}-tab-${i}`),
      tabContentRects: Array.from({ length: tabsCount }, (_, i) => ({
        x: glassX + tabW * i,
        y: glassY,
        w: tabW,
        h: GLASS_H
      }))
    }, state.capsuleShape && (indicatorEl.useContinuousSdf = !0), elements.push(indicatorEl);
  }
  buildTabBar("tabs3", 3, state.selectedTab, (i) => setState({ selectedTab: i }), 0), buildTabBar("tabs4", 4, state.selectedTab2, (i) => setState({ selectedTab2: i }), CONTAINER_H + 32);
  let contentHeight = 2 * CONTAINER_H + 32, finalHeight = applyVerticalCenter(elements, 0, contentHeight, H);
  return { elements, interactions, contentHeight: finalHeight };
}

// renderer/spring.ts
var SPRING_OMEGA_N = Math.sqrt(300), SPRING_OMEGA_D = SPRING_OMEGA_N * Math.sqrt(1 - 0.5 * 0.5);
var TOGGLE_VALUE_K = 1e3, TOGGLE_VALUE_OMEGA_N = Math.sqrt(TOGGLE_VALUE_K), TOGGLE_SCALE_X_K = 250, TOGGLE_SCALE_X_DAMPING_RATIO = 0.6, TOGGLE_SCALE_X_OMEGA_N = Math.sqrt(TOGGLE_SCALE_X_K), TOGGLE_SCALE_X_OMEGA_D = TOGGLE_SCALE_X_OMEGA_N * Math.sqrt(1 - TOGGLE_SCALE_X_DAMPING_RATIO * TOGGLE_SCALE_X_DAMPING_RATIO), TOGGLE_SCALE_Y_K = 250, TOGGLE_SCALE_Y_DAMPING_RATIO = 0.7, TOGGLE_SCALE_Y_OMEGA_N = Math.sqrt(TOGGLE_SCALE_Y_K), TOGGLE_SCALE_Y_OMEGA_D = TOGGLE_SCALE_Y_OMEGA_N * Math.sqrt(1 - TOGGLE_SCALE_Y_DAMPING_RATIO * TOGGLE_SCALE_Y_DAMPING_RATIO), TOGGLE_VELOCITY_K = 300, TOGGLE_VELOCITY_DAMPING_RATIO = 0.5, TOGGLE_VELOCITY_OMEGA_N = Math.sqrt(TOGGLE_VELOCITY_K), TOGGLE_VELOCITY_OMEGA_D = TOGGLE_VELOCITY_OMEGA_N * Math.sqrt(1 - TOGGLE_VELOCITY_DAMPING_RATIO * TOGGLE_VELOCITY_DAMPING_RATIO);
function springStepCritical(current, velocity, target, dt, omegaN) {
  let x0 = current - target, v0 = velocity, decay = Math.exp(-omegaN * dt), offset = x0 * decay + (v0 + omegaN * x0) * dt * decay, newVel = -omegaN * x0 * decay + (v0 + omegaN * x0) * (decay - omegaN * dt * decay);
  return { current: target + offset, velocity: newVel };
}
function springStepUnderdamped(current, velocity, target, dt, omegaN, dampingRatio) {
  let x0 = current - target, v0 = velocity, omegaD = omegaN * Math.sqrt(1 - dampingRatio * dampingRatio), decay = Math.exp(-dampingRatio * omegaN * dt), cosWd = Math.cos(omegaD * dt), sinWd = Math.sin(omegaD * dt), offset = x0 * decay * cosWd + (v0 + dampingRatio * omegaN * x0) / omegaD * decay * sinWd, b0 = (v0 + dampingRatio * omegaN * x0) / omegaD, newVel = -dampingRatio * omegaN * offset + decay * (-x0 * omegaD * sinWd + b0 * omegaD * cosWd);
  return { current: target + offset, velocity: newVel };
}
export {
  TOGGLE_SCALE_X_DAMPING_RATIO,
  TOGGLE_SCALE_X_OMEGA_N,
  TOGGLE_SCALE_Y_DAMPING_RATIO,
  TOGGLE_SCALE_Y_OMEGA_N,
  TOGGLE_VALUE_OMEGA_N,
  buildBottomTabs,
  buildButtons,
  getPalette,
  makeThemeToggleButton,
  springStepCritical,
  springStepUnderdamped
};
