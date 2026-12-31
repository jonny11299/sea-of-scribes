# Bugs and fixes to make

Noted by the owner while using the app, 2026-12-29 and 2026-12-31. Not fixed yet: each is waiting to be picked up.
Every entry has the owner's words exactly as written, then an interpretation against the code as it is now, and the
questions to settle before building. When one is fixed, move its choices to [DECISIONS.md](DECISIONS.md), add its controls to
[CONTROLS.md](CONTROLS.md), and delete it here.

| # | Fix | Size |
| --- | --- | --- |
| [5](#5-maybe-rebuild-piano-soft-and-piano-hard) | Maybe rebuild Piano Soft and Piano Hard from new recordings. **Set aside** by the owner, 2026-12-29 | Small (no code) |
| [8](#8-hear-a-render-before-committing-it) | Hear a render before committing it | Small to medium |
| [9](#9-a-note-longer-than-a-measure-is-one-selectable-note-per-measure) | A note longer than a measure: one selectable note per measure, tied | Medium |
| [10](#10-accents-clearly-louder-in-playback) | Accents clearly louder in playback | Small |

Fixed 2026-12-29 and moved to DECISIONS.md: 1 (tuning keeps the pitches; out-of-range notes red on Tab), 2 (New and
Save As; asking before renaming a project), 3 (♯ / ♭ buttons; the Transpose menu), 4 (accents heard), 6 (greyscale
themes), 7 (the top bar keeps the transport centred).

## 5. Maybe rebuild Piano Soft and Piano Hard

**Set aside** by the owner, 2026-12-29: ignore for now.

**As written**

> I may end up re-exporting the Piano Soft and Piano Hard samples to rebuild those instruments. Not entirely pleased with
> the sounds I picked, but it's nothing that you did wrong. Other sounds are fantastic. Nothing to do for now, just file
> this away as a possible future edit.

**Interpretation**

- Nothing to do until new recordings arrive. To rebuild then: put the new exports in `new-samples/multi-sample` under
  the same file names, run `python3 scripts/instruments.py`, and check the result. The script rebuilds every instrument
  and `samples/instruments/instruments.json`.
- What the script expects (DECISIONS has the details): notes every half octave from C1, each held in an 8 s slot.
  Pianos are not retuned (their stretch tuning is kept), and the soft and hard recordings are lined up note by note
  (up to ±5 ms) so Piano Multi's Blend doesn't cancel. New recordings should keep the same timing, or the script's
  constants change with them.
- Piano Multi, and the Piano Soft and Piano Hard presets, follow automatically.

## 8. Hear a render before committing it

Noted 2026-12-31.

**As written**

> I'm struggling to play the sheet music mid-render and this is actually somewhat important. Until I commit a render,
> I'm not able to listen to the sheet music that is being rendered. Can we make this possible? I'm not sure if it's a
> bug that's preventing me from listening to sheet music that is pre-commit from midi, or if it's a technical hurdle,
> but I would like to be able to do this.

**Interpretation**

- Not a technical hurdle: the preview is a real score handed to alphaTab (RenderPanel's live preview, drawn through
  `preview()` in ScoreView), so its MIDI, and the Synth Engine's notes, are the preview's. A quick check on
  2026-12-31 with a made-up 8-note take on an empty song: Play and Space both started and stopped playback with Render
  take open, and the Synth Engine held the preview's 8 notes. So the simple case works, and something about the real
  case stops it. Reproduce it the owner's way first (a MIDI clip, Write to score, then Play or Space on Notate).
- Likely causes, from the code:
  - **It starts from the top.** `startTick` starts at the selected note, but the preview's notes aren't the editor's,
    so nothing is found and playback starts at bar 1, possibly far from the render. With a render deep in the song it
    sounds like the render isn't playing.
  - **No way to choose where.** While previewing, the score can't be clicked (`targetAt` returns null), the cursor
    isn't drawn (`updateOverlays` clears it) and the score's keys are off (keys.ts: `if (app.render) return`).
  - **Any change stops it.** Every knob turn, grid toggle or offset nudge re-renders the preview, and a new score
    reloads alphaTab's MIDI, which stops playback.
- Fix to aim for: Play during a render starts at the render's first measure (or the selected bar if it's inside the
  render) and plays the preview; the playback cursor shows; and a change while playing keeps playing from about the
  same place, or at least restarts there, not at bar 1.

**To decide**

- Where should Play start during a render: always the render's first bar, a bar or two before it (to hear the lead-in),
  or a bar you click?
- Should a change while playing restart from the render's start, or carry on from where playback was?

## 9. A note longer than a measure is one selectable note per measure

Noted 2026-12-31.

**As written**

> A note that is longer than a full measure should actually be split up into one note per measure with a tie between.
> I noticed a bug where, when there was an 8-measure long tied group of 8 notes that appeared due to a render with "end
> note only once the next note starts" (or whatever that button is) selected, and I tried to move the cursor to select a
> future note, it would move past that whole group of 8 measures. I could not click on these notes nor select them via
> arrow key until I held shift and pressed left to shorten the length to 4 measures. I should be able to select each
> individual whole note and delete it. Keep in mind that a whole note is only a full measure when it's in 4/4, and that a
> 6/4 time signature would need a dotted whole note to represent the full measure.

**Interpretation**

- The cause: a render keeps a note that crosses a barline as one note in the model, 8 measures long (DECISIONS:
  "Rendered notes that cross a straight window boundary stay one note (also across barlines, which the layout ties)").
  The score draws it as 8 tied whole notes, but it is one event, so the cursor, clicks and arrows treat it as one.
  The button is Render take's legato option ("hold each note until the next one starts").
- Notes the editor writes over a barline are already split into separate tied notes, one per drawn value, each
  selectable (DECISIONS: "Notes the editor writes over a barline …"). Do the same for renders: split at every barline,
  and write each measure's piece as the values that fill it in that meter (whole in 4/4, dotted whole in 6/4 and 12/8,
  whole tied to a quarter in 5/4, and so on, as the layout already draws them).
- The model still allows a note that spills over a barline: you get one after a meter change, and on reading files that
  use it. Splitting those too (on load, after a meter change) would make every note selectable bar by bar. Check
  whether anything relies on the long form, such as the Synth Engine holding tied notes as one, which works from
  alphaTab's MIDI and so should be unaffected.
- Deleting one piece leaves a rest there, and the notes before and after it are no longer tied across it.

**To decide**

- Split only renders, or every note that crosses a barline (meter changes, opened files) as well?
- Inside a measure, does a render still keep notes that cross a beat as one note (as now), or split them too?

## 10. Accents clearly louder in playback

Noted 2026-12-31.

**As written**

> I'm kind of curious to control volume with the accents in "notate" and "tab" cuz they currently don't really change
> the volume of the note and I think they should

**Interpretation**

- Accents already play louder (DECISIONS, BUGS 4: "Accents are heard"): an accented note plays at velocity 127 and
  others at 95. Through the Synth Engine's velocity curve ((v/127)^1.5) that is 1.0 against 0.647 of the level, about
  3.8 dB, which is easy to miss, especially on a sample with little velocity response. General MIDI gets the same
  velocities.
- The Velocity panel (now in Render take) doesn't change playback: it decides which recorded notes are written as
  accents.
- Fix: make the difference clearly audible, and probably adjustable. One way: a setting "Accent boost" (in dB, or as the
  plain notes' level) with a default near 6 dB, applied the same through the Synth Engine and General MIDI. Lowering
  the plain notes' velocity and keeping accents at 127 keeps the loudest notes where they are now.
- Check that accents sound in every place a score plays: Notate and Tab, every part, the Synth Engine's samplers and
  waveform synth, the Drum Sampler, and General MIDI.

**To decide**

- Fixed and louder, or a setting? If a setting: in Settings, or per part in the Mixer?
- Should plain notes get quieter (accents stay at full level) or accents louder (risking clipping)?
