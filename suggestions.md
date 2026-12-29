# Suggestions

Research notes from looking at how other notation apps and DAWs handle the things Sea of Scribes does. Each suggestion
says what it is, why, and links its sources. These are suggestions, not approved work, like [IDEAS.md](IDEAS.md): don't
build any of it unless asked. When one is picked up, move it to SPEC.md or DECISIONS.md and strike it here.

Written 2026-12-28 against the code as it was then. **About sources:** links marked † were seen only as search-result
excerpts, not read in full; check them before relying on a detail. Unmarked links were read in full. Anything that is my
own reasoning rather than a source says so.

## Top picks

**For writing by hand** (Part A, the current focus):

1. **Chords in Notate** (A1, A7). Today a second note can't be stacked on a beat in Notate. Shift+letter and Alt+digit
   would do it the MuseScore way. With the mouse, click above or below a note to stack, and hover right to add the next
   note.
2. **Never delete a note the user didn't select** (A2). A longer value that covers notes lets the bar overflow and turn
   red, as in GP, with one-click fixes (push into next bars, change the meter to fit, cut). Add Insert beat and Delete
   beat. The model already allows overfull bars.
3. **Repeats, endings, directions and sections** (A4). The installed alphaTab already has fields for all of them, so
   rendering, playback and .gp export may need only the adapter, the model and the UI.
4. **A bar-fill readout (`3.0:4.0`, or `21 : 23 /16` in odd meters) with GP7's green/red light, and red wrong bars**
   (A3). The ghost note warns before a click would overflow a bar.
5. **A "Guitar Pro keys" preset** (A5). `/` for triplet, `[` `]` for repeats, Alt+↑↓ to change string.

**For aesthetics and UX** (Part C): one slim top bar and a one-row toolbar so the score gets the room (C2); a
Notation · Tab · Both view switch, since GP shows both (C2.4); flat buttons with clear hierarchy, and the theme colour
kept separate from the instrument colour (C3); refusals shown near the cursor, Undo instead of "Are you sure?" (C4);
an empty song that says how to start, once (C5); a visible History and Sketches (C6).

**For recording, audio and files** (Part B): an input latency offset with calibration (B 1.1), the Mustang's SysEx for
hammer-ons (B 7.1), atomic saves (B 4.1), Mustang buttons as transport (B 5.3), and re-rendering a selection (B 1.4).

---

# Part A: Writing by hand (keyboard and mouse)

The users we want know Guitar Pro 7. They will try GP's keys and GP's habits first, and anything that behaves
differently will feel broken unless it's obviously better. So each item below says what GP does, what the other
notation apps do, what this app does today, and a suggestion.

**Sources for this part** (read in full unless marked †):
- Guitar Pro's docs. These are written for GP8, and the GP7 docs aren't online. Pages:
  [note input](https://www.guitar-pro.com/docs/gp8/score/note/note-input),
  [bars](https://www.guitar-pro.com/docs/gp8/score/bars),
  [musical notation](https://www.guitar-pro.com/docs/gp8/score/musical-notation),
  [navigation](https://www.guitar-pro.com/docs/gp8/basics/first-steps/navigate),
  [score errors](https://www.guitar-pro.com/docs/gp8/preferences-stylesheet/preferences/score-errors),
  [repeats, endings and directions](https://www.guitar-pro.com/docs/gp8/score/directions),
  [sections](https://www.guitar-pro.com/docs/gp8/score/sections),
  [bar symbols](https://www.guitar-pro.com/docs/gp8/score/note/symbols/bars),
  [voices](https://www.guitar-pro.com/docs/gp8/score/voices),
  [shortcuts](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts),
  and the GP7-specific [14 Guitar Pro 7.6 tips](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7) article.
  GP8 may differ from GP7 in details. One difference shows up in the sources: GP7's Insert key inserts a *beat*,
  while the GP8 docs say Insert inserts or removes *notes*.
- MuseScore's handbook: [entering notes and rests](https://handbook.musescore.org/basics/entering-notes-and-rests) and
  [tablature](https://handbook.musescore.org/idiomatic-notation/guitar/entering-and-editing-tablature-notation). Also
  a forum thread where a GP user asks why MuseScore deletes notes:
  [Independent note duration](https://musescore.org/comment/489011).
- Dorico's help on [chord input](https://steinberg.help/dorico/v4/en/dorico/topics/write_mode/write_mode_note_input/write_mode_note_input_inputting_chords_t.html) †,
  [Insert mode](https://steinberg.help/dorico_se/v4/en/dorico/topics/write_mode/write_mode_note_input/write_mode_insert_mode_c.html) †
  and [the caret](https://www.steinberg.help/r/dorico-pro/6.1/en/dorico/topics/write_mode/write_mode_caret/write_mode_caret_r.html) †.
  Steinberg's help pages redirected to PDFs when fetched, so all Dorico details come from search excerpts.

## A0. What a GP7 user brings with them

A summary of the habits the rest of Part A builds on.

- **Click puts the cursor, it doesn't place a note.** "Clicking … does not add a note, but simply positions the
  cursor." Notes come from the keys: digits are frets in tab, `+`/`−` change duration, `R` is a rest, and
  Alt+←/→ steps through notes and sounds them. ([GP note input](https://www.guitar-pro.com/docs/gp8/score/note/note-input))
  This app does more with the mouse than GP does (ghost notes, clicking rests to fill them). That's a plus, as long
  as the GP keys also work.
- **Bars may be wrong for a while.** A bar is valid when its durations add up to the time signature. Bars that are
  too short or too long turn red, except the bar being edited. An LCD shows actual against expected length, e.g.
  `3.0:4.0` is a beat short and `4.5:4.0` an eighth too long.
  ([GP bars](https://www.guitar-pro.com/docs/gp8/score/bars), [GP score errors](https://www.guitar-pro.com/docs/gp8/preferences-stylesheet/preferences/score-errors),
  [GP7 tips](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7))
  A GP user on MuseScore's forum adds that GP "never deleted notes without user action". MuseScore's community
  replies that GP is in effect guessing "you want a 9/8 bar", and calls that the worst guess.
  ([MuseScore forum](https://musescore.org/comment/489011))
- **The cursor moves on by itself.** It moves to the next bar once the current bar is full, and Right past the last
  bar adds one. ([GP bars](https://www.guitar-pro.com/docs/gp8/score/bars))
- **GP's shortcuts can't be changed.** ([GP shortcuts](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts)) So GP
  users have muscle memory for the defaults, and an app that lets them remap would be a reason to switch.

## A1. Chords: stacking notes on one beat

**Today:** in Tab, typing a fret on another string at the same beat adds it to the chord (DECISIONS.md). In Notate
there's no way to add a second note: a letter replaces the note and moves on, and a click selects. Guitar step entry
can enter a chord, but only from the guitar.

**What others do:**
- MuseScore: **Shift+A–G** adds that letter above the notes already at the cursor. **Alt+1–9** adds an interval above
  (Alt+3 = a third). With the mouse, a click on an existing chord adds to it, and Shift+click replaces it.
  ([MuseScore: entering notes and rests](https://handbook.musescore.org/basics/entering-notes-and-rests))
- Dorico: a **chord mode** toggled with **Q**. While it's on, the caret doesn't advance, so each letter stacks on the
  last one. It can't be on at the same time as Insert mode.
  ([Dorico: inputting chords](https://steinberg.help/dorico/v4/en/dorico/topics/write_mode/write_mode_note_input/write_mode_note_input_inputting_chords_t.html) †,
  [Dorico Insert mode](https://steinberg.help/dorico_se/v4/en/dorico/topics/write_mode/write_mode_note_input/write_mode_insert_mode_c.html) †)
- Sibelius: one key adds an interval to the selected note. Forum users name this as a reason Sibelius is fast.
  ([Steinberg forum: Sibelius vs Dorico chords](https://forums.steinberg.net/t/dear-dorico-team-writing-chords-in-dorico-vs-sibelius-requesting-minor-changes/763136/56) †)
- Guitar Pro: chord *notes* are stacked per string in tab. The `A` key opens the **Chord** window for chord diagrams
  and names. Notes of *different lengths* on one beat need another voice: each track has four, picked with
  Ctrl/Cmd+1–4. ([GP shortcuts](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts),
  [GP voices](https://www.guitar-pro.com/docs/gp8/score/voices))

**Suggestion:** go the MuseScore way. It has no mode to get stuck in. Modes cause errors when the same key does
different things depending on a state the user forgot ([IEEE Spectrum: Of Modes and Men, on Larry Tesler](https://spectrum.ieee.org/of-modes-and-men) †).
- **Shift+A–G in Notate:** add that letter as the next chord tone above the highest note on the beat, in the key. It
  doesn't advance. Shift+B is the tempo box today (CONTROLS.md), so this needs it moved, for example to the toolbar
  and the barline ≡ menu, which already has *Change tempo*.
- **Alt+1–9 in Notate (and Tab):** add an interval above the top note, diatonic in the key. Alt+8 is the octave,
  common for power chords. Alt+Shift+1–9 could add below, which suits guitar, where people think from the bass up.
  (Adding below is my addition.) Alt is free apart from Alt+G (`src/ui/keys.ts:140`).
- **Fingering:** each added note takes a free string by the existing chord re-fingering rule. If no string can play it,
  refuse with a message ("no free string for G4"), as the app already does for other refusals.
- **Mouse:** clicking above or below an existing note adds it to the chord. The zones and the ghost are in A7.
- **Removing one chord note:** in Tab this works on the string cursor. Notate needs a way to select one note of a
  chord. Dorico users ask for exactly this ([Steinberg forum: selecting chords using keyboard](https://forums.steinberg.net/t/selecting-chords-using-keyboard/102569) †).
  My suggestion: Alt+↑/↓ walks the selection through the chord's notes when the chord is selected. That conflicts
  with A5's GP string move, so pick one and log it in DECISIONS.md.
- **Voices: later, but decide early.** Bass line plus a held melody, and let ring, need a second voice for honest
  notation. The GP support article says different values on one beat need different voices
  ([GP support](https://support.guitar-pro.com/hc/en-us/articles/200633461-GP8-How-can-I-edit-2-notes-of-different-values-on-the-same-beat) †).
  The model (`<measure>` holding one stream) would need a `<voice>` level, which gets harder to add the more code
  assumes one stream. Even if voices aren't built, it's worth deciding now where they would go.

## A2. Changing note lengths: what GP7 users would want

This is the biggest difference between GP habits and what the app does now. Below are the three models other apps
use, then a concrete recommendation.

**Today:** a longer value writes over what follows in its own measure (notes included), and past the barline only
over rests. Otherwise it's refused with a message. Shorter leaves rests. (CONTROLS.md, "in-place pass")

**The three models:**
- **Overwrite** (MuseScore). Notes entered "replace any rests or notes that were already present". A MuseScore
  maintainer explains the deleted next note: MuseScore "doesn't have an 'insert' mode". GP users on that thread
  complain about notes being "eaten" and about stray rests.
  ([MuseScore handbook](https://handbook.musescore.org/basics/entering-notes-and-rests), [MuseScore forum](https://musescore.org/comment/489011))
- **Let the bar overflow** (Guitar Pro). Nothing moves and nothing disappears. The bar turns red and the LCD reads
  `4.5:4.0` until the user fixes it. A GP user: it "never deleted notes without user action". A red bar can affect
  playback, and GP has no free-time mode that avoids this.
  ([GP bars](https://www.guitar-pro.com/docs/gp8/score/bars), [MuseScore forum](https://musescore.org/comment/489011),
  [GP7 tips, staff reply in comments](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7))
- **Push** (Dorico's Insert mode, key **I**). Later notes move along instead of being overwritten.
  ([Dorico Insert mode](https://steinberg.help/dorico_se/v4/en/dorico/topics/write_mode/write_mode_note_input/write_mode_insert_mode_c.html) †)

### Recommendation

Three rules, in priority order:

1. **Never delete a note the user didn't select.** This is the GP promise, and it's the one GP7 users will test
   first.
2. **Never move music the user can't see changing.** A fix in bar 3 mustn't quietly shift bar 40.
3. **Keep bars correct when it's free to:** fill with rests and tie over barlines, as the app already does. That's
   better than GP, where short bars stay red until fixed.

What that means for each case (the overflow case follows GP; the rest is my design from the three rules):

| Case | Behaviour |
| --- | --- |
| **Longer, and only rests are covered** (in the bar or past the barline) | As today: absorb the rests, tie across the barline. |
| **Longer, and notes are covered** | **Let the bar overflow, GP-style.** The note gets its new length. The covered notes stay where they are in the sequence, after it, so the bar is now too long. It turns red and the bar-fill readout shows e.g. `4.5 : 4.0`. Nothing is deleted and later bars don't move. A short message offers the fixes (below). This is the case that today overwrites notes in the same bar and is refused past the barline. |
| **Shorter** | As today: rests fill the freed time right after the note, and the bar stays full. Add **Mod+Shift+←** (or similar) for "shorter and close up": later notes in the bar slide left and the bar end gets the rest instead. (A free key must be checked against CONTROLS.md.) |
| **Insert key** | Insert a rest beat of the current value at the cursor. Later music in the bar moves right. If the bar overflows, same as above: it turns red, and nothing moves into the next bar. (GP7's *Insert a beat*: [GP7 tips](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7)) |
| **Delete beat** (Mod+Delete or Shift+Delete) | Remove the selected events. Later music in the bar slides left, and the bar may come up short. Short bars are filled with rests at the end, as rule 3 says, or left red if the user prefers GP's way (Settings). (GP's *Delete a beat*: [GP note input](https://www.guitar-pro.com/docs/gp8/score/note/note-input)) |
| **Inside a tuplet** | As today: the tuplet keeps its length. Overflowing a tuplet is still refused, since a tuplet must add up. |

**Fixing an overfull bar.** Click the red readout, or press a key, for a small menu:
- **Push into next bars:** reflow the extra into the following bars using `src/engine/reflow.ts`, absorbing rests as
  tuplet pushes already do (DECISIONS.md). This is the explicit form of Dorico's Insert mode.
- **Change this bar's time signature to fit:** e.g. it becomes 9/8. This is the workaround GP users actually use
  ([Troy Grady forum: Guitar Pro 8 help](https://forum.troygrady.com/t/guitar-pro-8-help/93984) †), and for prog writers
  it's often what they meant.
- **Cut the overflow:** delete what doesn't fit (the MuseScore result), as a deliberate choice.

**Model check:** the source already allows overfull measures. The engine reports them after a meter change
(DECISIONS.md, "a shorter meter can leave a measure overfull"). So the GP behaviour needs no model change, only the
editor's rule for longer values and the warning display. Also check how alphaTab draws and plays an overfull bar, and
that `Gp7Exporter` writes it (GP files can hold red bars, so GP7 should open it as one).

**Settings:** *When a longer value covers notes:* **Let the bar overflow** (default, Guitar Pro) / **Push later notes**
(Dorico Insert) / **Write over them** (MuseScore). The users choose; the default matches where they came from.

**Optional Insert toggle (I).** For a user who wants Push all the time, the toggle sets the setting above to Push
until turned off. Make it unmissable: a different cursor style and an "INSERT" badge in the status bar, as Dorico
marks its modes on the caret ([Dorico caret](https://www.steinberg.help/r/dorico-pro/6.1/en/dorico/topics/write_mode/write_mode_caret/write_mode_caret_r.html) †).
A hidden mode is where mode errors come from ([IEEE Spectrum: Of Modes and Men](https://spectrum.ieee.org/of-modes-and-men) †).
`I` is free in this app.

## A3. Telling the user how long the bar is

GP7 users read a bar's state from the **LCD**: actual against expected length, `4.0:4.0` fine, `3.0:4.0` a beat
short, `4.5:4.0` an eighth over. In GP7 it has a **green light when the bar is right and a red one when it isn't**.
Wrong bars turn red on the score, except the bar being edited, and that highlighting can be switched off.
([GP7 tips](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7), [GP bars](https://www.guitar-pro.com/docs/gp8/score/bars),
[GP score errors](https://www.guitar-pro.com/docs/gp8/preferences-stylesheet/preferences/score-errors))

**Recommendation:**
- **A bar-fill readout** in the toolbar, for the cursor's bar, always visible: `3.0 : 4.0` plus a green/red dot, like
  GP7's light. Colours come from CSS variables: `--bad` exists, and a new per-theme `--good` would be needed, per the colour rule in `global.css`.
  - **Odd meters:** GP counts in quarter-note beats, which gives `5.75 : 5.75` for 23/16. Better to count in the
    meter's own unit: `21 : 23 /16`. In a grouped bar, show the group too: `21 : 23 /16 · group 3 of 3 (5/7)`, since
    grouping is how these users think about odd bars. (My design.)
  - **Tuplets:** while the cursor is inside one, show its fill as well, e.g. `5:4 — 3 of 5`.
  - **Click the readout** to open the fix menu from A2 when the bar is wrong.
- **The score already marks wrong bars:** a small `−5/8` or `+1/8` above the bar (`src/ui/ScoreView.svelte`). Build on
  that rather than adding a second marker: give it a tooltip, make a click open the fix menu, and add the GP colour.
- **Red bars on the score**, except the one being edited, with a Settings toggle as in GP. Short and long both count.
  The status bar's existing count of unfilled measures (DECISIONS.md) becomes "2 bars too long, 1 too short", and
  clicking it jumps to the next wrong bar.
- **Warn before it happens.** The hover ghost (A7) can show when placing a note would overflow the bar: the ghost
  tinted `--bad` with a small "+1/8" label. Then the user is never surprised by a red bar. (My design.)
- **Sound:** overfull bars play all their notes, in order. GP users know a red bar can play oddly
  ([GP7 tips, staff reply](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7)), so a message the first time
  is enough.
- **Keep auto-advance and auto-add.** GP moves to the next bar when one is full and adds bars past the end
  ([GP bars](https://www.guitar-pro.com/docs/gp8/score/bars)). The app does both already.
- **Show the input state at the cursor.** The current value, dot, the tuplet being filled, and Insert all decide what
  the next key does. Dorico draws its state on the caret itself
  ([Dorico caret](https://www.steinberg.help/r/dorico-pro/6.1/en/dorico/topics/write_mode/write_mode_caret/write_mode_caret_r.html) †).
  A small duration glyph beside the cursor (Bravura, per B 3.3) would help. (My suggestion.)

## A4. Repeats, endings, directions and sections

**Today:** none of these exist in the model (`src/engine/model.ts`, `scoreXml.ts`, the adapter).

**What GP7 users know** ([GP repeats, endings and directions](https://www.guitar-pro.com/docs/gp8/score/directions),
[GP bar symbols](https://www.guitar-pro.com/docs/gp8/score/note/symbols/bars),
[GP sections](https://www.guitar-pro.com/docs/gp8/score/sections), [GP shortcuts](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts)):
- **Repeats:** `[` opens and `]` closes. Closing asks for the number of plays, which is shown above the sign when
  it's more than 2. Repeats can nest, and several closes can share one open.
- **Alternate endings:** passes 1–8. Once a bar has an ending, the following bars belong to the same repeat.
- **Directions** (key `D`, a Directions window): targets Segno, Segno Segno, Coda, Double Coda, Fine, plus 11 jumps
  (Da Capo, Dal Segno, D.S. al Coda, Da Coda, …). The rules: the Segno is ignored on the first pass; Da Coda fires the
  last time it's met unless "al Coda" forces it sooner; Fine stops only after a jump. Playback unfolds it all like a
  player would.
- **Sections:** a letter and/or name ("A", "Chorus", "[Pre-Chorus]") on a bar of the master track, shared by every
  track. Added from the Section menu, the palette or a right-click on a bar. Ctrl+Alt+←/→ (⌥⌘←/→) jumps to the
  previous/next section.
- **Also:** double barlines, inserted automatically at key changes; simile signs (`%` repeats the last bar); Free
  Time; triplet feel.

**Good news: alphaTab already has all of this.** The installed `@coderline/alphatab` 1.9.0 has `MasterBar` fields
`isRepeatStart`, `repeatCount`, `alternateEndings`, `isDoubleBar`, `section`, `directions` (a `Direction` enum with
`TargetSegno`, `TargetCoda`, `JumpDaCapo`, `JumpDaCapoAlFine`, …), `isFreeTime` and `tripletFeel`
(`node_modules/@coderline/alphatab/dist/alphaTab.d.ts`, around lines 11176–11344 and 6496). alphaTex documents the
same things ([alphaTab bar metadata](https://alphatab.net/docs/alphatex/bar-metadata) †). So the adapter can set them
and alphaTab will most likely draw them, unfold them for playback, and write them to the .gp. The Synth Engine plays
from alphaTab's generated MIDI (DECISIONS.md), so repeats should sound through it too. **Check:** that `Gp7Exporter`
writes them and GP7 reads them back, using a test file with nested repeats, endings 1–3, D.S. al Coda and sections.

**Suggestion:**
- **Model:** attributes on `<measure>`, e.g. `repeat-start="true"`, `repeat-end="3"`, `ending="1,3"`,
  `section="B" section-name="Chorus"`, `segno`/`coda`/`fine`, `jump="ds-al-coda"`, `bar="double"`. Reflow
  (`reflow.ts`) must carry them with their measure when music moves. Inserting a measure inside a repeat should land
  inside it. Record each choice in DECISIONS.md.
- **Keys, GP-compatible where free:** `[` and `]` for repeat open/close (unused in `keys.ts`). `]` opens a small box
  for the count, like the meter box. GP's `D` is the note D in Notate, so directions go in the barline ≡ menu and the
  toolbar, plus another free key (check CONTROLS.md). Sections: a box from the ≡ menu, and Mod+Alt+←/→ to jump
  between sections, as in GP.
- **Mouse:** the barline hover menu (≡) already offers time, key and tempo. Add *Repeat start / Repeat end… / Ending…
  / Double bar / Section… / Direction…* there. Clicking a drawn repeat count or section name should reopen its box,
  as clicking a time signature does.
- **Recording and the click:** decide what Record does across a repeat. Simplest: record the bars as written, with no
  unfolding, and say so. The playback click track lives inside the alphaTab score, so check that it follows the
  unfolded order. (My reasoning.)
- **Test the tricky cases.** MuseScore users report bugs when a Segno or Coda sits on a bar that also has a repeat
  ([MuseScore forum: repeats within D.S. al Coda](https://musescore.org/en/node/65596) †). A D.C. al Coda from a GP7
  file didn't import correctly into MuseScore 3 ([MuseScore: repeats and jumps from gp files](https://musescore.org/en/node/308484) †).
  Write these as alphaTab playback-order tests.

## A5. Keys a GP7 user will press first

From [GP's shortcut list](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts) and the
[GP7 tips](https://www.guitar-pro.com/blog/p/30062-astuces-guitar-pro-7), compared with CONTROLS.md:

| GP key | GP does | This app today | Suggestion |
| --- | --- | --- | --- |
| `/` | triplet | break beam | Make `/` a quick triplet (3 on the selection, like typing 3 then Enter); move beam break elsewhere |
| `.` / Mod+`.` | dot / double dot | dot only | Add double dot, if the model can hold it (DECISIONS.md mentions only single dots) |
| `[` `]` | repeat open / close | unused | See A4 |
| Alt+↑/↓ | move note to the string above/below, same pitch | unused | Add, in both views; refuse if the string can't reach the pitch (MuseScore does the same with Ctrl+↑/↓: [tab handbook](https://handbook.musescore.org/idiomatic-notation/guitar/entering-and-editing-tablature-notation)) |
| Insert | insert a beat | unused | See A2 |
| `R` | rest | rest | ✓ |
| `+` / `−` | longer / shorter | same | ✓ |
| `L` | tie | tie | ✓ (already moved for GP) |
| Alt+←/→ | step and hear notes | unused | Add (also B 5.2) |
| Ctrl/Cmd+1–4 | edit voice 1–4 | unused | Keep free for voices (A1) |
| `A` | chord window | note A | Conflict. Leave `A` as the note; put a chord window (if ever) on the toolbar |
| `D` | directions | note D | Conflict. See A4 |
| `%` | repeat last bar (simile) | unused | Later |

Two wider points:
- **A "Guitar Pro keys" preset.** Soundslice ships keyboard presets named after other apps, including "Like Guitar
  Pro" ([Soundslice: customize keyboard shortcuts](https://www.soundslice.com/blog/100/new-customize-your-keyboard-shortcuts/) †).
  Since GP's own keys can't be remapped ([GP shortcuts](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts)),
  rebindable keys with a GP preset would suit this audience. Letters can't follow GP in Notate, because this app uses
  A–G for pitch and GP doesn't, so the preset can only go so far.
- **A command palette.** GP8 added one (Ctrl+E; Tools › Show Command Palette) so users can find a command by name
  ([GP8 what's new](https://www.guitar-pro.com/docs/gp8/basics/intro/whats-new) †). F1 already lists the controls;
  making it a search box that also *runs* the command would cover discoverability. Mod+E is Export here, so pick
  another key, e.g. Mod+Shift+P.

## A6. Starting a new song

GP's File › New opens a **Track Creation Assistant** that asks for instrument, number of strings, tuning and name,
because a blank file has no track ([GP: creating a new score](https://www.guitar-pro.com/docs/gp8/score/project/new-file) †,
[GP quick start](https://www.guitar-pro.com/docs/gp8/basics/intro/quick-start) †). Mod+N here gives an empty score, and the
user then visits the Tuning panel, meter box, key box and BPM field separately.

**Suggestion:** Mod+N opens one small "New song" box with title, tuning (the existing cards), time signature and
grouping, key, tempo, and a number of empty bars (e.g. 16). Enter accepts the defaults, so a quick start is still one
key. Empty bars to fill (GP-style, with rests) also give clicks and the ghost note somewhere to land. (Box design is
mine; the need comes from GP's flow.)

## A7. Mouse entry: click above or below a note to stack it, hover right to add the next

The idea: clicking above or below an existing note adds a chord note, and hovering to the right of a note shows that
a click will add the *next* note. This is how MuseScore's note-entry mode works, and the ghost note the app already
has makes it easy to read.

**What others do:**
- **MuseScore:** clicking a line or space on an existing chord "automatically adds a note to the chord". One user
  expected it to overwrite and was surprised it added. Shift+click replaces the chord instead. The mouse shows "a
  preview of the note you are about to enter".
  ([MuseScore forum, Marc Sabatella](https://musescore.org/comment/74174), [MuseScore handbook](https://handbook.musescore.org/basics/entering-notes-and-rests))
- **Dorico:** a *shadow notehead* follows the mouse by staff position (Shift makes it move chromatically). Clicked notes
  overwrite what's at that position, and chords need chord input.
  ([Dorico: inputting notes](https://www.steinberg.help/r/dorico-pro/5.1/en/dorico/topics/write_mode/write_mode_note_input/write_mode_note_input_inputting_notes_t.html))
- **Notation Composer:** the side of the stem decides. Clicking the notehead side adds to the chord, at any pitch
  above or below. Clicking the stem side switches the pointer to Select. The pointer's shape tells you which will
  happen. ([Notation Composer: adding chord notes with the mouse](https://www.notation.com/ComposerDocs5/add_multiple_chord_notes_mouse.htm))
- **Flat:** a separate chord mode (key I) that stops the cursor advancing. Mouse entry is off by default on mobile so
  a swipe doesn't write notes by mistake.
  ([Flat: first notes](https://help.flat.io/en/music-notation-software/inputting-your-first-notes/),
  [Flat: chord mode](https://help.flat.io/en/music-notation-software/chord-mode/))
- **Noteflight:** I couldn't find its help pages on this, so its behaviour isn't confirmed here.
- **In all of them,** duration is chosen first (palette or keys) and the click supplies the pitch and place.

**Today:** hover shows a ghost note past the last note or on a rest. Clicking a note selects it, clicking a rest
fills it, and Shift+click extends the selection (CONTROLS.md).

### Recommendation: zones around each note

Split the space around each beat into zones. Each zone does one thing, and the ghost and pointer always show which
one applies (Notation Composer's lesson). The zone split is my design; the behaviours come from the apps above.

| Where the pointer is | Ghost shows | Click does |
| --- | --- | --- |
| **On a notehead** | nothing; the note highlights | select it (as today) |
| **Same beat, above or below, on a line or space with no note** | a ghost head **in the chord's column**, with a small **+**, plus ledger lines and the pitch name (as now) | **add that pitch to the chord** (MuseScore) |
| **To the right of a note, before the next event** | a ghost head **after the note**, at the current value's spacing, with a faint vertical insert line | **add the next note there.** At the end of the music it appends (as today). Between two notes it **inserts**, and later notes in the bar move right. If the bar overflows, it goes red as in A2, and nothing is deleted. |
| **On a rest** | a ghost in the rest's place | fill the rest (as today) |
| **Past the last note** | a ghost at the append position | append (as today) |

- **Zone sizes:** the chord column is the notehead's width plus a few pixels each side. "Right of the note" starts
  just past that and runs to the next event's column. The ghost should hold steady near a boundary (a little
  hysteresis) so it doesn't flicker between "+ chord" and "next note".
- **Modifiers:** Shift+click stays as "extend selection", which keyboard users rely on. **Alt+click** on a chord
  replaces it with the clicked pitch (MuseScore's Shift+click, moved because Shift is taken here). **Mod+click** could
  select one note out of a chord, which A1 also needs.
- **Duration:** the current value from the toolbar and keys, shown on the ghost itself (stem and flag, dot, tuplet
  number) so the user sees the length before clicking. In the "right of the note" zone, tint the ghost `--bad` with
  "+1/8" if it would overflow the bar (A3).
- **Pitch:** the staff position in the key, as now. Mod+↑/↓ after placing changes the accidental. A Shift-style
  chromatic ghost (Dorico) isn't available because Shift is taken; Alt+scroll over the ghost could step it chromatically.
  (My suggestion.)
- **Fingering:** an added chord note takes a free string by the existing chord rule. If none can play it, the ghost
  shows that before the click (greyed out, "no free string"), and the click does nothing.
- **After a click:** the new note is selected. Arrow keys and letters continue from it, so mouse and keyboard mix
  freely. The note sounds (Settings, as now). For a chord tone, sound the whole chord so the user hears the voicing.
- **Tab view, same zones:** clicking an empty string at an existing beat adds a fret to that chord. The open string
  is entered, as MuseScore enters 0 on a clicked string ([MuseScore tab handbook](https://handbook.musescore.org/idiomatic-notation/guitar/entering-and-editing-tablature-notation));
  then type the fret. Clicking to the right of a beat adds the next beat on that string. The app partly does this
  today ("Click a tab line … places or selects the note there"); the zone split makes it predictable.
- **Stray clicks:** a click that moved more than a few pixels between press and release is a drag, not a placement.
  Every placement is one undo step. Flat turns mouse entry off on touch for the same reason (above). A Settings
  toggle *Clicking the staff adds notes* (on by default) suits users who only want the mouse for selecting, which is
  GP's model, where a click "simply positions the cursor" ([GP note input](https://www.guitar-pro.com/docs/gp8/score/note/note-input)).
  With it off, clicks behave the GP way.
- **Pointer shape:** a "+" cursor over the chord zone, an insert-style cursor in the "next note" zone, and the normal
  arrow on a notehead. Notation Composer uses pointer changes for the same job.

This replaces A1's earlier *Alt+click adds a chord tone* idea: with zones, plain click can add, and Alt+click is free
for replacing.

---

# Part B: Recording, audio, files and hardware

The first round of research. Numbering is kept so earlier references still work.

## 1. Recording and quantization

### 1.1 Let the user set an input latency offset, and calibrate it by tapping along

The recorder converts MIDI timestamps with `AudioContext.getOutputTimestamp()` (`src/ui/recorder.ts:21`), which covers
**output** latency. It doesn't cover what happens before the timestamp is taken: the Mustang's own processing, the
USB-MIDI path, and the player's habit of playing ahead of or behind a click they hear late. Other tools treat a
user-set offset as essential:

- Sibelius's Flexi-time writers say latency puts notes "a sixteenth or eighth note late", and that it needs to be under
  about 50 ms for good results. ([Scoring Notes: Taming the Flexi-time latency beast](https://www.scoringnotes.com/tips/taming-the-flexi-time-latency-beast/))
- Dorico users found that wrong latency settings caused the "unusual math" in their recorded rhythms, which they had
  first blamed on quantization. The thread says to fix latency first, then judge the quantizer.
  ([Steinberg forum: crazy nested tuplets when recording live](https://forums.steinberg.net/t/best-advice-to-avoid-these-crazy-nested-tuplets-when-recording-live/906149))
- Dorico's help suggests checking latency by recording plain quarter notes against the click.
  ([Dorico help: quantization options](https://steinberg.help/dorico/v4/en/dorico/topics/project_file_handling/project_file_handling_quantize_options_r.html) †)
- DAWs calibrate with a loopback and enter the measured offset by hand. USB interface latency can change on reconnect or
  reboot, so they recalibrate each session. ([Ardour manual: latency and latency compensation](https://manual.ardour.org/synchronization/latency-and-latency-compensation/),
  [Antelope: all about audio latency](https://en.antelopeaudio.com/2022/03/аll-about-audio-latency/) †)

**Suggestion:** add *Input offset (ms)* to Recording settings. Next to it, a *Calibrate* button: play 8 bars of click,
ask the player to strum the open strings on each beat, and set the offset to the **median** error (the median ignores
one fumbled strum). Store it per device in Settings, not in the song. Because takes keep raw times, a changed offset
could also re-render old takes. (The calibration design is my own; the need for it comes from the sources above.)

### 1.2 Give each render a "simplest allowed" control: shortest value and tuplets on or off

- Sibelius users get cleaner real-time input by raising *Minimum note value* from 32nds to 8ths and turning off
  *Record into multiple voices*. ([Scoring Notes: Getting the best results from Flexi-time](https://www.scoringnotes.com/tips/results-flexitime/))
- Dorico has a *Detect tuplets* switch. Users turn it off for passages with no tuplets, because with it on, swung or
  slightly uneven 8ths come out as tuplets.
  ([Dorico help: quantization options](https://steinberg.help/dorico/v4/en/dorico/topics/project_file_handling/project_file_handling_quantize_options_r.html) †,
  [Steinberg forum: recording swing parts](https://forums.steinberg.net/t/how-to-real-time-midi-record-swing-shuffle-parts/141045) †)
- MuseScore's real-time input makes you choose the shortest value first, and has no tuplets at all.
  ([MuseScore handbook: note input modes](https://musescore.org/en/handbook/3/note-input-modes) †)

The render panel already chooses among grids per window, with a simplicity penalty (DECISIONS.md). **Suggestion:** if the
panel doesn't already allow it, let the player tick which grids are allowed (for example "no 32nds, no quintuplets
here") and turn the simplicity penalty up or down with a slider. Prog players will want tuplets on, but they'll want them
only where they played them.

### 1.3 Handle grace notes and pickups before they reach the tuplet search

Dorico users report that grace notes played a little before the beat get read as triplets and throw off everything after
them, sometimes into "quadruply nested tuplets".
([Steinberg forum thread](https://forums.steinberg.net/t/best-advice-to-avoid-these-crazy-nested-tuplets-when-recording-live/906149))
Grace-note-like flicks (a quick hammer-on into a note) are common in guitar playing.

**Suggestion (my reasoning, from that report):** before the grid search, mark any note shorter than a set length (around
40–60 ms) that is followed at once by a legato note on the same string as a *grace candidate*. Leave it out of the window
fit and attach it to the next note. Even before the model has grace notes, the panel could report "3 grace-like notes
merged", as it already reports count-in noodling.

### 1.4 Re-render a selection, not only a whole take

Dorico users get better results requantizing short chunks than whole phrases, because tempo and note values drift
inside a phrase. ([Steinberg forum thread](https://forums.steinberg.net/t/best-advice-to-avoid-these-crazy-nested-tuplets-when-recording-live/906149))
Sibelius users treat a cleanup pass after input as a normal step (its *Renotate Performance* plug-in).
([Scoring Notes: Flexi-time](https://www.scoringnotes.com/tips/results-flexitime/))

Re-render today overwrites from the first measure that holds the take's notes (DECISIONS.md). **Suggestion:** let Re-render
act on the selected measures alone, with their own grid choices, so one tricky bar can be a 5:4 bar without changing the
render of the rest.

### 1.5 Keep feel in playback, not in written durations

The same thread's advice for swing and rubato: play straight, or keep the feel in playback, rather than notating it.
([Steinberg forum thread](https://forums.steinberg.net/t/best-advice-to-avoid-these-crazy-nested-tuplets-when-recording-live/906149))
Dorico can keep the recorded timing for playback while showing the quantized notes.
([Dorico help: quantization options](https://steinberg.help/dorico/v4/en/dorico/topics/project_file_handling/project_file_handling_quantize_options_r.html) †)

**Suggestion:** the take already keeps the raw times. A later *Play as recorded* switch could play a take-linked
passage from its take's real times and velocities instead of the grid. That would make the notation and the feel
separate choices. (My suggestion; it fits the existing take link.)

### 1.6 Later: record without a click, and build a tempo map from the playing

- Logic's Smart Tempo records MIDI with the metronome off and builds a tempo map from the performance. It offers x2 and
  /2 to fix a doubled or halved tempo. ([Apple: Match the tempo automatically in Logic Pro](https://support.apple.com/102165) †)
- MuseScore's "manual" real-time mode lets the player set the pace by tapping a key or pedal.
  ([MuseScore handbook: note input modes](https://musescore.org/en/handbook/3/note-input-modes) †)
- In the research, tempo tracking and rhythm quantization are best solved together. Cemgil and Kappen treat both as
  one Bayesian problem. ([Cemgil & Kappen, Monte Carlo Methods for Tempo Tracking and Rhythm Quantization, JAIR 2003](https://arxiv.org/pdf/1106.4863) †)

This connects to IDEAS.md #1 (playing an audio file whose tempo drifts). It's a big feature; noted for the record.

### 1.7 Reading for the quantizer

The current quantizer (least squared error plus a simplicity penalty) is the classic shape of the problem. Desain and
Honing's example shows that a fine grid is accurate but unreadable and a coarse one loses the rhythm. Cemgil, Desain
and Kappen turn that trade-off into a probabilistic model.
([Cemgil, Desain & Kappen, Rhythm Quantization for Transcription, CMJ 2000](https://www.mcg.uva.nl/mmm-2003/abstracts/cdk-2.html) †)
A KIT paper uses a transformer model for performance-MIDI quantization and notes the problem is still
underexplored. ([KIT publication](https://publikationen.bibliothek.kit.edu/1000186966/186035058) †)
Worth reading if the penalty weights ever need a principled basis. No change suggested now.

### 1.8 Keep takes as lanes you can pick from

Ableton adds a take lane per loop-record pass and lets you comp the best parts of each into one.
([Ableton Live manual: Comping](https://www.ableton.com/en/live-manual/12/comping/) †)
**Suggestion:** the app already stores one file per take. Loop-recording a passage (count-in, then loop the selected
measures, one take per pass) and a small list for choosing which take renders a measure would fit the existing take
model. (My reasoning on how it maps.)

---

## 2. Audio engine and timing

### 2.1 The scheduler's numbers are in the usual range; two checks worth doing

Chris Wilson's article suggests a 100 ms lookahead with a 25 ms timer, schedules everything on
`audioContext.currentTime`, and says to draw the playhead from `requestAnimationFrame` against `currentTime`. The timer's
period must be shorter than the lookahead. ([web.dev: A tale of two clocks](https://web.dev/articles/audio-scheduling),
[IRCAM web audio tutorial: timing and scheduling](https://ircam-ismm.github.io/webaudio-tutorials/scheduling/timing-and-scheduling.html))

The app schedules 120 ms ahead (DECISIONS.md), which fits. Two things from those pages to check:

- **Stopping and seeking:** nodes already scheduled can't be recalled. Stop, seek and tempo changes must cancel the
  app's own queue and stop the voices it has already started. (web.dev, IRCAM, above)
- **Exponential ramps can't reach 0.** Ramp to about 0.001 (−60 dB) and then stop the source. The envelopes' release is
  exponential, so this applies. (IRCAM, above)

### 2.2 Profile glitches with Chrome's tracing, not guesses

Chrome's guide: record `about://tracing` with the categories `audio`, `blink_gc`, `media`, `v8.execute` and `webaudio`,
then look for missed audio callback deadlines and big GC blocks. The Audion DevTools extension shows *Render capacity*;
near 100% means glitches are coming. Fixes: fewer AudioNodes, a larger `latencyHint`, and reusing buffers.
([web.dev: Profiling Web Audio apps in Chrome](https://web.dev/articles/profiling-web-audio-apps-in-chrome))

**Suggestion:** the context uses `latencyHint: 'interactive'` (`src/audio/context.ts:5`). Interactive matters for
monitoring and note preview, but plain playback could use `'playback'` for more headroom on the user's Windows
machine. Measure before changing it. A short "profiling audio" note in README.md would save the next person time.

### 2.3 Electron: check background throttling

Electron's `backgroundThrottling` setting controls whether timers slow down when the window is hidden. One Electron
issue reports that turning it off was not enough on its own.
([electron/electron#7553](https://github.com/electron/electron/issues/7553) †)
A lookahead scheduler driven by `setTimeout` drops notes when its timer is throttled. Firefox fixed this for its own
users by not throttling pages that are playing audio. ([web.dev: A tale of two clocks](https://web.dev/articles/audio-scheduling))

**Suggestion:** test playback and recording with the window minimised and behind other windows, on Windows too. If notes
drop, set `backgroundThrottling: false` in `webPreferences` (`electron/main.cts:35`) and test again.

### 2.4 If any DSP moves into an AudioWorklet

The synth is built from native nodes today, which is the cheap path. If a custom effect or oscillator ever needs an
AudioWorklet: finish each 128-frame block inside its budget (about 3 ms at 44.1 kHz), allocate nothing in `process()`,
transfer large buffers instead of copying, and consider WebAssembly, which is faster and makes no garbage.
([Chrome: Audio worklet design pattern](https://developer.chrome.com/blog/audio-worklet-design-pattern) †,
[Mozilla Hacks: High performance Web Audio with AudioWorklet in Firefox](https://hacks.mozilla.org/2020/05/high-performance-web-audio-with-audioworklet-in-firefox/) †)
Relevant to IDEAS.md #3a (master effects) and any convolution reverb.

### 2.5 MIDI timestamps

Since Chrome 49, `event.timeStamp` is a high-resolution value on the same clock as `performance.now()`, with
microsecond resolution. ([Chrome: High resolution timestamps for events](https://developer.chrome.com/blog/high-res-timestamps) †)
The Web MIDI discussion asked for high-resolution times because millisecond timestamps cause audible jitter.
([W3C audio issue 105](https://www.w3.org/2011/audio/track/issues/105) †)
`src/ui/midi.ts` already uses `e.timeStamp` rather than reading the clock in the handler, which is correct. Keep it that
way: reading `performance.now()` inside the handler would add main-thread lag to every note.

---

## 3. Notation and engraving

### 3.1 Test that beat groupings survive a save and reopen

Dorico writes a grouping into the time signature itself (`[2+2+3]/8`), and later bars follow it.
([Dorico help: beam grouping according to meters](https://www.steinberg.help/r/dorico-pro/5.1/en/dorico/topics/notation_reference/notation_reference_beaming/notation_reference_beaming_according_to_meter_c.html) †)
Even Dorico has reports of a grouped signature reopening as plain 9/16 and then being regrouped wrongly.
([Steinberg forum: Dorico forgets beat grouped time signatures](https://forums.steinberg.net/t/dorico-forgets-beat-grouped-time-signatures/1045578) †)
LilyPond sets no default beaming for 7/8; it must be given explicitly.
([LilyPond snippet LSR 525](https://wiki.lilypond.community/wiki/LSR_525) †)

**Suggestion:** a round-trip test exists for alphaTab. The open ⚑ is Guitar Pro itself. When the user next opens an
export in GP, check 7/8 2+2+3, 23/16 8+8+7 and a grouping change mid-song. Also consider an option to show the grouping
in the time signature (`2+2+3` over `8`), which many prog charts use. (My suggestion.)

### 3.2 Get *Behind Bars*

Elaine Gould's *Behind Bars* is the standard reference for beaming, rests in irregular meters, tuplet brackets and
ties. My searches didn't reach its text, so I can't quote its rules here. Most of the app's engraving choices that are
"by eye" today (rest splitting, tuplet bracket placement, beaming across group boundaries) have an answer in it.
(No link: it is a book, Faber Music, 2011.)

### 3.3 Use SMuFL code points for any glyphs the app draws itself

SMuFL is the W3C standard that maps music symbols into Unicode, and Bravura is its reference font.
([SMuFL specification](https://w3c.github.io/smufl/latest/print.html) †) alphaTab already ships Bravura
([alphaTab's Bravura FONTLOG](https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.8.1/dist/font/Bravura-FONTLOG.txt) †).
**Suggestion:** for symbols the app draws outside alphaTab (grouping text, palette buttons, help glyphs, tuning cards'
clef art), use Bravura and SMuFL code points rather than images or text lookalikes. They'll match the score and
scale cleanly. SMuFL has a Guitar range for techniques.

### 3.4 Order of guitar techniques to add: by what survives .gp export

Spec says "later bends and mutes". Guitar Pro 8's effect list shows what GP can hold (palm mute with intensity, let ring,
bend types, vibrato, and more). ([Guitar Pro 8: Effects symbols](https://www.guitar-pro.com/docs/gp8/score/note/symbols/effects) †)
Common tab conventions: "P.M." with a dashed line for its length, "let ring" with a dashed line, "b" or a curve for bends,
`~` for vibrato, and they aren't fully standardised.
([MusicRadar: how to read guitar tab](https://www.musicradar.com/news/how-to-read-guitar-tab) †)

**Suggestion (my order):** palm mute and let ring first (span markings, simple model, metal writing uses them all the
time), then dead notes/mutes, then vibrato, then bends (the hardest: the Mustang may not report them, and they need a
pitch curve). Add each to the adapter and check it round-trips through `Gp7Exporter`.

---

## 4. Files and interop

### 4.1 Make saves atomic

`electron/main.cts:162` writes `score.xml` straight over the old file. If the app crashes or the power goes mid-write,
the user's only copy can be left half written. The usual fix: write to a temp file **in the same folder**, flush it,
then rename it over the real file. A temp file in another folder (like `/tmp`) can turn the rename into a copy plus
delete, which isn't atomic. Keep the previous file as a `.bak`.
([DEV: crash-safe JSON with atomic writes](https://dev.to/constanta/crash-safe-json-at-scale-atomic-writes-recovery-without-a-db-3aic) †,
[npm write-file-atomic, as vendored in Chrome DevTools](https://chromium.googlesource.com/devtools/devtools-frontend/+/01db97868e838f041510f299c8b359ab685e562a/node_modules/write-file-atomic/) †)
The same applies to `synth.json` and the take files (lines 163–174) and to presets (line 223).

### 4.2 Autosave to a recovery copy, separate from Save

Draw.io's desktop app keeps backups and offers recovery on the next start, kept apart from the user's explicit save.
([draw.io desktop: file state, backups and watchers](https://www.greptile.com/grepository/jgraph/drawio-desktop/docs/file-state-backups-and-watchers) †)
**Suggestion:** every minute or so with unsaved changes, write `score.xml` (atomically) to a recovery folder in the
library. On launch, if a recovery copy is newer than its project, offer it. Takes are most at risk: a great take
recorded and then lost to a crash is the worst case for this app.

### 4.3 MusicXML export, later

MusicXML 4.0 (2021) is the current interchange standard. The W3C group is now working on MNX as its successor.
([W3C Music Notation Community Group](https://www.w3.org/community/music-notation) †)
The user lives in Guitar Pro, so .gp comes first, rightly. MusicXML would add MuseScore, Dorico, Sibelius and
Finale users, if the app is ever shared.

### 4.4 alphaTab: check the hidden click track isn't in the .gp, and plan for long songs

- The playback click is a woodblock track inside the alphaTab score, hidden on screen (DECISIONS.md). **Check that it is
  left out of the .gp export.** One alphaTab issue reports that percussion tracks in exported files play no sound in
  Guitar Pro 8 under RSE, which suggests exported drum tracks are a weak spot anyway.
  ([alphaTab #2467](https://github.com/CoderLine/alphaTab/issues/2467) †)
- alphaTab has no documented list of `Gp7Exporter` limits ([Gp7Exporter reference](https://alphatab.net/docs/reference/types/exporter/gp7exporter/) †),
  so the GP test file from build step 5 is the real spec. Keep growing it as features are added.
- For long scores: alphaTab can render a range of bars and renders in chunks. Very large HTML5 canvases hit browser
  limits. ([alphaTab layouts](https://alphatab.net/docs/showcase/layouts) †,
  [alphaTab core settings](https://alphatab.net/docs/reference/types/coresettings/) †,
  [alphaTab discussion #481](https://github.com/CoderLine/alphaTab/discussions/481) †)
  Worth a test with a 200-bar song before the user writes one.

---

## 5. Editing and input UX

### 5.1 Speed is the feature: compare against Finale Speedy Entry and Sibelius

Across notation-app forums, Finale's Speedy Entry and Sibelius's one-key entry are named as the speed benchmarks.
Dorico is criticised for needing more keys per action, and for always choosing the octave nearest the last note.
([Steinberg forum: Finale's Speedy Entry in Dorico](https://forums.steinberg.net/t/deeply-desired-finales-speedy-entry-inside-of-dorico/936449?page=6) †,
[Steinberg forum: speedy keyboard entry in Dorico](https://forums.steinberg.net/t/the-hassle-of-speedy-computer-keyboard-note-entry-in-dorico/96300) †,
[MuseScore: comparison of MuseScore, Finale, Dorico and others](https://musescore.org/en/node/270264) †)

**Suggestions:**
- Letter entry (A–G) shares Dorico's nearest-octave problem. Shift+↑/↓ already fixes the octave after entry, which is
  MuseScore's approach too ([MuseScore handbook](https://handbook.musescore.org/basics/entering-notes-and-rests)).
  (An earlier draft suggested Shift+letter for this; A1 suggests Shift+letter for chords instead.)
- Count keypresses for common jobs (a bar of 16ths, a 7:4 group, a meter change) against Guitar Pro. That's the
  open question "what does he find slow in Guitar Pro?" made measurable.
- Dorico users remap keys to match the app they came from. ([MuseScore comparison](https://musescore.org/en/node/270264) †)
  A *Guitar Pro keys* preset for the shortcuts would ease the switch.

### 5.2 Audition notes while moving the cursor

In Guitar Pro 8, Alt+Left/Right moves through entered notes and sounds them without starting playback.
([Guitar Pro 8: entering notes](https://www.guitar-pro.com/docs/gp8/score/note/note-input) †)
The user will expect this. Edits already sound through the Synth Engine at once, so this may be a small addition. Check
CONTROLS.md first.

### 5.3 Use the Mustang's buttons as the transport

MuseScore strongly recommends putting its real-time *Advance* key on a MIDI key or pedal rather than the computer
keyboard. ([MuseScore handbook: note input modes](https://musescore.org/en/handbook/3/note-input-modes) †)
For a guitarist, reaching for the keyboard mid-take is worse. The Mustang has buttons, and they send SysEx
([Linux Audio Users list: Mustang aseqdump dumps](https://lists.linuxaudio.org/archives/linux-audio-user/2011-January/075389.html) †).
**Suggestion:** once the MIDI logger has captured them, map Record, Stop, Undo-last-take and Re-record to the guitar's
buttons (configurable in Settings).

### 5.4 Confirm the headline is still unique

Guitar Pro 8's MIDI capture is still beat by beat, not real time.
([Guitar Pro 8: MIDI capture](https://www.guitar-pro.com/docs/gp8/tools/midi-capture) †)
So the spec's headline feature still fills a real gap as of GP8.

---

## 6. Accessibility

MuseScore 4 is the benchmark: screen reader support, the whole UI working from the keyboard, sizes and colours for low
vision, and braille input and output.
([MuseScore 4 accessibility tutorials](https://musescore.org/en/node/334223) †,
[MuseScore 4: a screen reader user's first impressions](https://musescore.org/en/node/339360) †)
The app is already keyboard first, and themes already cover colour. **Cheap wins:** give every panel control an
accessible name (`aria-label` on knobs and icon buttons), make sure every control is reachable by Tab, and announce the
cursor position ("bar 12, beat 3, F sharp, string 2") in an `aria-live` region. Low priority for a one-user app, but cheap
to keep from getting worse.

---

## 7. Hardware: the Mustang

### 7.1 The SysEx stream may settle the hammer-on question

DECISIONS.md flags legato detection as the biggest unknown (⚑: same velocity within 400 ms reads as a hammer-on). Reports
say the Mustang sends **both** note messages (pitch, velocity) **and** SysEx, and that the game reads fret position and
strums from the SysEx. ([RhythmGamingWorld forum: Mustang Pro audio feedback](https://rhythmgamingworld.com/?p=397447) †,
[CDM: How the Rock Band 3 Fender Mustang works as a MIDI guitar](https://cdm.link/2010/10/rock-band-3-fender-mustang-pro-midi) †)
If fret changes and strums arrive as separate SysEx events, then a new fret with no strum event **is** a hammer-on or
pull-off, with no velocity guessing.

**Suggestion:** turn SysEx on so the MIDI logger can see it. Today `src/ui/midi.ts:38` asks for
`requestMIDIAccess({ sysex: false })`, so any SysEx the Mustang sends is dropped before the app sees it. Asking for
`sysex: true` also needs Electron's permission handler to allow it. Then log a strum, a hammer-on and a pull-off and compare. The official
Fender/Harmonix MIDI user guide (2010) exists and may document the format.
([Mustang Pro-Guitar manual, MIDI section](https://manualsdir.com/manuals/103077/rock-band-fender-mustang-pro-guitar-rock-band-3.html?page=3) †)
Don't confuse it with the Rock Band *chart file* channel layout, which is a different thing.
([GuitarGame chart formats: Pro Guitar](https://thenathannator.github.io/GuitarGame_ChartFormats/Chart-File-Formats/mid-format/Tracks/Pro-Guitar) †)

### 7.2 Channels

The guitar sends each string on its own channel, 1–6 by default, and the Squier Stratocaster controller reportedly sends
the same messages. ([CDM](https://cdm.link/2010/10/rock-band-3-fender-mustang-pro-midi) †) That matches the app's
assumption, and it means the Squier would work too.

---

# Part C: Aesthetics and UX

How the app looks and feels, and how to make it a calm place to write music. This part leaves out everything below the
Preset browser on the Synth Engine page: that is already in very good shape.

**How I looked:** screenshots of the renderer (`vite`, Chromium via the project's Playwright) at 1440×900 in all three
themes and at 1100×760 in Dark: Notate, Tab, the Recording panel, Settings, the Synth Engine top, the F1 list and the
meter box. Notes marked *(seen)* come from those screenshots, taken 2026-12-28. Code references are to the files
named.

## C0. What "calm" means here

The aim, in the user's words: a comfortable app that brings peace while you create, playful and sensible and low-key,
that puts the user in the hot seat and tries to extract nothing from them. The design literature has names for this:

- **Calm technology** (Amber Case). Eight principles, of which these fit an editor best: technology "should require
  the smallest possible amount of attention"; "give people what they need to solve their problem, and nothing more";
  use the periphery, which "is informing without overburdening"; "technology can communicate, but doesn't need to
  speak"; it "should work even when it fails"; and the right amount of technology "is the minimum needed". On alerts:
  use them "when deleting important pieces of content, for an emergency", or when the user opted in. The tea kettle is
  the model: it "does not draw constant attention to itself until necessary". ([calmtech.com](https://calmtech.com/))
- **Humane product principles** (Center for Humane Technology community, marked as a draft): respect attention "as a
  finite, valuable resource", prefer "minimalist interfaces that remove unnecessary elements", and be "metrics-informed
  but values-driven". ([Draft Humane Product Principles](https://humanetech.substack.com/p/draft-humane-product-principles))
- **Creativity support tools** (Ben Shneiderman). Four of his principles fit: support exploration; provide **rich
  history-keeping** so users can "go back to earlier alternatives"; design with **low thresholds, high ceilings and wide
  walls**; and use a **multilayer interface** "that allows novices to begin a first layer and move up as their
  experience increases". He also says developers should understand that benchmark task completion "is giving way to
  playful exploration". ([Shneiderman, Creativity Support Tools, CACM 2007](https://www.cs.umd.edu/~ben/papers/Shneiderman2007Creativity.pdf))
- **Jakob's law:** users "prefer your site to work the same way as all the other sites they already know". For us,
  that means Guitar Pro (Part A). **Hick's law:** more choices take longer to decide; "group options, use sensible
  defaults, and reveal advanced settings only when needed". ([Laws of UX, UK DfE accessibility guide](https://accessibility.education.gov.uk/profession-guidance/interaction-design/laws-of-ux) †,
  [lawsofux.com](https://lawsofux.com/index.md) †)
- **Focus modes.** iA Writer's founder wanted the focus of a typewriter, where "you focus 100 percent on what you want
  to say". Its full-screen view is "a blank screen with just text". ([Hack Design: iA Writer](https://www.hackdesign.org/toolkit/ia-writer/) †)

**What the app should never do** (from the deceptive-design catalogues: confirmshaming, forced action, sneaking, and
nagging; [Canada ISED: types of dark patterns](https://ised-isde.canada.ca/site/office-consumer-affairs/en/types-dark-patterns) †,
[Gray et al. ontology](https://www.uio.no/studier/emner/matnat/ifi/IN5470/v25/gray-et-al-darkpatterns.pdf) †). Worth writing
down as a rule for every agent working on the app (my list):
- No streaks, badges, "you haven't written in 3 days", tips of the day, or "what's new" pop-ups at launch.
- No account, sign-in, telemetry prompt or rating request.
- No sound, motion or colour that asks for attention unless the user's work is at risk.
- Neutral wording in every question. "Discard changes?" is fine; "Are you sure you want to lose all your hard work?"
  isn't.
- The user's files are theirs: plain folders, readable XML, no lock-in. The project format already does this.

## C1. What it looks like today *(seen)*

What works, and should be kept:
- **The parchment sheet with rollers, the Papyrus/MedievalSharp headings and the ❦ flourishes** give it a real identity.
  It's playful without being loud, and the scroll costs nothing to draw (DECISIONS.md).
- **The meter box** (T) is the best piece of UI in the app. It shows the current value, examples to type, and what
  Enter and Shift+Enter do, with three clear buttons. Every box should follow it.
- **The ghost note, the barline hover menu and click-to-edit signatures** are discoverable and direct.
- **Animations are off by default,** and the status bar is quiet. Both are calm by default.
- **The F1 list and the Glossary** explain controls in plain words, grouped for learning.

What gets in the way:
1. **The chrome eats the window.** At 1440×900 there are three stacked bars before the score (window tabs and
   transport; the toolbar, which wraps onto a second row; the instrument row): about 195 px, 22% of the height. At
   1100×760 the top bar wraps too, putting the song name and Open/Save/Export on their own line: about 245 px, 32%.
   Meanwhile a short song uses only the top quarter of the sheet.
2. **Everything has the same weight.** Every control has the same 2 px border: Record, Play, Export, Undo, the
   duration buttons, the instrument tab. Nothing tells the eye where to go first, and the screen reads as a grid of
   boxes. Disabled buttons (Tie, Accent, H/P, Slide, Tuplet with nothing selected) look nearly like enabled ones.
3. **Rare and frequent actions sit side by side.** *Transpose all − +*, the *re-finger* menu and *+ Measure / −
   Measure* share the main toolbar with durations, which are used every few seconds. (Hick's law, above.)
4. **The instrument colour replaces the theme's colour.** `App.svelte` sets `--primary` to the part's colour, so
   Dark's gold and Papyrus's rust become cyan everywhere: the active window tab, pressed buttons, checkboxes and the
   cursor. On parchment the cyan clashes. MuseScore's design review found the same problem: one colour "used to mean
   different things in different parts of the interface"
   ([MuseScore: responses to Tantacrul's review](https://musescore.org/en/handbook/developers-handbook/ux-design/design-reviews-and-responses/tantacrul-music-software)).
5. **Dark is pure black with pure white text and grey #777 borders.** That's maximum contrast, which is tiring over a
   long session. Material Design recommends a dark grey surface (#121212), lighter surfaces for raised elements, and
   notes that shadows can't be seen on black ([Material: dark theme](https://m2.material.io/design/color/dark-theme) †).
6. **Rotated side tabs.** "Recording" and "Tuning" are written sideways. In Tinker's classic studies, text rotated
   90° was read about 205% slower ([Wigdor & Balakrishnan, citing Tinker](https://www.dgp.toronto.edu/public_user/ravin/papers/ecscw2005_textorientation.pdf) †).
   With two short words it isn't a disaster, but it's the one place the app makes you tilt your head.
7. **Small noise on the score.** "1+1+1+1" sits above bar 1 of plain 4/4, where the grouping is the default and says
   nothing. The fill mark "−5/8" over an unfinished bar is useful but cryptic to a newcomer.
8. **Settings mixes three things.** Preferences (Appearance, Editing), a calibration and diagnostics tool (MIDI
   device, MIDI logger) and the full Glossary, on one long page. A long select in the Recording panel is cut off
   ("Overwrite from the cu").

## C2. Layout and navigation

1. **One slim top bar, one row.** Window switcher on the left, transport in the middle, song name and a single File
   (⋯) menu on the right. Open, Save and Export already have Mod+O, Mod+S and Mod+E, and Electron's menu bar holds
   them. Guitar Pro's toolbar does the same: buttons "may disappear in smaller views but remain accessible through the
   menus" ([GP8 main screen](https://www.guitar-pro.com/docs/gp8/basics/first-steps/main-screen)). Make it a rule that
   the top bar never wraps: things overflow into the ⋯ menu instead.
2. **The toolbar: one row, ordered by how often things are used.** Durations, dot, rest, tie, tuplet first; then
   articulations (accent, H/P, slide); then Undo/Redo. *Transpose*, *re-finger* and *± Measure* move to a ⋯ overflow
   and to where they apply: ± Measure is already in the barline hover menu, and transpose fits a right-click on a
   selection. Zoom moves to the status bar's right end, where it's out of the way. (Ordering by frequency is Hick's
   law; the placements are my suggestion.)
3. **The instrument row only when it's needed.** With one instrument, put the name chip at the start of the toolbar
   row and the row disappears. That's about 50 px back. With two or more, show the row.
4. **Notate / Tab / Both.** Notate and Tab are "two views of one score" (SPEC.md). They're a view switch, not windows
   like Synth Engine and Settings. Guitar Pro shows standard notation and tab together on one staff system, with each
   note in both ([GP: entering notes](https://www.guitar-pro.com/docs/gp8/score/note/note-input),
   [GP: musical notation](https://www.guitar-pro.com/docs/gp8/score/musical-notation)), so GP7 users will expect
   *Both*. Suggestion: a small segmented control at the top-left of the sheet, **Notation · Tab · Both**, and window
   tabs for Score, Synth Engine and Settings. alphaTab can draw standard and tab staves together. In *Both*, the
   cursor's staff decides whether A–G or frets apply. This is the biggest navigation change here, so it would need a
   DECISIONS.md entry.
5. **Let the score have the space.** With a short song, the sheet could end below the last system instead of filling
   the window, or show the empty bars A6 suggests, ready to fill. For long songs, offer alphaTab's horizontal layout
   as a view option ([alphaTab layouts](https://alphatab.net/docs/showcase/layouts) †). Some guitarists prefer one long
   line that scrolls with playback.
6. **A focus mode.** One key (F11, or Mod+Shift+F if F11 is taken) hides the toolbar, the instrument row and the
   panels, leaving the sheet, a thin transport and the status bar. GP has full screen and lets you "hide any panel
   except the workspace and toolbar" ([GP8 main screen](https://www.guitar-pro.com/docs/gp8/basics/first-steps/main-screen)).
   iA Writer shows why (C0). Keys keep working, and moving the mouse to the top edge brings the toolbar back while it's
   needed.
7. **Side panels with horizontal labels.** Replace the rotated words with a small icon and a short horizontal label
   ("Rec", "Tune"), or put the two toggles as text buttons at the right end of the toolbar. Opening a panel can keep
   pushing the score; that's fine.
8. **Window keys.** Mod+1–4 could switch Score / Tab / Synth / Settings, but Guitar Pro uses Ctrl+1–4 for voices
   ([GP shortcuts](https://www.guitar-pro.com/docs/gp8/appendix/shortcuts)), which Part A keeps free. Use Mod+Alt+1–4,
   or F2–F5 next to F1's help.

## C3. Visual design

1. **Hierarchy through weight, not boxes.** Borders only on text fields, the meter/BPM fields and the transport group.
   Toolbar buttons are flat: no border at rest, a soft background on hover, filled when pressed (as now). Record keeps
   its red. Disabled buttons drop to about 35% opacity with no border, so "not now" reads at a glance. Ableton is
   praised for keeping tools in "expandable and collapsible tabs, eliminating the need for countless windows and
   menus" ([TrustRadius: Ableton Live reviews](https://www.trustradius.com/products/ableton-live/reviews/all) †) and for a
   resizable, consistent interface ([PCWorld](https://www.pcworld.com/article/3040158/ableton-live-review-this-digital-audio-workstation-does-it-all.html) †).
2. **Draw icons on one grid.** The duration glyphs are good. Make the text buttons (Tie, Accent, H/P, Slide, Tuplet)
   match them: either all glyphs (Bravura has tie, accent and tuplet symbols, see B 3.3) with the word in the tooltip,
   or all words. MuseScore's review asked for icons "on a grid" with consistent sizes
   ([MuseScore responses](https://musescore.org/en/handbook/developers-handbook/ux-design/design-reviews-and-responses/tantacrul-music-software)).
3. **One colour, one meaning.** Keep the theme's `--primary` for the app (active window tab, pressed buttons,
   checkboxes, focus rings), and give the part's colour its own variable, e.g. `--part`, used for the part's own marks:
   the cursor, the selection, its name chip and its notes in a multi-part view. Dark stays gold, Papyrus stays rust,
   and the cyan cursor still tells you which instrument you're on. (Fixes C1 item 4; this follows the colour rule in
   `global.css`.)
4. **Soften Dark ("night").** Raise `--bg` from #000 to a very dark warm grey, lift `--surface` a step above it, take
   borders from #777 to a lower-contrast tone, and set text slightly off-white. Keep it clearly darker than Material's
   #121212 if the user likes deep night; the point is to stop pure white on pure black and give raised surfaces
   somewhere to go. ([Material dark theme](https://m2.material.io/design/color/dark-theme) †) Check text contrast stays
   at or above WCAG AA (4.5:1). Any change here is the user's call, since the spec fixes the theme colours.
5. **Spacing groups, boxes don't.** The Utopia space scale is right; the issue is that groups are made with borders
   (the transport box, every button). Gestalt proximity says items close together read as a group, so use
   `--space-3xs` inside a group and `--space-s` or more between groups, and drop the borders (Laws of UX, *Law of
   Proximity*: [lawsofux.com](https://lawsofux.com/index.md) †). Fewer distinct gap sizes overall: 3xs inside, s between,
   l around sections.
6. **Type.** Small mono everywhere makes panels dense. Keep mono for numbers and values (BPM, frets, 30 ms, 23/16),
   where it lines up, and consider a calm proportional face for labels and sentences (Settings, the help text,
   panel labels). Papyrus stays for titles and window names, the playful layer. Fix truncated selects with a wider
   panel or shorter option text ("Overwrite", "Insert").
7. **Quieter score marks.** Show the grouping label only where it isn't the default for its meter (DECISIONS.md
   already defines the defaults), and always for odd meters. Make the fill mark friendlier: "¾ beat short", or
   `−5/8` with a tooltip saying what it means and a click opening the fix menu (A2/A3).

## C4. Feedback that doesn't shout

1. **Status in the periphery, problems near the cursor.** The status bar is the calm periphery (calm principle 3).
   But a refusal ("won't fit in the measure") is about the thing you just did, and users "often miss notifications
   far from their focus of attention" ([LogRocket: toast notifications, citing NN/g](https://blog.logrocket.com/ux-design/toast-notifications) †).
   So show refusals as a small tag next to the cursor for a few seconds, and also in the status bar.
2. **Undo instead of "Are you sure?"** Every edit is undoable, so the only questions should be the ones calm tech
   allows: losing unsaved work, and deleting a file or preset. With autosave (B 4.2), even "discard changes?" happens
   less often. When something big happens without a question (pushing music in A2, a take committed), show a quiet
   line with an Undo button. Snackbars "stay on screen longer … giving them a grace period to reverse their action"
   ([LogRocket: sheets, dialogs and snackbars](https://blog.logrocket.com/ux-design/sheets-dialogs-snackbars/) †).
3. **Nothing pops up during playback or recording.** Hold messages until playback stops. Chrome's toast guidance
   likewise says to hold toasts while a modal is open, since they'd be missed
   ([Chrome: persistent toast notifications](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/persistent-toast-notifications?hl=en) †).
   A recording guitarist's eyes are on the strings.
4. **Saved is quiet.** The • after the song name is the right size of signal. Keep it, and when saving, fade "Saved"
   in the status bar instead of any dialog.
5. **Keep selection after delete,** so keyboard work can carry on. MuseScore's review: "leave something selected
   after deleting something" ([MuseScore responses](https://musescore.org/en/handbook/developers-handbook/ux-design/design-reviews-and-responses/tantacrul-music-software)).
   Check the app does this in both views.

## C5. Learning the app without being taught at

1. **An empty song says how to start, once, on the sheet itself.** In a blank score, faint text on the parchment:
   "Type A–G, click the staff, or play your guitar · F1 for every key". It disappears with the first note and never
   comes back for that song. No tours and no pop-ups. MuseScore's review found its tour button went unnoticed, because
   "most people won't notice it's there" ([MuseScore responses](https://musescore.org/en/handbook/developers-handbook/ux-design/design-reviews-and-responses/tantacrul-music-software)).
   Help that sits where the work happens beats help in a separate place.
2. **Every button's tooltip shows its key.** GP's palette shows the shortcut for each button "to enable faster input"
   ([GP: entering notes](https://www.guitar-pro.com/docs/gp8/score/note/note-input)). Some buttons here have titles with
   keys and some don't. Make it all of them, in one format ("Tie — L").
3. **Layers, per Shneiderman.** A *Simple / Full* toggle on the toolbar: Simple shows durations, dot, rest, tie,
   undo; Full adds the rest. New users start on Simple and are never shown more than they need. (Shneiderman's
   multilayer idea; the split is mine.)
4. **Settings in sections.** A left-hand list: *Appearance*, *Editing*, *Guitar* (MIDI device, the Mustang's strings,
   Calibrate), *Diagnostics* (the MIDI logger, collapsed), *Keys* (the glossary). That's progressive disclosure: show
   the essentials first and reveal more when it's needed ([Laws of UX, DfE](https://accessibility.education.gov.uk/profession-guidance/interaction-design/laws-of-ux) †).
   In the browser build, the "Web MIDI isn't available" notice can be grey rather than red. It isn't an error the user
   can fix, just a fact about the browser.
5. **A searchable F1.** See A5: let the help list filter as you type and run what you pick.

## C6. Safety to explore

1. **History you can see.** Shneiderman: rich history-keeping lets users "compare the many alternatives, and … go back
   to earlier alternatives to make modifications"
   ([Shneiderman 2007](https://www.cs.umd.edu/~ben/papers/Shneiderman2007Creativity.pdf)). The app has unlimited
   undo and keeps takes. A small *History* list (each step named: "Tuplet 5:4, bar 7", "Take 3 committed") lets the
   user jump back to any point. *Sketches*, named snapshots of the song ("before the solo rewrite"), stored in the
   project folder, would make trying a wild idea feel free. (My suggestion, following his principle.)
2. **Takes are drafts, not failures.** Keep every take, even rejected renders, in `takes/` (already the design), and
   show them as a quiet list rather than deleting them. Nothing played is ever lost.
3. **Graceful failure** (calm principle 6: "work even when it fails"). If the guitar is unplugged mid-take, keep what
   was recorded and say so in the status bar. If the sound font fails to load, editing still works silently. If a .gp
   export hits something it can't write, export the rest and list what was left out.

## C7. Small playful touches (all optional, all off when Animations is off)

These are my suggestions; the principle is "playful exploration" (Shneiderman) without asking for attention (Case).
- **Ink settling.** A placed note fades in from a slightly darker ink over ~120 ms, as if the quill just touched the
  sheet. A deleted note fades out. Gone entirely with Animations off.
- **A gentle cursor.** The cursor's blue bar could take the part colour with a soft glow in Dark, and a darker
  ink-brown in Papyrus. A tiny quill as the hover pointer over the staff fits the scribe theme.
- **The roller moves with playback.** When a long song scrolls during playback, the wooden rollers could turn
  slightly. It costs one gradient offset.
- **Seasonal or time-of-day themes? No.** Anything that changes on its own draws attention. Themes change only
  when the user picks one.

## C8. A size budget to test against

To keep the score the hero, set limits and check them with the same Playwright screenshots used here (the
`test/e2e` setup already drives the app):
- **Chrome above the sheet:** at most about 12% of the window height at 1440×900, and 15% at 1280×800 (a common
  laptop size). Today: about 22%.
- **No wrapping** in the top bar or toolbar at the 720 px minimum width (SPEC.md); overflow goes into ⋯ menus.
- **Text contrast:** WCAG AA in all three themes, including muted text and disabled buttons.
- **Targets:** toolbar buttons at least 24×24 px (WCAG 2.2, cited in [Laws of UX, DfE](https://accessibility.education.gov.uk/profession-guidance/interaction-design/laws-of-ux) †).
