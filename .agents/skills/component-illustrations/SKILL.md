---
name: component-illustrations
description: Create or update frosted-glass component card illustrations (light and dark AVIFs) for S2 and React Aria docs pages using the declarative HTML spec generator and wire them into ComponentCard.tsx.
---

# Component Illustrations Skill

Create or update component card illustrations for the Spectrum 2 and React Aria documentation sites.

## Overview

Each docs card illustration is a `960×600` (8:5) light/dark AVIF pair stored in:
- `packages/dev/s2-docs/assets/component-illustrations/light/<Name>.avif`
- `packages/dev/s2-docs/assets/component-illustrations/dark/<Name>.avif`

Illustrations are generated from declarative HTML/CSS specs in `packages/dev/s2-docs/scripts/illustrations/<Name>.html` by `packages/dev/s2-docs/scripts/generateComponentIllustrations.mjs`, which renders each spec in headless Chromium over the shared light/dark `gradient-bg.avif` backgrounds and encodes both themes to AVIF via `sharp`.

Never overwrite `gradient-bg.avif`.

## Steps

### 1. Check existing mappings and related specs

Inspect `packages/dev/s2-docs/src/ComponentCard.tsx` to see:
- Whether the component, guide, or hook already has an entry in `componentIllustrations`.
- What exact key name the docs page uses (usually the page title / component name, e.g. `SplitView` or `'Working with AI'`).
- Whether related specs already exist in `packages/dev/s2-docs/scripts/illustrations/` that you can model your visual weight and proportions after.

Prefer a unique illustration for every distinct component or guide rather than reusing another component's illustration. Only share an illustration for true aliases of the same component (e.g. `Select`/`Picker`, `DisclosureGroup`/`Accordion`, `Separator`/`Divider`, `Table`/`TableView`, `Tree`/`TreeView`) or a component's corresponding `use*` hook.

### 2. Author the HTML spec

Create `packages/dev/s2-docs/scripts/illustrations/<Name>.html` (PascalCase filename matching the asset name).

Specs are HTML fragments injected inside `#stage` on a fixed `960×600` canvas. Do **not** include `<!doctype>`, `<html>`, `<head>`, or `<body>` tags.

#### Available primitives

| Category | Classes / Attributes | Notes |
| --- | --- | --- |
| Layout | `.stage-center`, `.stage-col`, `.stage-row` | Full-bleed `960×600` flex containers centered on both axes |
| Surfaces | `.glass-surface`, `.glass-panel`, `.glass-active`, `.glass-muted` | Frosted glass tiers: primary container, nested panel, bright active/selected element, subtle placeholder bar |
| Accents | `.glass-dashed`, `.glass-ring`, `.glass-hero`, `.glass-cursor`, `.glass-fade-bar`, `.glass-status-dot` | Dashed outline (`--dash-width`), bright ring (`--ring-width`), hero icon/glyph (auto vertical gradient on `currentColor` SVGs), cursor backdrop occluder (pair with `.glass-hero`), fading skeleton bar, blue status dot |
| Shapes | `.glass-pill`, `.glass-circle` | `border-radius: 999px` and `50%` |
| Glyphs & rules | `.glass-glyph`, `.glass-glyph-light`, `.glass-divider` | `.glass-glyph` = tinted dark icon/text for use **on `.glass-active`**; `.glass-glyph-light` = bright icon/text for use **on `.glass-surface`/`.glass-panel` or canvas** |
| Modifiers | `data-no-shadow`, `data-shadow="soft"\|"strong"\|"none"`, `data-rim="none"` | Control auto-generated cast shadows and 2px glass rim stroke |

#### Design guidelines

- **Scale for thumbnails:** Cards render at ~240×150 CSS px, so keep hero geometry large (roughly 420–720px wide or 260–420px tall on the 960×600 canvas) with bold strokes (`2.4`–`3.2` on a `24×24` SVG viewBox) and generous padding/radii (`18px`–`36px`).
- **Abstract content:** Represent labels and body copy with `.glass-muted.glass-pill` or `.glass-active.glass-pill` bars rather than real words. Inside a `.glass-active` row (e.g. highlighted items in `Menu`, `Picker`, `ComboBox`, `ActionMenu`, `Autocomplete`), use `background: var(--glyph-color); opacity: 0.45` for the label bar rather than `.glass-muted` so it keeps crisp contrast on both themes. Only use text characters when iconic to the component (e.g. `Link`, `T`, `@`, `B I U`).
- **Single clear focal state:** Highlight one active/selected item with `.glass-active` (and `.glass-glyph` inside it) against `.glass-surface` / `.glass-panel` / `.glass-muted` neighbors so the component reads instantly at a glance.
- **Keep both themes balanced:** Use the provided `.glass-*` classes and CSS variables rather than hardcoded colors so both Light and Dark themes calibrate automatically.

#### Rendering gotchas

- **Use official Spectrum 2 icons & illustrations from the repo:** Do **not** hand-draw generic icons, cursors, or brand marks. Copy exact filled `<path>` geometry (`fill="currentColor"`) from:
  - `packages/@react-spectrum/s2/s2wf-icons/` (workflow icons, `viewBox="0 0 20 20"`, e.g. `S2_Icon_Calendar_20_N`, `S2_Icon_ChevronRight_20_N`, `S2_Icon_Close_20_N`, `S2_Icon_Select_20_N`, `S2_Icon_Text_20_N`)
  - `packages/@react-spectrum/s2/spectrum-illustrations/linear/` (linear illustrations, `viewBox="0 0 48 48"`, e.g. `S2_lin_rocket_48`, `S2_lin_gearSetting_48`)
  - `packages/dev/s2-docs/src/icons/` (brand logos like `mcp.svg` and `AdobeLogo.tsx`)
  Replace `fill="var(--iconPrimary, #222)"` with `fill="currentColor"` on the `<svg>` and wrap in `.glass-glyph`, `.glass-glyph-light`, or `.glass-hero`. Filled single-path SVGs avoid stroke-overlap artifacts at corners.
- **Opaque pointer cursors (`.glass-cursor`):** For pointer cursors using `S2_Icon_Select_20_N`, wrap the SVG in `<span class="glass-hero glass-cursor">`. The generator automatically clips the exact canvas backdrop inside the cursor's outer silhouette so underlying glass edges, rims, and active pills never bleed through the hollow cursor interior — without needing a `<mask>` wrapper on elements beneath.
- **Prevent overlap bleed-through on translucent glass:** Because `.glass-*` surfaces are translucent (`mix-blend-mode: plus-lighter`), tracks behind slider thumbs or back shapes behind front cards will show through unless masked. Mask the background layer with `mask-image: radial-gradient(...)` (on a wrapper `<div>` around `.glass-*` tracks) or an inline SVG `<mask>` on a `.glass-dashed` outline, and add `data-no-shadow` to masked elements whose unmasked shadow clone would otherwise peek through a foreground element.
- **Seamless custom frosted shapes (popover arrows, loupes):** For unified non-rectangular glass shapes (popovers/tooltips with anchor arrows, `ColorWheel` loupe), render one continuous `<path>` inside an `<svg style="mix-blend-mode: plus-lighter">` using `<linearGradient>` stops bound to `var(--surface-fill-top)`/`var(--surface-fill-bot)` (or `--active-*`) and matching `--*-stroke-*` gradients, paired with a sibling blurred shadow `<svg>` underneath using `fill="var(--svg-shadow)"`.
- **Shadows & `overflow: hidden`:** Shadows for `.glass-surface`, `.glass-panel`, `.glass-active`, and `[data-shadow]` are automatically cloned into a `#shadows` layer *behind* `#stage` (so shadows never darken the translucent glass itself). Because `#shadows` is outside `#stage`, any child that extends past an `overflow: hidden` parent will cast an unclipped shadow unless you add `data-no-shadow` to that child.
- **`mix-blend-mode: plus-lighter` stacking contexts:** Do **not** set `mix-blend-mode`, `opacity < 1`, `transform`, or `mask` on a `.glass-active` / `.glass-surface` element or a parent container wrapping `.glass-*` children — it creates an isolated stacking context and breaks additive glass blending (dimming bright glass layers and washing out light mode). The built-in `.glass-surface`, `.glass-panel`, `.glass-active`, `.glass-muted`, `.glass-dashed`, and `.glass-ring` classes intentionally keep `mix-blend-mode: plus-lighter` on `::before`/`::after` pseudo-elements to avoid this.

### 3. Generate the AVIF assets and preview

Run the generator from the repo root:

```bash
yarn workspace @react-spectrum/s2-docs generate:illustrations <Name>
```

To also write an interactive light/dark preview gallery (recommended for inspection):

```bash
yarn workspace @react-spectrum/s2-docs generate:illustrations <Name> --preview /tmp/illustration-preview.html
```

Useful flags:
- `--all` — regenerate all specs in `scripts/illustrations/*.html`
- `--out <dir>` — write to a temporary directory before replacing checked-in assets
- `--list` — list all existing spec names

### 4. Visually inspect both Light and Dark outputs

Always visually inspect **both** the Light and Dark renders before finishing (either by opening the `--preview` HTML file or converting the generated `.avif` files to PNG with `sharp` and viewing them).

Check for:
- Clear readability when viewed at small thumbnail size (~240×150)
- Proper contrast on both Light and Dark backgrounds (especially icons/checkmarks inside `.glass-active` vs `.glass-surface`)
- Clean alignment, balanced margins, and no clipped or stray cast shadows
- Visual distinction from neighboring/related components

Iterate on the `.html` spec and re-run the generator until both themes look clean.

### 5. Wire into `ComponentCard.tsx`

In `packages/dev/s2-docs/src/ComponentCard.tsx`:
1. Add both imports in **alphabetical order** (matching surrounding imports):
   ```ts
   import <Name>Dark from 'url:../assets/component-illustrations/dark/<Name>.avif';
   import <Name>Light from 'url:../assets/component-illustrations/light/<Name>.avif';
   ```
2. Add the mapping entry in `componentIllustrations` under the appropriate section (`Components`, `Guides`, `Hooks`, or `Blog posts`), keeping keys alphabetized:
   ```ts
   <Name>: [<Name>Light, <Name>Dark],
   ```
3. If the component also has a React Aria hook card (e.g. `use<Name>`) or S2/RAC alias, map it to the same `[<Name>Light, <Name>Dark]` tuple.

### 6. Format and validate

Run formatting, linting, and type-checking before finishing:

```bash
yarn format packages/dev/s2-docs/scripts/illustrations/<Name>.html packages/dev/s2-docs/src/ComponentCard.tsx
yarn format:check
yarn exec oxlint packages/dev/s2-docs/src/ComponentCard.tsx
yarn check-types --skipLibCheck
```
