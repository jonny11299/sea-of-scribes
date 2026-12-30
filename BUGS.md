# Bugs and fixes to make

Noted by the owner while using the app, 2026-12-29. Not fixed yet: each is waiting to be picked up. Every entry has the
owner's words exactly as written, then an interpretation against the code as it is now, and the questions to settle
before building. When one is fixed, move its choices to [DECISIONS.md](DECISIONS.md), add its controls to
[CONTROLS.md](CONTROLS.md), and delete it here.

| # | Fix | Size |
| --- | --- | --- |
| [5](#5-maybe-rebuild-piano-soft-and-piano-hard) | Maybe rebuild Piano Soft and Piano Hard from new recordings. **Set aside** by the owner, 2026-12-29 | Small (no code) |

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

