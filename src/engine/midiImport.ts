/**
 * A MIDI file dropped on the Record tab becomes a take (and a clip of it). A file can carry its own tempo and
 * meter; the Record tab asks what to do with them, after Ableton's Arrangement import (which asks whether to take the
 * file's tempo and time signature, and otherwise keeps the notes' beats at the Set's tempo):
 *
 * - **everywhere**: the whole song takes the file's opening tempo, and from the measure the file is dropped on its
 *   meters and tempo changes too; the notes keep their beats (which now land where the file had them, in time too);
 * - **here**: the same, but only from the measure it is dropped on;
 * - **no**: the song keeps its tempo; the notes keep their beats, played at the song's tempo.
 *
 * Underneath, a take is placed by beats (`song`) or by seconds through the file's tempo map (`exact`, as a recording
 * would be). A take by beats keeps the file's opening tempo as its own, so a clip's Native BPM can stretch it from
 * there.
 *
 * The notes are stored exactly: the take's tuning is `drums` (every string open at MIDI 0), so a note's fret is its
 * MIDI number; writing to the score fingers them for the instrument.
 */
import { frac, type Fraction } from './fraction';
import type { TimeSig, TempoChange } from './model';
import type { Take, TakeNote } from './take';
import { midiBpmAt, midiSeconds, type MidiFile } from './midifile';
import { bpmAt, qToSec, secToQ, type Timeline } from './timeline';

export type ImportTiming = 'everywhere' | 'here' | 'no';

const lastTick = (f: MidiFile) => f.notes.reduce((m, n) => Math.max(m, n.tick + n.ticks), 0);

/** The file's own measures, from its start through its last note: each one's meter and tempo (for applyTiming). */
export function fileMeasures(f: MidiFile): { time: TimeSig; bpm: number; tempos: TempoChange[] }[] {
	const out: { time: TimeSig; bpm: number; tempos: TempoChange[] }[] = [];
	const end = Math.max(1, lastTick(f));
	let time: TimeSig = { num: 4, den: 4 };
	for (let start = 0; start < end && out.length < 2000; ) {
		// A meter takes effect at the measure it falls in (files put them on barlines).
		for (const m of f.meters) if (m.tick <= start) time = { num: m.num, den: m.den };
		const len = Math.max(1, Math.round((time.num * 4 * f.ppq) / time.den));
		const tempos = f.tempos
			.filter((t) => t.tick > start && t.tick < start + len)
			.map((t) => ({ at: frac(t.tick - start, 4 * f.ppq) as Fraction, bpm: Math.round((60e6 / t.usq) * 100) / 100 }));
		out.push({ time, bpm: Math.round(midiBpmAt(f, start) * 100) / 100, tempos });
		start += len;
	}
	return out;
}

/** The file's notes as a take placed at song quarter `at`, timed the `song` or `exact` way (see above). */
export function takeFromMidi(f: MidiFile, o: { id: string; name: string; timing: 'song' | 'exact'; tl: Timeline; at: number }): Take {
	// By beats, the take's tempo is the file's own (what Native BPM starts from); by seconds, the song's there.
	const bpm = o.timing === 'song' ? Math.round(midiBpmAt(f, 0) * 100) / 100 : bpmAt(o.tl, o.at);
	const base = qToSec(o.tl, o.at);
	const place = (tick: number) => (o.timing === 'song' ? tick / f.ppq : secToQ(o.tl, base + midiSeconds(f, tick)) - o.at);
	const notes: TakeNote[] = f.notes.map((n, i) => {
		const beat = place(n.tick);
		const end = Math.max(beat + 0.01, place(n.tick + n.ticks));
		return { on: (beat * 60) / bpm, off: (end * 60) / bpm, beat, str: (i % 6) + 1, fret: n.pitch, vel: n.vel };
	});
	return {
		id: o.id,
		name: o.name,
		bpm,
		countIn: 0,
		tuning: 'drums',
		measure: 0,
		meters: f.meters.map((m) => ({ at: m.tick / f.ppq, time: { num: m.num, den: m.den }, group: [m.num] })),
		notes
	};
}
