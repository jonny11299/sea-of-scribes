# Bugs and fixes to make

Noted by the owner while using the app, 2026-12-29. Not fixed yet: each is waiting to be picked up. Every entry has the
owner's words exactly as written, then an interpretation against the code as it is now, and the questions to settle
before building. When one is fixed, move its choices to [DECISIONS.md](DECISIONS.md), add its controls to
[CONTROLS.md](CONTROLS.md), and delete it here.

| # | Fix | Size |
| --- | --- | --- |
| [5](#5-maybe-rebuild-piano-soft-and-piano-hard) | Maybe rebuild Piano Soft and Piano Hard from new recordings. **Set aside** by the owner, 2026-12-29 | Small (no code) |
| [7](#7-the-top-bar-on-small-and-medium-screens) | A better top bar layout on small and medium screens | Small |

Fixed 2026-12-29 and moved to DECISIONS.md: 1 (tuning keeps the pitches; out-of-range notes red on Tab), 2 (New and
Save As; asking before renaming a project), 3 (♯ / ♭ buttons; the Transpose menu), 4 (accents heard), 6 (greyscale
themes).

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

## 7. The top bar on small and medium screens

**As written**

> Make the top layout better on smaller / medium screens, once the transport controls move to the top right instead of
> the center it looks weird.

**Interpretation**

- The top bar (`src/ui/TopBar.svelte`) is one wrapping flex row: the window tabs, then the transport, then the project
  block (name, save note, and the New, Open, Save, Save As and Export buttons). The tabs and the project block each take
  half the spare room, so on a wide window the transport sits in the middle.
- When the window narrows, the project block is the first thing to wrap onto a second row. The transport is then the
  last item on row one and is pushed to the right edge, and the second row holds the project block alone. That's the
  look the owner means. Adding New and Save As (bug 2) made the project block wider, so this happens sooner.
- There are no breakpoints in the bar: every layout comes from wrapping.
- Likely fix: choose the layouts on purpose instead of leaving them to wrapping, for example:
  - medium: tabs left and project right on row one, the transport centred on its own row (or the reverse);
  - small: the file buttons collapse into one File menu, so all three groups fit on one row for longer.

**Owner's answers, 2026-12-29**

> Playback should just stay centered with something else moving down, yes. File menu on small windows is okay. Yeah I
> guess that's my main issue really, playback should stay centered.

- The main rule: the transport stays centred at every width. When the bar runs out of room, the tabs or the project block
  move down to a second row; the transport never slides to the side.
- On small windows, New, Open, Save and Save As may fold into one File menu (shortcuts unchanged).
- Still open, to choose when building: the exact widths. The smallest window the desktop app allows is 720 px wide. A
  likely approach is to measure where the bar stops fitting, not to fix pixel breakpoints, since the text size setting
  changes the widths.
