# MIDI guitar notation app spec

Dec 18, 2026 · @Jonny

## Overview

A cross-platform notation app that records a MIDI guitar live into standard notation and tab, built for progressive rock and metal writing in odd meters and tuplets. It runs standalone and exports Guitar Pro (.gp) and MIDI (.mid) files.

- **User:** a guitarist who writes in Guitar Pro on Windows. Developer works on Mac.
- **Input device:** Rock Band 3 Fender Mustang Pro-Guitar (MIDI out, one channel per string).
- **Headline feature:** real-time recording to notation and tab. Guitar Pro’s MIDI capture is step-by-step only, not real time.
- **Second feature:** fast keyboard entry with hotkeys, and tuplets and odd meters that are quick to create and change.

**Non-goals for v1:** replacing Guitar Pro’s full feature set, print engraving quality, our own synth (alphaTab handles playback until then). Multi-instrument scores were a non-goal; they are now specified under [Instruments](#instruments).

## Notes for the builder

This spec is the source of truth. Build phases gives a suggested order. If you find a good reason to build in a different order, trust your judgment and note why in DECISIONS.md. Every step should run, and every engine rule should have a test.

- **Language:** TypeScript throughout. Engine tests with Vitest.
- **Open questions** at the end each carry a working default. Build with the default and flag it; don’t block.
- **Two running files** at the repo root: `CONTROLS.md` (see Controls log) and `DECISIONS.md`, one line per decision this spec didn’t make.
- **Notate and Tab are two views of one score.** An edit in either shows in both.
- **Shortcuts:** “Mod” means Ctrl on Windows and Cmd on Mac. Match keys by `KeyboardEvent.code`, so Alt/Option combinations work on Mac.
- **Project on disk:** a folder holding `score.xml` and a `takes/` folder.
- **App name:** not chosen yet. Use a placeholder.

## Time model

All time is stored as exact fractions of a whole note, never ticks or frames. Positions are computed from structure; ticks exist only at playback time.

- **Duration:** a rational number. Quarter = 1/4, dotted eighth = 3/16, eighth inside a 3:2 tuplet = 1/8 × 2/3 = 1/12.
- **Measure:** a time signature (numerator/denominator, any values, e.g. 23/16) plus an optional beat grouping (e.g. 8+8+7). Grouping drives beaming and the click accents.
- **Tempo and meter changes:** BPM and time signature can change at any measure. Tempo can also change mid-measure.
- **Tuplet:** a container with ratio N:M meaning “N of the inner unit in the time of M”. Containers nest without limit in the source format.
- **Measure fill:** each measure knows its capacity. The engine reports underfull and overfull measures.

### Tuplet rules

- The written notes keep their written values. The tuplet scales their real length by M/N.
- Default M is the largest power of two below N: 3:2, 5:4, 6:4, 7:4, 9:8, 11:8, 13:8. A duplet is 2:3. Any ratio can be typed, e.g. 5:3 or 7:8.
- The unit is the smallest standard note value u where N × u is at least the selection’s written length. Rests pad the tuplet out to N units.
- Examples: 8th + 16th + 16th + 8th (three 8ths), press 3 → an 8th-note triplet lasting one quarter. The same notes, press 5 → five 8ths (two rests added) in the time of four 8ths, a half note. A quintuplet lasting one quarter is five 16ths.
- Nesting: select notes inside an existing tuplet and press a number again.

### Ties across barlines

When a note is longer than the space left in its measure, it is drawn split at the barline into standard note values, tied. The source keeps one logical note, so changing the meter re-splits it correctly. Ties the user adds with T are separate: they join two distinct notes of the same pitch.

## Source format

Our own lean XML is the source of truth. Every view (notation, tab, playback, .gp export) renders from it. A draft:

```xml
<score version="0.1">
  <tuning id="drop-d" strings="D2 A2 D3 G3 B3 E4"/>
  <track name="Guitar" tuning="drop-d">
    <measure time="23/16" group="8+8+7" bpm="140">
      <note dur="1/8" str="6" fret="0" accent="true"/>
      <tuplet n="3" m="2">
        <note dur="1/8" str="5" fret="2"/>
        <note dur="1/16" str="5" fret="4" tech="h"/>
        <note dur="1/16" str="5" fret="2" tech="p"/>
        <note dur="1/8" str="4" fret="0"/>
      </tuplet>
      <tuplet n="5" m="4">
        <note dur="1/16" str="3" fret="2"/>
        <tuplet n="3" m="2">
          <note dur="1/32" str="3" fret="4"/>
          <note dur="1/32" str="3" fret="5"/>
          <note dur="1/32" str="3" fret="4"/>
        </tuplet>
        <rest dur="1/16"/>
      </tuplet>
      <!-- ... -->
    </measure>
    <measure time="17/16" group="4+4+4+5"/>
  </track>
</score>
```

- **Notes store string and fret (`str`, `fret`).** Pitch is derived from the tuning. The Mustang reports the string exactly, so tab never has to guess a fingering.
- **`dur` is the written duration.** Real length comes from the enclosing tuplets.
- **Techniques (`tech`):** `h` hammer-on, `p` pull-off, `sl` slide, later bends and mutes.
- **Chords:** a `<chord dur="...">` holding several string/fret pairs.
- **The notes are what's written; the tab is how to play them.** Transposing (the toolbar's Transpose menu: up or down
  a half step, on the selection or the whole score) and changing the tuning keep the pitches and re-finger the tab, with
  no option to pick. Re-fingering keeps each note on its string when the new fret is playable, so a transposed shape
  slides along the neck; a note changes string only when it must. (Until 2026-12-29 transpose had "keep shapes" and the
  tuning had "keep frets"; both are gone.)
- **No pitch is refused for being out of range.** A note the tuning can't reach is written anyway, on the string it is
  nearest to: below the lowest open string its fret is negative (−1 a half step too low), past the highest fret it is
  that fret number. Tab draws those frets in the theme's error red, the status bar says how many there are, and they
  play and export at their real pitch. Only a chord with more notes than strings is refused.
- **♯ and ♭** on the toolbar raise or lower the selected notes a half step, spelled as a sharp or flat (as Mod+Up / Mod+Down).

* **Key signature:** a measure attribute, e.g. `key="2#"` or `key="3b"`, in force until changed. It drives scale steps (Up/Down in Notate) and spelling.
* **Spelling:** sharps or flats follow the key signature; a note’s `spell` attribute (e.g. `spell="Gb"`) overrides.
* **Tempo:** `bpm` on a measure, or `<tempo at="3/16" bpm="152"/>` inside a measure for a change partway through.
* **Clef:** guitar tunings use treble clef an octave down (8vb); bass tunings use bass clef 8vb.
* **Take link:** notes committed from a recording carry `take="<take id>"`, for Re-render.

## Layout and theming

A top transport bar, the score in the middle, and toggleable panels on the right. The transport takes its look from Ableton.

- **Top bar:** BPM, time signature (with grouping), Record, Play, Stop. Both BPM and time signature apply from the selected measure on, since the source allows changes mid-song.
- **Top bar layout:** from the top: the window tabs, the song's name and the file buttons, then the transport (BPM to Click) on the bottom row, centred, with the song's name centred above it (the same middle). On a wide window the tabs, the name and the file buttons share the top row. When that doesn't fit, the tabs and the file buttons share the top row and the name has the next row to itself; on the narrowest windows the file buttons get a row of their own too. When their row is too narrow, New, Open, Save and Save As fold into a **File** menu beside Export. The layout is picked by measuring the groups, so text size and the song's name are allowed for.
- **One transport.** Record, Play, Stop and Space act on whatever is playing (the score, or the Record tab's arrangement), from any window tab, and what is playing keeps playing when the tab changes; with nothing playing, Play starts the tab in front's (the arrangement on Record, the score elsewhere). Recording always happens on the Record tab: Record on Notate or Tab goes there and records from the selected measure.
- **Right panels (each toggles open and closed):** Tuning, Mixer. While a take is being rendered, Render take (with Velocity in it) has the side to itself.
- **Theme:** every color is a CSS variable in one global stylesheet. Themes swap the variable set. Default theme is dark (“night”).
- **Spacing:** fluid space scale from [Utopia](https://utopia.fyi/space/calculator?c=360,18,1.2,1240,20,1.25,5,2,&s=0.75%7C0.5%7C0.25,1.5%7C2%7C3%7C4%7C6,s-l&g=s,l,xl,12): 18px base at 720px wide, 20px base at 1920px wide. Grid uses s, l, xl with 12 columns.

**Windows:** five, switched from tabs in the top bar: Notate, Tab, Record, Synth Engine, Settings.

1. **Notate** (main): standard notation, editing, live recording.
2. **Tab:** tablature, editing, live recording.
3. **Synth Engine:** empty in v1.0. Playback runs through alphaTab until our own engine exists.
4. **Settings:** MIDI device, theme, default grouping size, other preferences.

The Tuning and Mixer panels, and Render take, open on the right of Notate and Tab.

### Themes

Three themes shipped first: Light, Dark (the default, “night”), and Papyrus. Five more followed, each drawn from a painting the owner chose (2026-12-29): Rosesmoke, Ink Moon, Heathermist, Jade Pavilion and Mossbrook, and Papyrus was repainted from a watercolour. A theme is a `data-theme` attribute on the root element that swaps CSS variables; nothing else changes. The list (names, order, which are dark) is `src/ui/themes.ts`. Settings shows them in the owner's order (2026-12-29): Light, Dark (night), Jade Pavilion, Heathermist, Mossbrook, Ink Moon, Rosesmoke, Papyrus, Charcoal, Silverpoint.

| Theme | Background | Surface | Border | Text | Primary | Display font |
| --- | --- | --- | --- | --- | --- | --- |
| Light | #f7f2e8 | #fbf8f1 | #6d7480 | #000000 | #4b6870 | MedievalSharp |
| Dark (default) | #141113 | #1b1719 | #6e6457 | #ffffff | #f4e99f | MedievalSharp |
| Jade Pavilion | #dcd8cb | #ebe8de | #5f6656 | #22261f | #34604f | MedievalSharp |
| Heathermist | #ebe5ea | #f6f1ef | #807386 | #2e2833 | #6a567a | MedievalSharp |
| Mossbrook | #d8ddd6 | #e8ebe4 | #5d6a58 | #21271e | #4a6135 | MedievalSharp |
| Ink Moon (dark) | #13171f | #1a1f29 | #5f6b80 | #eef1f6 | #dfe6f1 | MedievalSharp |
| Rosesmoke (dark) | #161417 | #1e1b20 | #786676 | #f4ede9 | #eba9c7 | MedievalSharp |
| Papyrus | #e8dec3 | #f5eed8 | #8a7c58 | #38321f | #4f5e32 | MedievalSharp |
| Charcoal (dark) | #151515 | #1c1c1c | #6c6c6c | #f2f2f2 | #e6e6e6 | MedievalSharp |
| Silverpoint | #e9e9e9 | #f4f4f4 | #707070 | #1c1c1c | #474747 | MedievalSharp |

- **Rosesmoke:** a charcoal wood at night with a plume of pink smoke, green and gold leaves. Pink primary and trace,
  green ornaments with pink blossoms.
- **Ink Moon:** blue ink washed over a gorge under a full moon. Moon-white primary, pale blue trace, silver-blue
  ornaments with a vermilion seal for the second ink.
- **Heathermist:** a heather moor dissolving into haze. Lavender and mauve. Its page is a painted wash (`--wash`:
  sunlit cream above, lavender below) rather than a flat colour.
- **Jade Pavilion:** a blue-green landscape on silk. Jade primary and trace, seal-red headings, temple-timber rollers,
  blossom-pink second ink. Its page is a wash too: mist at the top, a blush of blossom low on the left, jade below.
- **Mossbrook:** a misty stream over mossy boulders. Moss primary, lupine-violet trace and blossoms. Its page is a
  wash: fog at the top, lupines low on the left, moss below.
- **Charcoal** and **Silverpoint** (greyscale, dark and light): every theme colour a neutral grey, the first
  instrument middle grey (a shade lighter on Charcoal's black screens, darker on Silverpoint's white ones). Instruments
  2–32, the effects' own colours and the error red stay in colour.
- **Papyrus** (repainted): a watercolour on old paper. Cream parchment, a sage-and-moss primary, trace and ornaments,
  coral blossoms, a taupe frame.

The dark themes share Dark's rules: dark screens with glowing traces and neon instrument colours. The
light ones have pale screens and darker instrument colours like Light. Every theme keeps text at 4.5 : 1 or more on its
page and the trace at 3 : 1 or more on its screen.

**Instrument colours per theme** (IDEAS 4c, built 2026-12-29). An instrument keeps its colour slot (1–32) in every
theme; the slot is a hue family. Slot 1 is each theme's own trace colour (`--glow-theme`). In the dark themes slots
2–32 are the neon. In the light themes each slot is an **ink** generated by `scripts/inks.py` into a marked section of
`global.css`:

- at least 3 : 1 against that theme's page, surface, sheet and screen, darkened only as far as needed (Light keeps
  every colour that already passed);
- in the painted themes (Papyrus, Heathermist, Jade Pavilion, Mossbrook) a pigment: a little less chroma and a tint
  toward the theme's own ink;
- slots 2–8 set apart from every earlier slot, by the smallest mix of darkening and turning the hue: at least 8
  (oklab distance × 100) in full colour and 4 as a deuteranope sees them.

The appearance test checks 3 : 1 for every slot in every theme, and that slots 1–8 stay apart in the light themes.

Light and Dark changed in the visual overhaul (2026-12-28, [design/VISUAL.md](design/VISUAL.md) §0): Light from white with a
cyan primary to cream with a teal one, Dark from pure black to a warm near-black. The stylesheet below is the original
source; `src/styles/global.css` has the current values.

**Ornaments.** Each theme has an ornament ink (`--orn`: blue-grey in Light, gold in Dark, sage in Papyrus; the newer themes' are listed above), a second ink
(`--orn-soft`) and a hairline (`--orn-line`). Ornaments are small SVGs in `src/assets/art`, used as CSS masks so they take
the theme's ink:

- A double hairline rule under the top bar, mirrored above the status bar.
- A swash under the open window tab, which has no box.
- The transport as a rounded cartouche with a scroll at each end.
- Sprigs either side of the song's name.
- Lozenges between toolbar groups.
- Instrument tabs as bookmark ribbons with an ivy-leaf swatch, and side tabs with an ivy leaf.
- Corner flourishes on the score sheet, Settings' section cards and the Preset card, and turned knobs on the sheet's
  rollers.
- A vine in each gutter beside the sheet, only when the score area is wider than about 1250 px.

**Controls** follow the toolbar's look everywhere (`global.css`):

- Buttons and dropdowns have a hairline in the ornament ink (`--orn-line`) and 4 px corners (`--radius`). Hovering brightens the
  hairline to `--orn`. A chosen button is filled with the primary colour and has a thin inner frame in the page colour.
  Dropdowns draw their own chevron.
- Fields you type into are paper to write on: the sheet's colour (`--field`), sunk a little, edged in the theme's border ink
  (`--field-edge`, 3 : 1 or more on the page). Typing turns the edge to the primary colour with a soft ring (`--focus-ring`).
- Cards, tiles and fieldsets have 6 px corners (`--radius-card`).
- Fields edited in place (the song name, an instrument's name) keep an outline in the primary or instrument colour, and
  the BPM box stays an underline in the transport cartouche. The Synth Engine's selected states keep their glow.
- Dark themes set `color-scheme: dark`, so the browser's own parts (number arrows, scrollbars, open dropdown lists) are
  dark too.

Settings' theme buttons are preview cards painted in their own theme. All of it is static: nothing repaints while editing
or playing.

### Fonts

Two font roles. Display text (titles, window names, styled labels) uses the theme’s display font. Controls and functional text use a mono font at small size.

- **Display:** MedievalSharp in every theme (bundled), with Metamorphous as the fallback. Light and Dark used Papyrus until the visual overhaul; it is a commercial font that can’t be bundled.
- **Controls:** SF Mono where installed on a Mac. Apple’s license doesn’t allow bundling it or using it on Windows, so the app bundles an open-licensed lookalike (Geist Mono) as the fallback, with Roboto Mono after it.
- **Bundled fonts:** Metamorphous, MedievalSharp, Geist Mono, Roboto Mono. All open-licensed.
- **Size:** controls use `--step--2` (12.5 → 12.8px), the nearest step to “SF Mono 11”.
- **Font scale:** Settings › Appearance › Text size (a dropdown, 70% to 130% in steps of 5; 110% by default) scales text in every theme; themes don't change it. Until 2026-12-29 the Dark and Papyrus themes scaled text by 1.1 and the others didn't. Apply it to font sizes only, not to the root font size, or every Utopia space value grows too.

```css
:root {
  /* Light */
  --bg: #ffffff;
  --surface: #dddddd;
  --border: #000000;
  --border-radius: 0;

  --primary: #18d8fc;
  --secondary: #fff5af;
  --accent: #386399;
  --bad: #f61828;
  --button-hover: color-mix(in srgb, var(--bg) 70%, var(--primary));
  --selection: color-mix(in srgb, var(--primary) 25%, transparent);

  --text: #000000;
  --text-mute: #000000aa;
  --a: #004444;
  --a-visited: #440044;

  --font-display: 'Papyrus', 'Metamorphous', serif;
  --font-ui: 'SF Mono', 'Geist Mono', 'Roboto Mono Variable', ui-monospace, monospace;
  --font-scale: 1;
}

[data-theme='dark'] {
  --bg: #000000;
  --surface: #131318;
  --border: #777777;
  --primary: #f4e99f;

  --text: #ffffff;
  --text-mute: #ffffffaa;
  --a: #00dddd;
  --a-visited: #dd00dd;

  --font-scale: 1.1;
}

[data-theme='papyrus'] {
  --bg: #d6c7a6;
  --surface: #f9f4ce;
  --border: #814718;

  --primary: #995241;
  --secondary: #575b32;
  --accent: #386399;
  --bad: #f61828;

  --text: #362e23;
  --text-mute: #362e23aa;
  --a: #4f9200;
  --a-visited: #386399;

  --font-display: 'MedievalSharp', serif;
  --font-scale: 1.1;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: calc(var(--step--2) * var(--font-scale));
}

h1, h2, h3, h4, h5, h6, .styled {
  font-family: var(--font-display);
}

button, select, input {
  font: inherit;
  color: var(--text);
  background: var(--bg);
  border: 2px solid var(--border);
  border-radius: var(--border-radius);
  padding: var(--space-3xs) var(--space-2xs);
}

button:hover, select:hover {
  cursor: pointer;
  background: var(--button-hover);
}
```

Changes from the source stylesheet: `--accent` and `--bad` defined in every theme; `--font` split into `--font-display` and `--font-ui`; layout margin and padding replaced by Utopia space variables; debug borders and the unused hacker-theme rule dropped. Score colors (staff lines, noteheads, selection, playhead, record cursor) come from these same variables and are passed into alphaTab’s rendering settings.

### Fluid scaling

The whole app scales with the window, through one Utopia system for type, space, and grid. Every size grows smoothly between a small and a large window, with no breakpoints.

| Setting | Min window | Max window |
| --- | --- | --- |
| Window width | 720px | 1920px |
| Base size (step 0, space s) | 18px | 20px |
| Type scale ratio | 1.2 (minor third) | 1.25 (major third) |
| Type steps | −2 to 5 | −2 to 5 |
| Grid | 12 columns, gutter s → l | column width xl |

- **How it works:** each variable is a `clamp()`. Below 720px wide it holds the min value, above 1920px the max, and in between it interpolates. The range fits real desktop windows.
- **Ratios differ at each end.** Headings grow more than body text on a big window (1.25 vs 1.2), so the size contrast opens up as space allows.
- **Space** is a multiple of the base: 3xs 0.25, 2xs 0.5, xs 0.75, s 1, m 1.5, l 2, xl 3, 2xl 4, 3xl 6. Pairs like `s-l` (18px → 40px) flex much harder than single steps; use them for padding and gutters.
- **Rule:** no hard-coded px or rem for type or spacing anywhere in the app. Only `--step-*` and `--space-*` variables.

Space scale, as output by the [Utopia space calculator](https://utopia.fyi/space/calculator?c=720,18,1.2,1920,20,1.25,5,2,&s=0.75%7C0.5%7C0.25,1.5%7C2%7C3%7C4%7C6,s-l&g=s,l,xl,12):

```css
/* @link https://utopia.fyi/space/calculator?c=720,18,1.2,1920,20,1.25,5,2,&s=0.75|0.5|0.25,1.5|2|3|4|6,s-l&g=s,l,xl,12 */

:root {
  --space-3xs: clamp(0.3125rem, 0.3125rem + 0vw, 0.3125rem);
  --space-2xs: clamp(0.5625rem, 0.525rem + 0.0833vw, 0.625rem);
  --space-xs: clamp(0.875rem, 0.8375rem + 0.0833vw, 0.9375rem);
  --space-s: clamp(1.125rem, 1.05rem + 0.1667vw, 1.25rem);
  --space-m: clamp(1.6875rem, 1.575rem + 0.25vw, 1.875rem);
  --space-l: clamp(2.25rem, 2.1rem + 0.3333vw, 2.5rem);
  --space-xl: clamp(3.375rem, 3.15rem + 0.5vw, 3.75rem);
  --space-2xl: clamp(4.5rem, 4.2rem + 0.6667vw, 5rem);
  --space-3xl: clamp(6.75rem, 6.3rem + 1vw, 7.5rem);

  /* One-up pairs */
  --space-3xs-2xs: clamp(0.3125rem, 0.125rem + 0.4167vw, 0.625rem);
  --space-2xs-xs: clamp(0.5625rem, 0.3375rem + 0.5vw, 0.9375rem);
  --space-xs-s: clamp(0.875rem, 0.65rem + 0.5vw, 1.25rem);
  --space-s-m: clamp(1.125rem, 0.675rem + 1vw, 1.875rem);
  --space-m-l: clamp(1.6875rem, 1.2rem + 1.0833vw, 2.5rem);
  --space-l-xl: clamp(2.25rem, 1.35rem + 2vw, 3.75rem);
  --space-xl-2xl: clamp(3.375rem, 2.4rem + 2.1667vw, 5rem);
  --space-2xl-3xl: clamp(4.5rem, 2.7rem + 4vw, 7.5rem);

  /* Custom pairs */
  --space-s-l: clamp(1.125rem, 0.3rem + 1.8333vw, 2.5rem);
}
```

Type scale, computed from the same settings. Provisional until replaced with the [Utopia type calculator](https://utopia.fyi/type/calculator?c=720,18,1.2,1920,20,1.25,5,2,&s=0.75%7C0.5%7C0.25,1.5%7C2%7C3%7C4%7C6,s-l&g=s,l,xl,12)’s own output, since Utopia rounds some values:

```css
:root {
  --step--2: clamp(0.7812rem, 0.77rem + 0.025vw, 0.8rem);        /* 12.5px → 12.8px */
  --step--1: clamp(0.9375rem, 0.9rem + 0.0833vw, 1rem);          /* 15px → 16px */
  --step-0: clamp(1.125rem, 1.05rem + 0.1667vw, 1.25rem);        /* 18px → 20px */
  --step-1: clamp(1.35rem, 1.2225rem + 0.2833vw, 1.5625rem);     /* 21.6px → 25px */
  --step-2: clamp(1.62rem, 1.4201rem + 0.4442vw, 1.9531rem);     /* 25.92px → 31.25px */
  --step-3: clamp(1.9438rem, 1.6453rem + 0.6633vw, 2.4413rem);   /* 31.1px → 39.06px */
  --step-4: clamp(2.3325rem, 1.9009rem + 0.9592vw, 3.0519rem);   /* 37.32px → 48.83px */
  --step-5: clamp(2.7994rem, 2.19rem + 1.3542vw, 3.815rem);      /* 44.79px → 61.04px */
}
```

**Grid:** 12 columns with `--space-s-l` gutters. At max size, columns are xl (60px) and gutters l (40px): 12 × 60 + 11 × 40 = 1160px, about 1240px with outer gutters. On a 1920px window that leaves spare width, so the score area should fill the window rather than sit in the centered grid. Confirm against the [Utopia grid calculator](https://utopia.fyi/grid/calculator?c=720,18,1.2,1920,20,1.25,5,2,&s=0.75%7C0.5%7C0.25,1.5%7C2%7C3%7C4%7C6,s-l&g=s,l,xl,12).

**Viewport or container.** Utopia can scale against the window (`vw`) or a container (`cqi`). With side panels opening and closing, container-relative sizing would let the score area rescale when a panel opens, not only when the window resizes.

## Keyboard and mouse editing

Notate and Tab give Up/Down and the number keys different jobs, so Guitar Pro habits carry over in Tab. “Mod” is Ctrl on Windows and Cmd on Mac; on Mac, Ctrl+arrows belong to the system (Mission Control).

| Input | Notate | Tab |
| --- | --- | --- |
| Click a note | Select it | Same |
| Click past the last note | Place a note there | Same |
| Shift-click another note | Select the range, shown with a translucent rectangle | Same |
| Up / Down | Move one scale step, following the key signature | Move to the string above / below (as in Guitar Pro) |
| Shift + Up / Down | Move one octave | Fret up / down one on the same string (10 → 11 → 12) |
| Mod + Up / Down | Move one half step | — |
| Left / Right | Previous / next note; creates a note when moving past the end | Same |
| Shift + Left / Right | Shorter / longer note value (quarter → 8th → 16th…) | Same |
| + / − | — | + longer, − shorter (as in Guitar Pro) |
| A–G | Enter that pitch at the cursor, in the octave nearest the previous note; a tritone rounds up | — |
| 0–9 with one note selected | — | Type a fret number |
| 0–9 with a range selected | Open the tuplet box; type N or N:M, Enter applies | Same |
| . | Toggle dotted | Same |
| T | Tie to the next note | Same |
| R | Turn the selected note into a rest (as in Guitar Pro) | Same |
| Delete / Backspace | Delete the selected notes, leaving rests | Same |
| / and Shift + / | Break the beam before the note / join a beam across a group | Same |
| Mod + T | Meter and grouping box | Same |
| Alt + G | Cycle the grouping of the selected measures | Same |
| Mod + K | Key signature box (as in Guitar Pro) | Same |
| Space | Play / stop | Same |
| Mod + Z / Mod + Shift + Z | Undo / redo | Same |
| Mod + C / Mod + V | Copy / paste the selection | Same |
| Mod + S | Save the project | Same |

- **Barlines are automatic.** When a measure fills, the next note starts the next measure. A note longer than the space left is split and tied across the barline.
- **Hotkey conventions** follow MuseScore where they match (`.` dot, `T` tie), so they feel familiar.

### Meter and grouping entry

Meter and grouping are typed together in one box, in additive time-signature form (8+7+8/16).

- **Open the box:** Mod+T (Guitar Pro uses Ctrl+T) with a measure or range selected. Clicking the time signature in the top bar, or the grouping numbers above a measure, opens the same box.
- **Scope:** Enter applies to the selected measures only. Shift+Enter applies from there until the next meter change.
- **Quick rotate:** Alt+G cycles the grouping of the selected measures: 8+8+7 → 8+7+8 → 7+8+8.
- **Default grouping** for a new meter: the group size set in Settings (e.g. 4 or 8), with the remainder as the last group. 23/16 with size 8 → 8+8+7. A meter already grouped earlier in the song reuses its last grouping.
- **Display:** grouping shows small above any measure where it changes. Optionally, the time signature itself shows the additive form.
- **What grouping drives:** default beaming and the click and playback accents. It doesn’t change quantizing.

| Typed | Result |
| --- | --- |
| `23/16` | 23/16 with the default grouping |
| `8+7+8/16` | 23/16 grouped 8+7+8 |
| `8+7+8` | Keeps the current meter, changes only the grouping. Must add up to the numerator, or the box shows an error |

**Beam overrides** change how notes look without changing the grouping. `/` breaks the beam before the selected note; Shift+`/` joins a beam across a group boundary. Stored on the note as `beam="break"` or `beam="join"`.

## Live recording

Recording captures exact timing into a take file. Turning a take into notation is a separate render step: the user picks a quantize grid, sees the notation build in front of them, and commits it to the score.

- **Input mapping:** the Mustang is expected to send each string on its own MIDI channel, high E = channel 1 through low E = channel 6 (confirm in build step 2). Fret = incoming note − the Mustang’s open-string note for that channel. Sounding pitch then comes from the selected tuning.
- **Chords:** notes on different strings arriving within a short window (start at \~30 ms, adjustable) become one chord.
- **Hammer-ons and pull-offs:** recorded in Synth Mode, where fretting without strumming sounds a note. Written as a slur marked H or P, the standard notation. A tie only joins two notes of the same pitch.
- **Accents are heard:** playback gives accented notes full velocity (127) and others forte (95), so a note without an
  accent plays at 0.65 of an accented one's level, set per note before the effects.
- **Accents:** velocity above a threshold marks the note accented. Hammer-ons and pull-offs are never marked accented: in Synth Mode they reuse the velocity of the last strum.
- **Defaults need experiments first:** log what the Mustang actually sends in Strum and Synth Mode before setting chord window, legato detection, and accent threshold.

Recording happens on the Record tab (Record on Notate or Tab goes there, from the selected measure). The score doesn’t update while recording; a recording becomes a clip, and Write to score opens the render step. This keeps display work from adding lag to MIDI input.

### Take files

Every recording is saved as its own small take file (kilobytes) and kept with the project, so it can be re-rendered any time.

```xml
<take id="2026-12-18T22-41-07" bpm="140" countIn="2" tuning="drop-d">
  <meter at="0" time="23/16" group="8+8+7"/>
  <note on="0.0021" off="0.2480" beat="0.0047" str="6" fret="0" vel="112"/>
  <note on="0.2133" off="0.3310" beat="0.4977" str="5" fret="2" vel="74" legato="true"/>
</take>
```

- **Times are floats:** `on` and `off` in seconds from the start, `beat` in quarter notes measured against the click’s tempo and meter.
- **Timestamps come from the MIDI events themselves**, not from when the app processes them, so app load doesn’t shift timing.
- **Everything raw is kept:** velocity, legato (no strum), string, fret. Nothing is quantized or thrown away.

**One clock for click and MIDI.** The click and count-in are scheduled on the Web Audio clock, and MIDI timestamps are converted to that clock, so `beat` values match what the player heard.

### Render step

A render panel opens after recording, with the notation previewed live as settings change. Commit writes the result into the score at the target measures.

- **Grid:** pick one or more of 1/4, 1/8, 1/16, 1/32, 1/8t, 1/16t, 1/16 quintuplet, and so on. Combinations are allowed, e.g. 1/16 + 1/8t, so the render recognizes triplets, straight notes, or both.
- **Bar structure option:** snap to the tuplets already written in the target measures.
- **With several grids,** each beat picks the grid that fits its notes best, with a bias toward the simpler one, so straight passages don’t turn into needless triplets.
- **Note lengths:** keep the played note-offs, or extend each note to the next one (legato).
- **Re-render:** committed notes remember their take. Selecting them and choosing Re-render reopens the panel with the same take.
- **Offset:** a knob from −1 to +1 measure (of the measure the render starts at), continuous, 0 by default, with ±1/16 buttons. Every note moves by it and the preview follows as it turns, so a take that starts a little early can be pushed onto the beat. The render starts at the measure the first note lands in, leaving the measures it moved out of alone. Committed with an offset, the moved take is kept as a take of its own (so Re-render brings it back).
- **Chord window (ms)** and **Velocity** are in the panel, previewed live. The grids and commit mode of a first render are the next one's defaults.
- **The panel has the side to itself** while it is open: Tuning and Mixer can't open beside it.

### Recording settings

The Recording side panel is gone (recording is on the Record tab). Count-in is on the Record tab's toolbar; the click's
volume, its accent on group starts and the legato window are in Settings › Recording; the Click checkbox stays in the
top bar; chord window, grids and commit mode are in Render take.

### Velocity

Part of Render take. Modelled on Ableton’s Velocity MIDI effect: an input range, an output range, and a curve between them, drawn as a graph. One threshold line on the output splits accented from normal notes. A live meter shows each incoming hit against the line.

## Tunings

A Tuning panel with preset cards in three groups. Selecting a card retunes the instrument: the notes keep their pitches and the tab is re-fingered (notes it can't reach turn red on Tab). Card art: placeholder images in v1; guitar and bass photos to be supplied.

| Group | Preset | Strings, low to high |
| --- | --- | --- |
| Guitar | Standard | E2 A2 D3 G3 B3 E4 |
| Guitar | Drop D | D2 A2 D3 G3 B3 E4 |
| Guitar | DADGAD | D2 A2 D3 G3 A3 D4 |
| Guitar | Open D | D2 A2 D3 F#3 A3 D4 |
| 6-string bass | All fourths (default) | B0 E1 A1 D2 G2 C3 |
| 6-string bass | Drop A | A0 E1 A1 D2 G2 C3 |
| 6-string bass | Major third on top | B0 E1 A1 D2 G2 B2 |
| 6-string bass | Guitar-style, down a fourth | B0 E1 A1 D2 F#2 B2 |
| Custom | User-defined | Any six notes, saved as new presets |

The Mustang has six strings, so every preset is six strings. Pitches are sounding pitch (C4 = middle C). Guitar presets write in treble clef 8vb, bass presets in bass clef 8vb.

## Rendering and playback

alphaTab draws notation and tab and plays audio for v1. Our engine converts the XML into alphaTab’s score model on every change.

1. Edit or record → our XML updates.
2. XML → alphaTab score model (adapter we write).
3. alphaTab renders notation and tab, and plays through its built-in synth.

- **Later:** our own playback engine (synth and sampler) reads the XML directly and replaces alphaTab audio. Rendering can stay on alphaTab.
- **Risk:** our XML can express more than alphaTab’s model, especially deep nested tuplets. The adapter flattens or warns where alphaTab can’t follow.

### Presets and samples

A Preset card sits at the top of the Synth Engine page, with two folders:

- **Browser**, split into **Default** (ships with the app) and **User** (saved on this device).
- **Recently used:** the last 10 presets used on this device.

Save preset keeps the whole sound (both synths, envelopes, sample settings, effects) under a name with tags. Search looks through names and tags. The sampler has a Samples box with **User**, **Default**, **Multi-Sample** (the multi-sampled instruments, see below) and **Recent** (last 10) folders. An audio file dropped on or loaded into the app is copied to User. "Browse in Finder / Explorer" opens the user folder.

On disk, in the user's Music folder:

```
Sea of Scribes/
  presets/user/<name>.json
  samples/user/<file>
```

### Animations

Settings › Appearance › Animations, off by default. Off: no moving dots or flowing lines on the Synth Engine page, no transitions, and during playback the playhead steps from beat to beat and the page jumps to follow it.

### Synth modulator

The waveform synth has an FM / AM modulator between its oscillator and its filter. The sampler has none.

- **Type:** FM (bends the oscillator's pitch) or AM (moves its level).
- **Wave:** sine, triangle, saw or square.
- **Pitch:** −24 to +24 semitones from the oscillator.
- **Amount:** a base amount that is always there, plus an envelope amount × the modulator's own ADSR, kept within 0–100%.
- **Off by default**, in every preset and in songs saved before it. Saved with the song in `synth.json`.

### Effects

Below the sampler on the Synth Engine page, acting on the waveform synth and sampler together, before the limiter. Stacked in signal order, each with its own switch and colour, grey while off. Off by default; saved with the song in `synth.json`, the chain's order included.

**The chain** (built 2026-12-29, IDEAS 3a): a sound starts with Pedal, Saturator and EQ in it, as before. Each effect's header has ↑ and ↓ (earlier or later in the chain) and × (take it out); the header is also a handle to drag it to another place, with a line showing where it will land. Below the stack, **Add** buttons put any effect not in the chain at the end, switched on. Each kind is in the chain at most once. An effect taken out keeps its settings, so adding it back brings them back (synth edits have no undo). With nothing in the chain the sound goes straight through.

1. **Pedal (red):** Overdrive, Distortion or Fuzz, with Gain, Bass, Mid (at 500 Hz, 1 or 2 kHz), Treble, Sub, Output, Mix and Volume. After Ableton's Pedal.
2. **Saturator (orange):** eight curves (Tube, Soft clip, Hard clip, Diode, Lin fold, Sine fold, Rectify, Crush), Drive, Output, Mix and Volume. A filter before or after the curve, as in Serum's distortion; Color and a soft clip on the output, as in Ableton's Saturator.
3. **EQ (off-white in the dark theme, near-black in the light ones, each on its theme's screen):** seven sections, left to right: high-pass, low shelf, three mid bands with variable Q, high shelf, low-pass. The high- and low-pass have their own switch (off by default), a cutoff and a resonance, at 12 dB an octave.
4. **Chorus (violet):** two copies of the sound, each delayed a few ms with the delay swayed by a slow wave (a quarter turn apart), one to each side. Rate (0.05–8 Hz), Depth, Delay (2–30 ms: short is a chorus, very short a flanger), Feedback (up to 90%), Width, Mix and Volume. Its screen draws the two copies' sway over two seconds.
5. **Delay (blue):** echoes. **Sync** (on by default) sets the time as a note value at the song's tempo, 1/1 to 1/32, straight, dotted or triplet (1/8 dotted to begin with); off, a Time knob (1 ms–2 s). Feedback (up to 95%), **Ping-pong** (the echoes bounce left and right), a Low cut and a High cut that each echo goes through again, Mix and Volume. A line under the screen says the time ("1/8 dotted at 120 BPM: 375 ms"). The tempo is the selected measure's, where playback starts; a tempo change later in the song doesn't move it. Never longer than 5 s. Its screen draws the echoes as bars.
6. **Reverb (green):** a room: Decay (0.2–12 s to fall 60 dB), Pre-delay (0–250 ms), Damping (how much faster the highs die away), Width (mono to wide), a Low cut and a High cut on what goes in, Mix and Volume. The room is made by the app (filtered noise dying away; the same every time) and convolved; it is remade only when Decay, Damping or Width change, and fades in over the old one. Its screen draws the level falling over time, lows solid and highs dashed.

### Instruments

A song can have up to six instruments (parts). Each has its own notes, tuning, name, colour and Synth Engine sound (a new one starts on Piano Simple); meter, key and tempo are shared, so every part has the same measures.

- **Instrument tabs:** above Preset on the Synth Engine page, and under the toolbar in Notate and Tab. Click a tab to edit that instrument; click the current one's name to rename it; the swatch to its right picks one of 32 colours; × removes it (undoable); + Instrument adds one.
- **Colour:** the instrument being edited colours the Synth Engine (its displays' traces, knobs and highlights), not the theme: the theme's primary colour stays. The first instrument is each theme's own trace colour (teal in Light, amber in Papyrus, cyan in Dark); the others are neon in the dark theme and the same hues, darker, in the light themes.
- **Displays follow the theme:** dark screens with glowing traces in Dark; light screens (white in Light, pale parchment in Papyrus) with darker traces and no glow in the light themes. Traces are at least 3 : 1 against their screen.
- **Score:** "This instrument" shows the one being edited (the tabs switch between the instruments' sheets); "All instruments" stacks every part as a full score. Each staff has a bar in its instrument's colour beside it; clicking a staff edits that instrument.
- **Mixer:** a side tab beside Recording and Tuning, with each instrument's level (−∞ … +6 dB), pan, mute and solo. Part of the song, not of an instrument's sound.
- **Saved** in score.xml (one `<track>` per instrument, with `name`, `tuning`, `color` and the mixer's `volume`, `pan`, `mute`, `solo`) and synth.json (one patch per instrument).

### The Record tab

Built 2026-12-29 (IDEAS 6: the Record tab is the arrangement view). A window tab between Tab and Synth Engine: an
arrangement after Ableton Live's, for recording, importing and arranging takes before they become notation.

- **Recordings stay apart from the score.** A take keeps its exact timing in its own file (takes/<id>.xml); a clip
  says which part of which take plays where; the arrangement is arrangement.xml beside score.xml. Nothing reaches the
  score until a clip is written into it (quantized), a separate step.
- **Layout:** a ruler of bar numbers (click: the playhead; drag down to zoom in, up to zoom out, sideways to scroll, as in Ableton), an **audio lane**, then a **lane per instrument** in its
  colour. Lane headers: Arm (●, record into it and hear MIDI through its instrument), Mute (M), and an **Offset** knob
  (−200 … +200 ms) that plays the lane, and writes it to the score, that much later or earlier, to undo a steady
  latency. Time runs left to right in bars and beats; positions are quarter notes, so **MIDI keeps its beats when the
  tempo changes** and the audio keeps its time in seconds.
- **Transport:** on this tab the top bar's Record, Play and Stop act on the arrangement from its playhead (Space too),
  and the score's playback, started on Notate, shows here too. Count-in (toolbar) and Click. The line where the sound
  is takes the text colour; it is red only while recording. **Follow** rides along with the sound: the line travels to
  40% of the way across, then stays put while the bars glide under it, every frame (no jumps); scrolling sideways by
  hand stops following. The position shows bar.beat.sixteenth.
- **Overview:** a strip under the lanes shows the whole song, with the part in view as a box: drag the box to scroll,
  its edges to zoom, or click beside it to go there.
- **Grid, after Ableton:** **Adaptive** (Widest … Narrowest: the grid gets finer as you zoom in) or **Fixed** (8 Bars
  … 1/32, or Off), and **Triplet**. Moving, trimming and stretching snap to it; Mod holds off the grid. Zoom with + / −,
  Mod+scroll, the ruler or the overview.
- **Clips:** drag to move (also to another lane); drag an edge to trim; the corner handles of a selected clip
  **stretch** it from either end; **Alt-drag** moves a copy; **S** splits at the playhead; **Mod+C / Mod+X / Mod+V**
  copy, cut and paste (at the playhead, in the lane last clicked; the playhead moves to the copy's end); **Mod+D**
  duplicates; **Delete** removes (the take stays). Right-click a clip for all of these and **Split here**; right-click
  a lane to paste there. The Record tab has its own undo (Mod+Z, Mod+Shift+Z). A clip draws its notes as a small piano
  roll.
- **The selected clip** shows below: its name, start and length, and **Native BPM**: the tempo its notes were really
  played at. Typed in, the clip stretches by native / the take's own tempo (the file's, or the song's when recorded),
  so each of those beats is one of the song's: a 172 BPM take in a 120 BPM song plays 43% longer, at 0.698 speed.
  Cleared, the notes play their own beats again. Stretching by hand clears it.
- **MIDI files:** drop .mid files on a lane, or Import MIDI… (the armed lane, at the playhead). Every track's notes go
  into one clip, stored with their exact MIDI pitches. A file whose tempo or meter differs from the song's there asks
  whether the song should take its tempo (as Ableton's Arrangement asks whether to import a file's tempo and time
  signature):
  - **Yes, everywhere:** the whole song takes the file's opening tempo, and from the bar it's dropped on its meters and
    tempo changes too; the notes keep their beats and so their timing;
  - **Yes, from bar N on:** the same, but only from the bar it's dropped on;
  - **No:** the song keeps its tempo; the notes keep their beats and play at the song's tempo (Native BPM can change
    that later).
- **Recording:** Record counts in and records the MIDI input into the armed lane from the playhead while the other
  lanes and the audio play. A Mustang's takes keep their strings and frets (and its hammer-ons and pull-offs, by the
  same rule as before), and keep them when written to the score; a keyboard's keep exact pitches. A note up to an 8th
  before the first downbeat is on it.
- **Audio lane:** one audio file (drop it, or Audio file…), drawn as a waveform, dragged to move it in time, with Level,
  Mute and ×. Saved in sounds/ as `audio-<name>`.
- **Write to score…** (or double-click a clip): the clip's notes as the song places them (offset, trim and stretch
  applied), from the bar the first one falls in, fingered for the instrument's tuning, open in the Render panel
  (grid choice, preview, commit) on Notate. The clip stays on the Record tab.
- **Playback** goes through each instrument's Synth Engine, whatever plays the score.

### Drums

Built 2026-12-29 (IDEAS 7). An instrument is **Pitched** (notation and tab, the waveform synth and the sampler) or
**Drums**, chosen on the Synth Engine page (Instrument: Pitched | Drums). The switch is a score edit: undo reverses it.

- **A drum part** keeps its notes' pitches; each note is a drum by MIDI number (internally a tuning whose six
  "strings" start at MIDI 0, so up to six drums sound at once and every pitch command works). A part still named
  Guitar (or Instrument N) is renamed Drums, and back.
- **Notation:** a percussion staff (neutral clef, no key), each drum on its usual line with its usual head: kick in
  the bottom space, snare, toms stepping down, hi-hats (x, open hat circled) and cymbals above. Other notes are placed
  by pitch. Clicking on the staff places the drum drawn at that height. Letters start at the kick and snare (C is the
  kick, MIDI 36; D the snare). Tab shows the drum staff with "Drums have no tab". The Tuning panel says a drum part
  has no tuning (a tuning card makes it a guitar again).
- **Sound:** General MIDI plays it on channel 10 (the sound font's drum kit). Guitar Pro export writes a drum kit
  track; MIDI export uses channel 10.
- **The Drum Sampler** replaces the waveform synth and the sampler on the Synth Engine page for a drum part (the
  Preset card, the effects and the sound's level stay):
  - **64 pads**, MIDI 36 (C2) to 99 (D#7), a half step each, in four banks (A–D) of 16. The bank column on the left
    shows a bank in the instrument's colour; the 4 × 4 pads are laid out as on an MPC, pad 1 bottom left. Each pad
    shows its number, note, and its sample's name (or, empty, the General MIDI drum on that note). Every pad plays
    from the score whichever bank is showing.
  - **Samples:** drag one from the sample browser or drop audio files on a pad (several files fill pads from there
    up), or Load… / Clear. The browser's button loads the selected pad; its Multi-Sample folder is left out.
  - **The selected pad:** its waveform with Start and End lines (drag them), Gain, Tune, Start and End knobs; the
    filter (switch, type, cutoff, res, env amount) stacked over its envelope; the amp envelope. **Assign this filter
    envelope to all pads** and **Assign this amp envelope to all pads**.
  - **One-shot:** a hit plays from Start to End whatever the note's length, the release fading it out by End. A pad
    hit again cuts its last hit; 32 hits at most at once. Clicking a pad selects and plays it.
  - Saved in synth.json (`drums`: level and pads; empty pads as null) with dropped samples in sounds/ (`pad5-…`).

### Sample start

Each sampler slot has a Start knob, from the sample's beginning (the default) to its end. The slot's waveform shows it as a line.

### Multi-sample instruments

A sampler slot can hold a multi-sampled instrument in place of one sample, as in Kontakt: different keys play
different recordings, so a note never sounds far from where it was recorded. Instruments ship with the app and are
loaded like samples, from the **Multi-Sample** folder of the Samples box (click a slot number, or drag onto a slot).
Their sources are long recordings of held notes, every half octave from C1 (MIDI 24) up, one every 8 s.

- **Instruments:** Bass, E Piano, Jazz Guitar, Nylon Bridge, Nylon Neck, Piano Soft, Piano Hard, and two blends:
  **Piano Multi** (Piano Soft and Piano Hard) and **Nylon Multi** (Nylon Bridge and Nylon Neck).
- **Which recording plays:** the nearest one to the note (after Tune), shifted at most 3 semitones. A note halfway
  between two takes the lower one, shifted up. Notes beyond either end stretch the end recording. A note keeps its
  recording while it glides.
- **The slot:** shows "Multi-sample" in the centre and the instrument's name, in place of the waveform. Vol and Tune
  work as for a sample (Tune 0 plays in key). There is no Start knob and no Loop: the recordings are played whole.
- **Blend** (the two Multi instruments, in place of Start): 0% plays only the first recording (Soft, Bridge), 100%
  only the second (Hard, Neck), in between a mix of both. Changes notes already sounding. Default 50%.
- **Filter, envelopes, voicing and level** are the sampler's, shared with the other slots, so an instrument can be
  layered with samples or other instruments.
- **Saved** with the song and in presets by name, like the built-in piano; nothing is copied.
- **Presets:** one per instrument, named after it and tagged `multi`: the sampler alone, with the instrument in
  slot 1. The grand-piano preset is called **Piano Simple** (was Piano) and is still the default sound.
- **Memory:** an instrument is loaded when picked, not at launch, and once per app however many slots and
  instruments (parts) use it. One recording takes about 15–45 MB once loaded; a blend takes two.
- **Files:** `samples/instruments/` (one 16-bit FLAC per recording, and `instruments.json`), made by
  `scripts/instruments.py` from the source recordings. The script trims each note's silence, corrects tuning (except
  the pianos' stretch tuning), and lines up the two recordings of a blend.

## Guitar Pro interop

Export .gp files through alphaTab’s [Gp7Exporter](https://alphatab.net/docs/guides/exporter), which writes Guitar Pro 7+ files from its score model. Import uses alphaTab’s loaders, which read Guitar Pro 3 through 7 files.

- **Format:** a .gp file is a zip; the score lives in `Content/score.gpif`, an undocumented XML file. We don’t write it by hand.
- **Test target:** Guitar Pro 7 on the developer’s Mac. The user’s Guitar Pro version on Windows is still to confirm.
- **Avoid MusicXML as the main bridge.** Guitar Pro’s MusicXML export has a reputation for quirks.
- **First test:** odd meters, groupings, and nested tuplets survive the round trip XML → alphaTab → .gp → Guitar Pro 7.

## Tech stack

Svelte 5 and TypeScript inside an Electron shell from the first build step, with Vite for fast reloads.

- **Core engine:** a plain TypeScript library with no UI. It parses and writes the XML, does the fraction math, splits ties, and converts to alphaTab. Unit-tested on its own.
- **UI:** Svelte 5, reading engine state.
- **MIDI in:** the Web MIDI API. It works in Chrome and Edge but not in Safari.
- **Desktop shell:** Electron (decided). Tauri was ruled out: Tauri uses Safari’s engine on Mac, so Mac MIDI there needs a native plugin; Windows uses Edge’s engine and works directly. Electron gives Web MIDI on both. The main process has to allow the MIDI permission request, or the page gets no MIDI access.
- **Rendering and v1 playback:** alphaTab.

## Build phases

Suggested order; the builder can change it with good reason. Each step ends with something you can run, and the biggest unknowns (what the Mustang sends, what survives into a .gp file) get tested before the UI work that depends on them.

1. **App shell.** Electron + Vite + Svelte 5 + TypeScript. Global stylesheet with color variables, night theme, Utopia type and space. Empty layout: top bar, score area, right panel slots. Start CONTROLS.md and DECISIONS.md.
2. **MIDI logger.** Web MIDI page that logs every message from the Mustang in Strum and Synth Mode. Sets defaults for chord window, legato detection, accent threshold, and open-string notes.
3. **Core engine, no UI.** Fraction math, data model, XML read and write, measure fill, tie splitting at barlines, applying and nesting tuplets, transpose. Unit tests for every rule in the Time model section.
4. **Render and play.** alphaTab adapter. Hand-written test files (23/16, 17/16, nested tuplets) shown as notation and tab and played back.
5. **.gp export.** Gp7Exporter, opened in Guitar Pro 7. If odd meters or nested tuplets break, fix the adapter or add fallbacks now.
6. **Save and open** projects: a folder with score.xml and takes/. The folder is named after the project and made by the app where the user saves. The top bar has New, Open, Save, Save As and Export. Renaming in the top bar changes only the name; on the desktop, the next Save of a saved project asks "Do you want to save as a new project, or modify the name of the existing project?": a new project is a Save As (the old folder is left as it was), the other renames the folder and saves into it.
7. **Transport bar.** BPM, time signature with grouping, Play and Stop, a click that accents group starts.
8. **Keyboard editor.** Cursor, click and shift-click selection, the full hotkey table for both views, undo and redo.
9. **Tuplets and meter changes in the editor.** Tuplet box (N or N:M), nesting, key signatures, tempo and meter changes mid-song.
10. **Step entry from the guitar.** Play a note or chord, it lands at the cursor with the selected value. Same MIDI mapping as recording, without timing.
11. **Tuning panel.** Preset cards and custom tunings. Standard tuning is hard-coded until here.
12. **Live recording.** Record button, count-in, take files, the render panel with grid choices and live preview, re-render. Recording settings panel.
13. **Expression.** Hammer-ons and pull-offs as H/P slurs, accents from velocity, the Velocity panel.
14. **Desktop builds.** Packaged Electron installers for Mac and Windows; test on the user’s Windows machine with his Guitar Pro.
15. **Later.** More themes, opening existing .gp files, our own synth and sampler reading the XML. Other possible features, not yet approved, are in [IDEAS.md](IDEAS.md).

## Controls log

Whoever builds the app (person or agent) keeps a running list of every control in a `CONTROLS.md` file at the repo root, updated in the same change that adds or alters a control.

- **Chronological is fine:** append each entry as it’s built. A later pass will organize it into a user-facing command glossary.
- **Each entry:** the key, click, or gesture; the window it works in (Notate, Tab, panel); what it does; the build step that added it.
- **Changes too:** when a control changes or is removed, add a new entry saying so rather than editing history.

```markdown
- Mod+T — Notate, Tab — open meter box for selected measures — step 9
- Alt+G — Notate, Tab — cycle grouping of selected measures — step 9
```

## Open questions

Each question has a working default to build with until it’s answered.

- [ ] Which Guitar Pro version does the user run on Windows (7 or 8)? Default: export Guitar Pro 7 format, which both open.
- [ ] What does he find slow in Guitar Pro today? Default: the hotkeys in this spec; revisit after he tries it.
- [ ] How deep can nested tuplets go in alphaTab’s model and in a .gp file? Default: find out in steps 4–5; flatten deeper levels on export with a warning.
- [ ] What does the Mustang send in Synth Mode: can a hammer-on be told apart from a strum? Default: answered by the logger in step 2.
- [ ] Which open-string note does the Mustang report on each channel, and is its fret range 17? Default: answered in step 2.
- [ ] Does a measure’s grouping carry into the .gp file, so Guitar Pro beams 8+7+8 the same way? Default: test in step 5; accept the loss for v1 if not.
- [ ] Min window 720px (as in the CSS) or 480px? Default: 720px.
- [ ] Scale type and space against the window or the score container? Default: window, as Utopia outputs it; revisit if open panels make the score cramped.
