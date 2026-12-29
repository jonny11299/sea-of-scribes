# Visual overhaul: art in the margins

**Status:** §0 (the ornament prototype and screens that follow the theme) was **built on 2026-12-28**. See SPEC.md
§Themes and DECISIONS.md. The rest (painted scenes, the Artwork setting, the loading screen, phases 2–4) is still a
plan: like [IDEAS.md](../IDEAS.md), don't build it unless asked. When a phase is picked up, move what it decides into
[SPEC.md](../SPEC.md#themes) and [DECISIONS.md](../DECISIONS.md), and log any new control in [CONTROLS.md](../CONTROLS.md).

**Goal:** bring the feel and some of the imagery of a mood board of 13 paintings into the whole app: misty landscapes,
gardens, ornamental frames and ink-wash scrolls. The art goes around the margins: window backgrounds, the edges of the
score sheet, menus, Settings, panel headers and the loading screen. The music itself stays on plain paper.

**Builds on:**
- [IDEAS.md idea 4](../IDEAS.md#4-papyrus-look-one-font-softer-page-pigment-colours): MedievalSharp in every theme, a
  softer Papyrus palette, and per-background instrument colours.
- [suggestions.md Part C](../suggestions.md#part-c-aesthetics-and-ux): a calm layout, flat buttons, and spacing instead of
  boxes.

Do those first or alongside, because this plan assumes them.

**Fixed:** on the Synth Engine page, everything from the Preset card down stays exactly as it is: the "Synth Engine" header,
keyboard, Waveform Synth, Sampler, Effects and their backgrounds. There are two exceptions: the instrument colour change in
idea 4c, and **screens that follow the theme** (light screens in Light and Papyrus, §0). See
[§5.8](#58-synth-engine-page).

## 0. Start here: the ornament prototype

**Feedback on the first mockups (2026-12-28):** pasting crops of the paintings onto screenshots looked awful, like random
pictures sitting in the middle of pages. The direction that *is* wanted:
- Make the menus and controls themselves more ornamental.
- Add a little art in the true margins.
- Keep it light on processing.

So the painted scenes in this plan (the headpieces, empty-song scenes, horizons and smoke in §4–5) are now **optional
extras**, to be judged against the prototype below and dropped if they feel pasted on. The prototype is the baseline to
build.

**What it is:**
- [`prototype/ornament.src.css`](prototype/ornament.src.css), one stylesheet laid over the running app, plus 21 small
  hand-drawn SVG ornaments in [`prototype/svg`](prototype/svg).
- [`prototype/make.py`](prototype/make.py) draws the SVGs and inlines them into `prototype/ornament.css`.
- [`prototype/shoot.mjs`](prototype/shoot.mjs) opens the web build, injects the stylesheet, enters a few notes and takes
  screenshots: Notate, the Mixer panel, Settings and the Synth Engine page, per theme.
- Its screenshots are in `moodboard/mockups/ornament/`, which is git-ignored like the rest of the mood board. Re-run the
  script to get them back.
- The app's own code is untouched.

To re-run it: start the web build on port 5391 (`./node_modules/.bin/vite --port 5391 --strictPort`), then:

```sh
python3 design/prototype/make.py
node design/prototype/shoot.mjs design/moodboard/mockups/ornament papyrus        # or light, dark; add 1100 for that width
```

**What it changes, surface by surface:**

| Where | Change |
| ----- | ------ |
| Every theme | MedievalSharp as the display font (idea 4a). Light moves to cream with a teal primary, Dark to warm near-black, both per §4. Each theme has an ornament ink `--orn` (Papyrus sage, Light iris blue-grey, Dark gold) and a second ink `--orn-soft` (gold, wisteria, rose). |
| Top bar | The 2 px border becomes a double hairline rule in `--orn`, fading at both ends. (The prototype also hung a four-petal fleuron at its centre, like a clasp; the owner had it removed after it was built.) Window tabs lose their boxes: inactive tabs are muted text, and the active one has a small swash with a flower under it. |
| Transport | A pill-shaped cartouche: a hairline frame with an inner hairline, and a scroll with a leaf curling off each end. The buttons inside go flat until hovered. |
| Song title | The name in the heading colour between two sprigs of leaves. "Export .gp", the main file action, gets a double-framed plaque. |
| Toolbar | A lozenge with two dots between button groups replaces the visual boxes. Hairline borders with a 4 px radius. |
| Instrument tabs | Bookmark ribbons with a notched tail. The colour swatch becomes an ivy leaf in the instrument's colour. |
| Score sheet | Acanthus corner flourishes (76 px) in all four corners, inside a larger padding, so they never touch the music. Turned wooden knobs on both ends of each roller. |
| Window margins | When the score area is wider than about 1250 px, the gutters widen (up to 48 px a side) and a vine with hanging wisteria-like blossoms climbs each one from the bottom. In a narrower window, or with a side panel open, the vines are hidden (container query). |
| Side tabs | Rounded ribbon ends and an ivy leaf above each label. |
| Settings | Each section is a card with a hairline border and two corner flourishes (top left, bottom right). Headings end in a rule with the fleuron, which replaces the ❦ glyph. The glossary's inner groups stay plain. The three theme buttons become small preview cards, each painted in its own theme (via `data-theme` on the card), with an ivy leaf on the selected one. |
| Synth Engine | Only the instrument tabs and the Preset card change: its heading rule and two bottom corners. Everything from the "Synth Engine" header down is untouched (§5.8). |
| Status bar | The top bar's double rule, mirrored. |
| Synth Engine screens | **Screens follow the theme** (asked for 2026-12-28; the owner allowed changes below the "Synth Engine" header for this). Dark keeps dark screens. Light gets white screens and Papyrus pale parchment ones (`#fcf7e8`), with darker traces so they read: Light's first instrument `#0b7f9c` (4.6 : 1 on white, against 1.7 : 1 for today's cyan), Papyrus's `#9a5a10` (5.1 : 1, against 1.8 : 1 for the amber), and darker pedal and saturator colours. The neon halo (`drop-shadow` on traces and knobs) is turned off in the light themes, because on paper it reads as a blur. Variables only, except the halo. See below. |

**Screens follow the theme: what to change in the app.** Every display on the Synth Engine page (the routing strips,
envelopes, filter curves, EQ, sample slots and keyboard edge) already draws from `--screen`, `--screen-edge`,
`--screen-grid`, `--screen-text`, `--screen-shadow`, `--dot` and `--glow`. So:

- In `global.css`, give the Light and Papyrus themes light values for those variables, darker `--glow`/`--glow-theme`, and
  darker `--fx-pedal`/`--fx-saturator`. The values are in the last block of `prototype/ornament.src.css`. The EQ's
  special pale screen (`--fx-eq-screen*`) stops being a special case in those themes, because every screen is pale.
- Add one variable for the halo, e.g. `--glow-halo: 3px` in Dark and `0` in the light themes, and use it in the
  `drop-shadow`s in `CurveView`, `EnvelopeView`, `Routing`, `Knob` and the `box-shadow` glows in `FxModule`, `Keyboard`,
  `SampleBrowser`, `SampleSlots` and `SynthWindow`. The prototype removes the filters with `!important` instead.
- Instrument colours get simpler: with light screens in light themes, the trace sits on a light background everywhere,
  so idea 4c's separate glow variant is needed only in Dark. One page-safe ink per instrument serves Light and Papyrus.
  Instruments 3 and 6 (green and yellow-olive) are just under 3 : 1 on the Papyrus screen today; idea 4c's pigments fix
  that.
- This reverses two entries in DECISIONS.md: "the displays' screens are dark in every theme" (instrument colours) and
  "the EQ's trace is near-black in the light themes, so its screen is pale; the other displays stay dark in every theme".
  Add a new entry; don't edit the old ones. Update the SPEC lines that describe the EQ and the colour section.
- Screenshots before and after, for every theme and the whole page, are in `moodboard/mockups/screens/`, made by
  [`prototype/shoot-synth.mjs`](prototype/shoot-synth.mjs). Check that Dark's screens are unchanged.

**Why it's cheap:**
- Everything is static CSS. The ornaments are one-colour SVG masks of a few hundred bytes to about 3 KB each. The six
  full-colour vines are about 7.5 KB each; all 21 SVGs together are 75 KB before compression.
- There are no filters, blend modes, shadows on large areas, animations or scripts.
- The ornaments sit in padding and margins on elements that don't repaint while editing or playing.
- In the prototype, the SVGs are inlined as data URIs, so `ornament.css` is 106 KB because each corner is repeated. In
  the app, reference them as files from `src/assets/art/` (§6.3), so each is fetched and decoded once.

**Lessons the prototype taught:**
- The app's scoped Svelte styles win over equal selectors. The prototype raises specificity with an `html` prefix and in
  two places uses `!important`. In the app, change the components' own styles instead.
- Corners need padding: the sheet's padding went from about 24 to 58–64 px. At the small zoom levels, check that alphaTab's
  own `display.padding` still leaves room.
- Vines only look intentional when there's a real gutter. Squeezed against the sheet they look like a mistake, hence the
  1250 px container query.
- On the Preset card, a top-left corner collides with the heading, so that card has bottom corners only.
- SVG data URIs must encode `#`, or the colours are read as a URL fragment and the ornament silently disappears.

**To do when building it for real:** have someone who draws refine the SVGs. The prototype's corner and vine are a
programmer's first pass. Keep the same slots and sizes so the CSS doesn't change.

## Contents

0. [Start here: the ornament prototype](#0-start-here-the-ornament-prototype)
1. [The mood board](#1-the-mood-board)
2. [What the art has in common](#2-what-the-art-has-in-common)
3. [Rules](#3-rules)
4. [One scene per theme](#4-one-scene-per-theme)
5. [Surface by surface](#5-surface-by-surface)
6. [How to build it](#6-how-to-build-it)
7. [Preparing the art](#7-preparing-the-art)
8. [Phases](#8-phases)
9. [To decide](#9-to-decide)
10. [Files in design/moodboard](#10-files-in-designmoodboard)

---

## 1. The mood board

The 13 images are in [moodboard/originals](moodboard/originals), and 37 crops of the useful parts are in
[moodboard/crops](moodboard/crops). The numbers follow the order the images were given in. Three more were sent: 2, 9 and
16 (`asodifj.png`, `09j24r024r902.png`, `asd09fj0sdf.png`). Those files are fully transparent, with no pixels, so they
probably didn't save. Re-export them if they mattered.

| #  | File                    | What it is                                                                         | What we take from it                                                                                                       |
| -- | ----------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1  | `01-alpine.jpg`         | Blue-grey watercolour of snowy peaks and pine slopes, mist                         | Peaks band for a horizon; slate blue-grey for an "ink" theme                                                                |
| 3  | `03-lilac-field.jpg`    | Impressionist field of lilac flowers fading into a pale haze                       | Horizon haze, the lilac-to-cream gradient for Light's window background                                                      |
| 4  | `04-sage-paper.jpg`     | Sage-green textured paper with soft tree silhouettes along the bottom              | Paper texture; a low tree band for the bottom of a window                                                                   |
| 5  | `05-wisteria-pond.jpg`  | Cream page with a left border of wisteria, a green arched bridge, water lilies, irises | The "art in one margin, page empty" layout; wisteria hanging from the top; irises at the bottom; the bridge as a small vignette |
| 6  | `06-night-garden.jpg`   | Dark forest, rose-coloured smoke, amber and pink foliage, two white rabbits        | Dark theme: near-black ground, rose and amber accents, a foliage tailpiece, rabbits as a rare easter egg                        |
| 7  | `07-misty-stream.jpg`   | Misty forest stream with mossy logs, lupines and small falls                       | Mossy greens and lupine violet; the stream as a Mixer motif                                                                  |
| 8  | `08-ink-moon.jpg`       | Blue ink-wash landscape: full moon in clouds, cliffs, waterfall, pavilion, birds   | The moon as Dark's emblem; birds for the loading screen; ink-wash mountains for a horizon                                    |
| 10 | `10-floral-frame.jpg`   | Watercolour frame of blue-green acanthus scrolls, gold accents, lilac leaves       | Corner ornaments and a top-centre ornament for the sheet, Settings cards and menus                                          |
| 11 | `11-ivy-frame.jpg`      | Art nouveau frame with ivy climbing the left side, knotted vine top right          | Ivy, which matches the ❦ (hedera, an ivy-leaf fleuron) already used in headings; vine edges                                 |
| 12 | `12-lilac-texture.jpg`  | Painterly lilac-and-sage texture with a few blossoms and gold flecks               | Light's background texture                                                                                                   |
| 13 | `13-temple-scroll.jpg`  | Blue-green hanging-scroll landscape: cliffs in mist, temple, waterfall, bridge     | The hanging-scroll format, which our score sheet already copies (it has rods); mist layers between ridges                    |
| 14 | `14-cliff-frame.jpg`    | Pale art nouveau frame with a tree on a cliff, mist and distant birds              | Corners; the tree-on-cliff as a headpiece; distant birds                                                                    |
| 15 | `15-tuscan-frame.jpg`   | Cream laid paper, a landscape vignette at top, flower sprays at two corners, a thin green rule with a small four-petal fleuron | The clearest model for our layout: vignette, corner sprays, a thin rule broken by a fleuron                         |

**Measured palettes.** These were sampled with a median-cut quantiser and are only a starting point: the grounds
dominate, so the accents were picked from crops.

| Image                | Ground                 | Accents                                                                    |
| -------------------- | ---------------------- | -------------------------------------------------------------------------- |
| 5 wisteria pond      | `#fcf3e4` cream        | `#616881` wisteria violet-grey, `#50657b` iris blue, `#4b6870` bridge teal |
| 10 floral frame      | `#f7edd4` cream        | `#a5a389` / `#88866b` olive-gold, `#d1c8ad`                                |
| 11 ivy frame         | `#f3eac9` cream        | `#645f33` / `#90935d` ivy olive, `#b0ad79`                                 |
| 15 tuscan frame      | `#ede2cd` paper        | `#5e704b` / `#879368` sage, `#acb084`                                      |
| 14 cliff frame       | `#f1e4c1` vellum       | `#958358` / `#b9a478` aged gold                                            |
| 4 sage paper         | `#d0d9bf` sage paper   | `#9baf94`, `#bfccb1`                                                       |
| 3 lilac field        | `#f1ecdf` haze         | `#c0aeb7` lilac, `#8b7c91` / `#5f5661` shadowed violet                     |
| 12 lilac texture     | `#dad3d3`              | `#c4b5c7` lilac, `#9096a3` grey-blue                                       |
| 6 night garden       | `#292729` near-black   | `#4b4041` plum shadow, `#987776` / `#bf9a94` rose smoke, `#a26669` madder  |
| 8 ink moon           | `#bfbfba` paper        | `#565b6a` / `#727783` ink blue-grey                                        |
| 1 alpine             | `#3b484b` slate        | `#757d7c`, `#b1a79d` warm snow                                             |
| 13 temple scroll     | `#cac4b7` silk         | `#545b50` / `#848475` moss, `#3f4139`                                      |

## 2. What the art has in common

These are the qualities to carry over. Taking one picture each won't work; the feel comes from these.

1. **Art at the edges, an empty middle.** Six of the images (5, 10, 11, 14, 15, and the vertical 13) are frames or
   borders around a large blank page. That is our layout already: a sheet of music in the middle and margins around it.
   The art belongs in the margins, and the middle is for writing.
2. **Mist and distance.** In nearly every landscape, value and saturation fade toward a pale haze as things get farther
   away (1, 3, 7, 8, 13, 14). In the UI, that means things fade toward the edges of the window, and nothing at the edges
   is sharp or high-contrast. The music, in the foreground, is the sharpest thing on screen.
3. **Paper you can feel.** Laid paper, silk, cold-press watercolour (4, 12, 15). A faint texture makes flat colour fields
   feel made by hand. It stays very faint, and is absent under the staves.
4. **Botanical line ornament.** Acanthus, ivy, wisteria and iris, drawn as fine coloured lines (10, 11, 14, 15). One
   ornament can be drawn in any theme's ink colour.
5. **A quiet palette with one accent.** Sage, cream and gold with lilac; or ink blue-grey with one white moon; or
   near-black with rose and amber. Each theme keeps one accent.
6. **Small living things, rarely.** Two rabbits, a flock of birds, two people on a bridge (6, 8, 13, 14). They are tiny
   and easy to miss. That makes them a good fit for the playful touches in [suggestions.md §C7](../suggestions.md): rare
   and never in the way.
7. **Scrolls and seals.** The hanging scrolls (8, 13) carry a red seal and an inscription. The app's sheet already has
   scroll rods. We can borrow the format (rods, a long vertical sheet, a colophon at the end), but not the calligraphy or
   the seals. Those are the artists' own text and signature marks; see
   [Seal (East Asia)](https://en.wikipedia.org/wiki/Seal_(East_Asia)).

## 3. Rules

These hold through every phase. If a placement breaks one, move or drop the art.

1. **The music is never covered.** No art under staves, tab, chord names, the cursor, the playhead or selection, at any
   zoom. Art goes in reserved gutters (§6.4) or in empty space after the last system. Tab numbers and ledger lines are
   small; even 5% texture under them hurts reading.
2. **Text and controls keep their contrast.** Text stays at least 4.5 : 1 against whatever is behind it
   ([WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)), and control borders and icons stay
   at least 3 : 1 ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)). Where art sits
   behind a control cluster (top bar, toolbar), the cluster gets a solid or near-solid veil in `--bg`.
3. **Calm.** The art is static. Motion, such as birds crossing or the moon drifting, is allowed only when Settings ›
   Animations is on. Any motion is slow, happens once, and never runs while playing or recording. This follows
   [suggestions.md §C0 and §C7](../suggestions.md).
4. **It can be turned off.** Settings › Appearance › **Artwork: Full · Margins · Off** (§5.7). "Off" looks like today
   plus idea 4's colours, which suits slow machines, screen sharing and people who want plain. Chromium supports the
   `prefers-reduced-transparency` media query, but it is
   [not Baseline](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency), so our own setting
   is what decides.
5. **No cost while editing or playing.** The art is static CSS backgrounds or images, with no runtime filters, blurs or
   blend modes on large scrolling layers. Nothing repaints when a note is added or the playhead moves. Pre-blur and
   pre-fade the images themselves.
6. **The Synth Engine stays as it is** from the Preset card down (§5.8).
7. **Exports and printing are unaffected.** The art never enters the .gp file or any future PDF.
8. **Only art we may ship.** See §7.3. Until the licences are settled, the mood board is for reference only.

## 4. One scene per theme

Each theme gets a scene that sets its palette, ornament ink and motifs. Keep the theme IDs (`light`, `dark`, `papyrus`) so
saved settings still work; the displayed names can change. Whether Light is reworked or kept plain is open (§9).

### 4.1 Papyrus: "Illuminated manuscript"

- **Sources:** 15 (the layout), 10 (corners), 14 (cliff tree, birds), 11 (ivy).
- **Ground:** idea 4b's softened parchment. Add a very faint laid-paper texture from crop
  `tuscan-frame--paper.jpg`, in the window background only.
- **Ornament ink:** sage `#5e704b` for lines and aged gold `#958358` for highlights. Both sit well on the tan ground; check
  them at least 3 : 1 against `--bg` and `--sheet`.
- **Motifs:**
  - Sheet corners: floral-frame acanthus, drawn in sage.
  - A thin sage rule broken by the four-petal fleuron, under the top bar and on section headings.
  - Headpiece: the Tuscan vignette (`tuscan-frame--vignette.jpg`) or the cliff tree.
  - Tailpiece: a small flower spray.
- **Accent:** the theme's rust `--primary` stays.

### 4.2 Light: "Wisteria morning"

- **Sources:** 5 (wisteria, bridge, irises), 3 and 12 (lilac haze and texture), 7 (lupines, moss), 4 (sage paper).
- **Ground:** today Light is pure white with grey surfaces. Move it to a warm cream, `#fcf3e4` from image 5, with a lilac
  haze gradient (`#f1ecdf` → `#c4b5c7`) only at the window's far edges. Keep the score sheet a lighter, plainer cream
  than the window so the sheet still reads as paper.
- **Ornament ink:** iris blue `#50657b`, with wisteria violet `#616881` for leaves.
- **Motifs:**
  - Wisteria hanging into the top-right window gutter.
  - Irises at the bottom-left gutter.
  - The arched bridge as the empty-song vignette.
  - Water lilies as the tailpiece.
- **Accent:** Light's cyan primary clashes with this palette. Use bridge teal `#4b6870` for `--primary`. The first
  instrument's glow stays cyan on the dark screens (idea 4c).

### 4.3 Dark: "Night garden"

- **Sources:** 6 (night garden), 8 (moon, birds).
- **Ground:** not pure black. A warm near-black from image 6, `#141113` to `#1b1719`. That matches the advice in
  [suggestions.md §C3](../suggestions.md) to avoid `#000`. The sheet stays the current `#0f0c08`, or close to it.
- **Ornament ink:** muted gold `#c9a962` (from Dark's `--rod` family) at 70–80% opacity, with rose `#bf9a94` for small
  leaves.
- **Motifs:**
  - The moon (`ink-moon--moon.jpg`) as Dark's emblem: in the loading screen, the empty song and a top corner of the window.
  - Rose smoke rising faintly in the right gutter.
  - Foliage along the bottom of the window (`night-garden--foliage-band.jpg`), not under the music.
  - The two white rabbits as a rare easter egg (§5.5).
- **Accent:** Dark's pale-yellow primary `#f4e99f` already matches the moon. Keep it.

### 4.4 Optional fourth theme: "Ink wash"

- **Sources:** 8, 1, 13.
- A cool monochrome: ink blue-grey on silk-white, mountain bands in the window background and mist between them. It needs
  idea 4c's per-theme instrument colours.
- It's optional because three themes ship first, according to [SPEC.md](../SPEC.md#themes). Add it only if asked.
- Borrow the landscape mood; leave out the calligraphy and seals (§2.7).

## 5. Surface by surface

Each item names the component as it is today. Any placement that only appears in some themes is written as "the theme's
scene" and comes from variables (§6.2), not from per-theme code.

### 5.1 The window background

- **Where:** `body` / `.app` in `src/App.svelte`, and the areas around the sheet (`.view` and the gutters by the side
  tabs).
- **What:**
  - A faint texture tile over all of `--bg`.
  - A horizon band anchored to the bottom of the window: tree band (Papyrus), lilac haze and irises (Light), foliage
    (Dark).
  - Hanging art anchored to a top corner: wisteria (Light), rose smoke (Dark).
- **Visible only where nothing else is:** the band shows in the gutters left and right of the sheet and fades to nothing
  where the sheet starts. On a narrow window it disappears (§6.4).
- **Today:** at 1440 px the sheet leaves only about 30 px of gutter on each side (screenshot `now--papyrus-notate.png`).
  To show art, the sheet needs a maximum width, or the gutters need to widen on wide windows. Suggested: the sheet keeps
  its full width up to about 1280 px; above that, the extra space goes to the gutters. That also gives music a
  comfortable line length.

### 5.2 The top bar

- **Where:** `src/ui/TopBar.svelte`.
- **Window tabs (Notate, Tab, Synth Engine, Settings):**
  - The active tab loses its box and gets a small ornament underline: a short sage, blue or gold stroke with the theme's
    fleuron at its centre.
  - Inactive tabs are plain text. This fits the flat buttons in Part C (§C3).
- **Song title ("Untitled"):** display font, with a small sprig before it. The sprig is a mask, coloured `--ornament`.
- **Transport and file buttons:** no art. Record stays plain red. Function first.
- **Bottom edge:** replace the 2 px border with a thin `--ornament` rule broken at the centre by the fleuron, like the rule
  in image 15. Cut the fleuron from `tuscan-frame--fleuron.jpg`, or use the ❦ glyph as a fallback.
- **Veil:** the bar stays solid `--surface`, so window art never runs behind the controls.

### 5.3 The toolbar

- **Where:** the edit toolbar row (durations, Tie, Accent, Key, ±Measure and so on).
- No art on buttons.
- Separate the groups with space plus a tiny fleuron or middle dot instead of box borders (Part C §C3, grouping by space).
- The faint texture continues from the top bar, so the two read as one header.

### 5.4 Instrument tabs

- **Where:** `src/ui/InstrumentTabs.svelte`. They also appear above the Preset card on the Synth Engine page, which is
  allowed.
- Each instrument tab becomes a small bookmark ribbon hanging from the header. The instrument's colour dot becomes a leaf
  in that colour: the same ❦ shape, filled with `--inst-N`, using idea 4c's ink variant.
- "+ Instrument" loses its dashed box and becomes a small sprig with "+".
- The instrument colour picker keeps its swatches (they must be exact), but they can be leaf-shaped.

### 5.5 The score sheet (the main piece)

- **Where:** `.scroll-paper` in `src/styles/global.css`, used by `src/ui/ScoreView.svelte`.
- **Keep the scroll.** The rods and darker edges are the app's own idea, and they match the hanging scrolls (8, 13).
  Re-tint the rods per theme: gold in Dark, walnut in Papyrus, pale ash in Light.
- **Corners:**
  - Four ornament corners in `--ornament`, about 56–72 px, inside the sheet's own padding. Use the floral-frame acanthus in
    all themes, so one mask set serves every theme.
  - The sheet's padding must be at least the corner size, on every side, so the first staff, the "1+1+1+1" label and the
    tempo mark never touch an ornament. Mockup v1 shows the collision when they do (§10).
  - Two paddings add up here: the sheet's CSS padding in `ScoreView.svelte` (about `--space-m`) and alphaTab's own
    `display.padding`, which defaults to `[35, 35]` (`alphaTab.d.ts`). Grow either one so the corners have room.
- **Edge vine:** optional. A thin vertical vine down the left edge only, between the corners, at low opacity, like the
  border in image 5 and the ivy in image 11. Draw it with `border-image` or a repeating mask
  ([MDN: border-image](https://developer.mozilla.org/en-US/docs/Web/CSS/border-image)).
- **Headpiece:** when the song has a title, show a small scene vignette (about 240 × 100 px, faded edges) centred above
  system 1. Use the theme's scene: Tuscan hills (Papyrus), the bridge (Light), the moon over mountains (Dark). Without a
  title, show none.
- **Tailpiece:**
  - After the last system, a small centred ornament: a spray, lilies or foliage. It works like a book's colophon.
  - It moves with the music (it sits below alphaTab's rendered height) and is never fixed to the window, so it can never
    end up under a staff.
  - It doubles as a "the song ends here" marker, next to the append zone from [suggestions.md §A7](../suggestions.md).
- **Empty song:**
  - The empty sheet shows a larger scene vignette with the hint text from [suggestions.md §C5](../suggestions.md).
  - The scenes: cliff tree and birds (Papyrus), bridge and wisteria (Light), moon (Dark).
  - It fades out as soon as the first note is written, and doesn't come back until the song is empty again.
- **Easter egg (Dark):**
  - The rabbits from image 6 peek from the foliage tailpiece only when a song ends on a whole-bar rest, or about once in
    twenty openings. They never move while music plays.
  - Only with Artwork set to Full.
- **Inside the music area: plain paper.** No texture under the staves at first. If texture is tried later, keep it under
  about 3% luminance variation and test it at the smallest zoom with tab numbers.

### 5.6 Side panels and their tabs

- **Where:** `src/ui/panels/RecordingPanel.svelte`, `TuningPanel.svelte`, `MixerPanel.svelte`, and the `.toggles` column
  in `App.svelte`.
- **Side tabs:** each gets a small motif above its label:
  - Recording: a bird (song).
  - Tuning: an iris (strings, upright).
  - Mixer: water (streams meeting, from image 7).

  The motifs make the tabs readable at a glance. This combines with
  [suggestions.md §C2](../suggestions.md) (horizontal labels).
- **Open panel:** its header gets the same ornament rule as Settings headings.
- Mixer rows keep the instrument-colour edge they have now. Use idea 4c's ink variant there.
- No scenes inside panels; they are working space.

### 5.7 Settings

- **Where:** `src/ui/SettingsWindow.svelte`.
- **Section headings** (`h2`, which already has the ❦ rule in `global.css`): swap the glyph for the theme's fleuron mask,
  and keep the glyph as a fallback. The rule gets the `--ornament` colour.
- **Section cards:** Appearance, Editing, MIDI device, MIDI logger and Glossary each become a card with one small corner
  ornament, top left and in the same mask family. No full frames; five framed cards would be busy.
- **Theme picker:** the plain Light, Dark and Papyrus buttons become three small **preview cards**. Each is about 160 × 100
  px and painted with that theme's scene thumbnail and palette, with the name in the display font. These are the "few tab
  settings" asked about. They show what you'll get before you click, and the selected card has the theme's ornament
  underline.
- **New setting:** Artwork: Full · Margins · Off.
  - Full: everything in this plan.
  - Margins: corners, rules and fleurons only. No scenes, textures or horizons.
  - Off: no art.

  Default: Margins on first run, so nobody gets a busy app before choosing one. Settle this in §9.
- **Glossary:** plain. It's reference text.

### 5.8 Synth Engine page

- **Where:** `src/ui/synth/SynthWindow.svelte`. The page order is `InstrumentTabs`, then `PresetCard`, then
  everything else.
- **Allowed:**
  - The instrument tabs above the Preset card (§5.4).
  - The **Preset card's own frame:** its `h2` rule (it already shows ❦), one corner ornament, and the card's border
    style.
  - The thin strip of page margin above the Preset card.
- **Not allowed:**
  - Anything from the "Synth Engine" header down: the "Score plays through" buttons, the Master knob, the keyboard, every
    panel, the routing strips, envelopes, the sampler and the effects.
  - The page background behind them. It stays the plain theme `--bg` with no texture, so the panels look exactly as they
    do now.
- **The exceptions:** idea 4c's instrument colours, and screens that follow the theme (§0): light screens and darker
  traces in Light and Papyrus, the same as now in Dark.

Check: compare screenshots of the whole Synth Engine page before and after in each theme. Pixels below the Preset card
should be identical except for the glow colour.

### 5.9 Status bar

- **Where:** `src/ui/StatusBar.svelte`.
- A thin ornament rule on its top edge, the mirror of the top bar's.
- "Saved" shows a tiny leaf for a moment (Part C's quiet feedback). Nothing else changes.

### 5.10 Loading screen

- **Where:** `#boot` in `index.html`, styled by `global.css`, which is linked from `index.html` so it shows before the
  app's code loads (DECISIONS.md, loading screen).
- Show the theme's scene, large and very faded behind "Loading", with the moon centred in Dark.
- Replace the three stepping dots with three small birds from crop `ink-moon--birds.jpg` or `cliff-frame--birds.jpg`. Use
  the same 400 ms stepped timer, so they work with Animations off.
- It must show from the first paint. Keep each theme's loading image under about 60 KB and `<link rel="preload">` the
  saved theme's image (the inline script already reads the saved theme).

### 5.11 Small windows and pop-ups

- **Where:**
  - F1 help (`HelpBox.svelte`).
  - Entry boxes such as the meter and tempo box (`EntryBox.svelte`).
  - `Palette.svelte`.
  - The barline and "⋯" menus.
- A paper card with a soft shadow and one corner flourish. Headings get the ornament rule.
- No scenes. These must open fast and read instantly.

### 5.12 Leave as they are

- The cursor, playhead, selection, record cursor, red overfull bars and fill marks. These are function.
- Optional: the quill hover pointer from [suggestions.md §C7](../suggestions.md).

## 6. How to build it

### 6.1 Three kinds of asset

1. **Ornaments: one-colour masks.**
   - The corners, rules, fleurons, sprigs and vine edges are stored as alpha-only images, or better as SVG.
   - They are coloured by CSS: `background-color: var(--ornament); mask-image: var(--art-corner);`
     ([MDN: mask-image](https://developer.mozilla.org/en-US/docs/Web/CSS/mask-image)).
   - One asset serves every theme and every future theme, stays sharp, and matches the "every colour is a variable" rule.
   - Mockup v2 shows the same acanthus corner as sage-and-gold watercolour in Papyrus and as a gold mask in Dark (§10).
2. **Scenes: full-colour pictures.**
   - The vignettes, horizons, the moon, smoke and wisteria. Each is a WebP or AVIF with its edges already feathered to
     transparent, one set per theme.
   - On the light themes, a cream-ground scene can also be laid on with
     [`mix-blend-mode: multiply`](https://developer.mozilla.org/en-US/docs/Web/CSS/mix-blend-mode), so its paper
     disappears into ours. Use that only on small, fixed elements, never on the scrolling sheet (rule 5).
   - Dark uses dark-ground scenes (image 6) as they are.
3. **Textures: small tiles.** For example a 256 px laid-paper or watercolour-grain tile, repeated, with its contrast
   lowered beforehand.

### 6.2 Variables

Per theme in `src/styles/global.css`, next to the colours. This follows the rule that every colour lives there; art URLs
join them, so components still use only `var()`.

```css
:root {
	--ornament: …;            /* line colour of masks */
	--ornament-soft: …;       /* second ink, e.g. lilac leaves, gold highlights */
	--art-opacity: 1;         /* global dial; "Margins" lowers it for scenes */
	--art-texture: url(…);    /* window texture tile, or none */
	--art-horizon: url(…);    /* bottom-of-window band */
	--art-hang: url(…);       /* top-corner hanging art (wisteria, smoke), or none */
	--art-head: url(…);       /* headpiece vignette */
	--art-tail: url(…);       /* tailpiece */
	--art-empty: url(…);      /* empty-song scene */
	--art-boot: url(…);       /* loading screen */
	--art-corner: url(…);     /* mask */
	--art-rule-mark: url(…);  /* fleuron mask at the centre of rules */
	--art-edge: url(…);       /* vertical vine mask */
}
[data-art='margins'] { --art-texture: none; --art-horizon: none; --art-hang: none; --art-head: none; --art-tail: none; … }
[data-art='off'] { … every --art-* is none … }
```

`App.svelte` sets `data-art` on the root from `app.settings.artwork`, the same way it sets `data-theme`.

### 6.3 Where the files go

- Put shipped art in `src/assets/art/<theme>/…` and the shared masks in `src/assets/art/masks/…`. Reference them with
  relative `url()` in `global.css`, so Vite hashes and bundles them.
- `design/moodboard/` stays reference material and is never imported.
- Browsers fetch a CSS background image only when a rule using it applies, so the art of inactive themes isn't loaded.

### 6.4 Reserved space and narrow windows

- Draw art only in `::before` and `::after` pseudo-elements, or in absolutely positioned `aria-hidden` elements, with
  `pointer-events: none`. Then clicks always reach the score and controls.
- Give the sheet a padding equal to the corner size (§5.5), and give the window gutters a minimum width before any
  horizon or hanging art shows.
- Use container queries on the score area:
  - Under about 900 px wide: corners only.
  - Under about 720 px: no art, only rules.
- Check at 1440 × 900, 1280 × 800, 1100 × 760 and 720 px wide, and at 125% zoom.

### 6.5 Budget

- No more than about 600 KB of art per theme, plus the masks (a few KB as SVG).
- Use `loading`/`decoding="async"` for any `<img>`.
- Don't animate size or position on big images. The only motion is the opt-in birds and moon, which move with
  `transform`.

### 6.6 Accessibility

- All art is decorative: CSS backgrounds, or `alt=""` with `aria-hidden="true"`.
- Run the contrast check from idea 4c against every surface the art can show behind.
- Never convey state only through art. A selected theme card also shows a check or "(current)".

### 6.7 Tests

- **Playwright** (already used in `test/e2e`): take screenshots of Notate, Tab, Settings, Mixer, the Synth Engine and the
  loading screen in each theme and each Artwork level, at 1440 and 1100 px.
- **No overlap:** a script that fails if any art element's bounding box intersects alphaTab's rendered systems or any
  `button`, `input`, `select` or `[role=toolbar]`.
- **Synth Engine diff:** compare pixels below the Preset card in the screenshots before and after. Only the glow colour
  may change (§5.8).

## 7. Preparing the art

### 7.1 Crops already made

[moodboard/crops](moodboard/crops) holds 37 crops, named `<image>--<part>.jpg`: corners, rules, vignettes, motifs and
textures. [moodboard/cutouts](moodboard/cutouts) has automatic background removal of 15 ornament crops, each as a colour
PNG and a one-colour `--mask.png`.

The cutouts were keyed by distance from the paper colour, which is rough. Mockup v2 shows faint square edges and a stray
bar in the birds. Redo them by hand before shipping.

### 7.2 Workflow for each asset

1. Choose a crop.
2. Clean the paper away in an editor, or for line ornaments trace them to SVG (Inkscape's Trace Bitmap, or potrace).
3. Feather the edges of scenes so they fade to transparent.
4. Export at 1× and 2×, as WebP or AVIF for scenes and SVG for masks.
5. Name them by slot, e.g. `art/papyrus/head.webp` or `art/masks/corner.svg`.
6. Add them to the variables in §6.2.

### 7.3 Licences

**Until this is settled, ship none of the mood board.** The images came from the web with no source or licence.

- Several look like Pinterest re-posts or AI-generated pictures (5, 6, 10, 11, 12, 14, 15).
- 8 and 13 are signed paintings, with inscriptions and the artists' seals.
- 1 looks like a 19th-century watercolour, perhaps in the manner of [John Ruskin](https://en.wikipedia.org/wiki/John_Ruskin)
  (d. 1900). That is not verified; find the original before relying on it being public domain.

Routes to art the app can ship:

- **Public-domain and open-access museum collections**, with high-resolution downloads and no restrictions:
  - [Rijksmuseum](https://www.rijksmuseum.nl/en/research/conduct-research/data/policy)
  - [The Met Open Access](https://www.metmuseum.org/about-the-met/policies-and-documents/open-access)†
  - [Smithsonian Open Access](https://www.si.edu/openaccess)†
  - [National Gallery of Art](https://www.nga.gov/artworks/free-images-and-open-access)†

  These hold botanical watercolours, Japanese and Chinese landscape scrolls, and 19th-century landscape watercolours that
  match this board.
- **Ornament and botanical plates:**
  - The [Biodiversity Heritage Library](https://www.biodiversitylibrary.org/)† (botanical illustration).
  - Owen Jones' *The Grammar of Ornament* (1856), on [Project Gutenberg](https://www.gutenberg.org/ebooks/search/?query=grammar+of+ornament).
  - William Morris's ivy, willow and acanthus patterns (Morris died in 1896).
- **Commissioned or own art**, which can be painted to the exact slots in §6.2.

Check each item's own rights statement. "Public domain" for a painting doesn't always cover a museum's photo of it, which
is why open-access programmes say so explicitly.

† Fetched pages refused automated requests (403/429), so the page wasn't read; the link is the programme's known address.
Open it to confirm the terms.

## 8. Phases

Stop after any phase; each one stands on its own.

1. **Foundations (low risk). Built 2026-12-28 as the ornament prototype in §0, moved into the components, except the
   Artwork setting, which is still to do:**
   - The variables and the Artwork setting (with `data-art`).
   - Sheet padding and window gutters.
   - Ornament rules on the top bar, status bar and headings.
   - Mask corners on the sheet, the Settings cards and the Preset card.
   - Flat window tabs with the ornament underline.
   - No scenes. Needs: one mask set, cleaned (§7).
2. **Scenes:** the loading screen, the empty-song vignette, the headpiece and tailpiece, and the window horizon and hanging
   art. Needs: licensed scenes per theme.
3. **Theme palettes:** Light to cream and teal (§4.2), Dark to warm near-black (§4.3), and Papyrus with idea 4b. The
   theme preview cards in Settings. Per-theme instrument colours from idea 4c. Optionally the Ink wash theme.
4. **Small delights:** birds in the loading screen, the moon's slow drift, the rabbits easter egg, and the panel side-tab
   motifs. All of it behind Animations and Artwork = Full.

## 9. To decide

- **Light:** rework it into "Wisteria morning" (§4.2), or keep it plain white and add the garden look as a fourth theme?
  Default: rework it, and keep a plain look available through Artwork = Off. That keeps SPEC's three themes.
- **Default Artwork level:** Margins or Full? Default: Margins, until the scenes are licensed and tuned.
- **A fourth Ink wash theme:** only if asked.
- **Art source:** museum open-access, commissioned or own. Pick before phase 2.
- **Wider gutters:** cap the sheet width (about 1280 px) so wide windows show margin art? Default: yes.

## 10. Files in design/moodboard

| Folder                               | What                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| [originals](moodboard/originals)     | The 13 images, renamed `NN-name.jpg` (numbers as in §1). Reference only (§7.3).                        |
| [crops](moodboard/crops)             | 37 crops of corners, rules, vignettes, motifs and textures.                                            |
| [cutouts](moodboard/cutouts)         | Rough automatic background removal of 15 ornament crops: colour PNG and one-colour `--mask.png`.       |
| [mockups](moodboard/mockups)         | `now--<theme>-<page>.png`: the app as it looked on 2026-12-28 at 1440 × 900. Mockups described below.  |

The `now--` screenshots were taken from the web build with the theme attribute set directly. In the Papyrus and Light
ones, Settings shows "Dark (night)" as selected; ignore that.

**First mockups (rejected).** Flat images made by layering crops on screenshots. The owner found them nonsensical, like
pictures pasted mid-page (§0). They're kept only as a record of what not to do. Use the ornament prototype's screenshots in
`mockups/ornament/` instead.

- `papyrus-notate-mockup.png` (v1): what goes wrong.
  - The crops' own paper shows as boxes.
  - The top-left corner collides with the "1+1+1+1" label and the first staff.
  - The vignette is large and too close to the music.
- `papyrus-notate-mockup-v2.png`: about 62 px cut-out corners in the sheet's corners, a smaller Tuscan vignette as a
  tailpiece after the last system, a fleuron in the header rule, and a wisteria sprig by the side tabs. The corners still
  touch the first staff, which shows the sheet padding has to grow (§5.5).
- `dark-notate-mockup.png` (v1): a full-width foliage band at the bottom of the sheet. It is too strong, and it would sit
  under staves once the song grows (rule 1).
- `dark-notate-mockup-v2.png`: the same acanthus corners as a gold one-colour mask (§6.1), and the foliage reduced to a
  faded tailpiece with a rabbit. The stray bar by the birds at top right is a cutout flaw, not a design.
