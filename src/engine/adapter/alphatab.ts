/**
 * Our score → alphaTab's score model. alphaTab draws notation and tab, plays audio, and writes .gp files.
 * Rebuilt from the XML model on every change.
 *
 * Where alphaTab's model can't follow ours:
 * - Nested tuplets are flattened to one ratio per beat (5:4 inside 3:2 → 15:8). Timing stays exact; the bracket
 *   shows the combined ratio. Reported in `warnings`.
 */
import * as alphaTab from '@coderline/alphatab';
import { outOfRange } from '../fingering';
import { toNumber, frac, div, type Fraction } from '../fraction';
import { baseValue, isDotted } from '../durations';
import type { Score as OurScore, NoteEvent, Pitch } from '../model';
import { trackTuning, measure, chord } from '../model';
import { layoutTrack, type LayoutBeat, type TrackLayout } from '../layout';
import { openStrings } from '../tunings';
import { clickPattern } from '../click';
import { parseSpell } from '../pitch';
import { drumName, drumPlace, isDrumTuning, type DrumHead } from '../drums';

const m = alphaTab.model;

/** A `spell` override's accidental → alphaTab's spelling hint. */
const ACCIDENTAL_MODE: Record<number, alphaTab.model.NoteAccidentalMode> = {
	[-2]: m.NoteAccidentalMode.ForceDoubleFlat,
	[-1]: m.NoteAccidentalMode.ForceFlat,
	0: m.NoteAccidentalMode.ForceNatural,
	1: m.NoteAccidentalMode.ForceSharp,
	2: m.NoteAccidentalMode.ForceDoubleSharp
};

export type StaffView = 'notate' | 'tab' | 'both';

export interface AdapterOptions {
	view: StaffView;
	/** Adds a second track with the click, for playback. */
	clickTrack?: boolean;
	accentGroups?: boolean;
	groupSize?: number;
	title?: string;
	/** MIDI program for the guitar track (0-based GM). */
	program?: number;
	/** The part drawn on screen; its layout and beats are what clicks and the cursor use. All parts play. */
	part?: number;
	/** Frets outside 0 … maxFret (notes the tuning can't reach) are drawn in this colour on the tab. */
	outOfRange?: { maxFret: number; color: alphaTab.model.Color };
}

export interface BeatRef {
	eventId: string;
	measureIndex: number;
	part: number;
}

export interface AdapterResult {
	score: alphaTab.model.Score;
	/** Layout of the part being edited (`opts.part`). */
	layout: TrackLayout;
	/** Every part's layout, by track index. */
	layouts: TrackLayout[];
	/** Which tracks are drawn, in staff order (set by whoever renders: the part being edited, or all of them). */
	rendered: number[];
	/** alphaTab beat id → our event. */
	beatToEvent: Map<number, BeatRef>;
	/** our event id → alphaTab beats drawing it (several when split by ties). */
	eventToBeats: Map<string, alphaTab.model.Beat[]>;
	warnings: string[];
}

const DURATION: Record<number, alphaTab.model.Duration> = {
	1: m.Duration.Whole,
	2: m.Duration.Half,
	4: m.Duration.Quarter,
	8: m.Duration.Eighth,
	16: m.Duration.Sixteenth,
	32: m.Duration.ThirtySecond,
	64: m.Duration.SixtyFourth,
	128: m.Duration.OneHundredTwentyEighth
};

function settingsFor(): alphaTab.Settings {
	return new alphaTab.Settings();
}

const S = m.MusicFontSymbol;
/** Note heads per drum head kind: [quarter and shorter, half, whole]. */
const HEADS: Record<DrumHead, [number, number, number]> = {
	normal: [S.NoteheadBlack, S.NoteheadHalf, S.NoteheadWhole],
	x: [S.NoteheadXBlack, S.NoteheadXHalf, S.NoteheadXWhole],
	'circle-x': [S.NoteheadCircleX, S.NoteheadCircleXHalf, S.NoteheadCircleXWhole],
	crash: [S.NoteheadXOrnate, S.NoteheadXOrnate, S.NoteheadXOrnate],
	diamond: [S.NoteheadDiamondBlack, S.NoteheadDiamondWhite, S.NoteheadDiamondWhite],
	triangle: [S.NoteheadTriangleUpBlack, S.NoteheadTriangleUpBlack, S.NoteheadTriangleUpBlack]
};

/** How alphaTab writes and plays a drum note (MIDI number): its staff place, note head and sound. */
function drumArticulation(midi: number): alphaTab.model.InstrumentArticulation {
	const place = drumPlace(midi);
	const [black, half, whole] = HEADS[place.head];
	return new m.InstrumentArticulation(drumName(midi), place.line, midi, black, half, whole, -1, 1, midi);
}

/** MIDI channels in pairs (primary, secondary) per track, skipping channel 10 (index 9), which GM keeps for drums. */
function channelPair(i: number): [number, number] {
	const free = Array.from({ length: 16 }, (_, c) => c).filter((c) => c !== 9);
	return [free[(2 * i) % free.length], free[(2 * i + 1) % free.length]];
}

export function toAlphaTab(score: OurScore, opts: AdapterOptions): AdapterResult {
	const part = Math.min(opts.part ?? 0, score.tracks.length - 1);
	// Every track needs a bar per master bar. The editor keeps parts the same length; a preview (a take merged
	// into one part) may not, so the others are evened out here, without changing the score.
	const n = score.tracks[part].measures.length;
	const tracks = score.tracks.map((t) =>
		t.measures.length === n ? t : { ...t, measures: Array.from({ length: n }, (_, i) => t.measures[i] ?? measure()) }
	);
	const layouts = tracks.map((tr) => layoutTrack(tr, opts.groupSize ?? 8));
	const layout = layouts[part];
	const warnings: string[] = [];
	const beatToEvent = new Map<number, BeatRef>();
	const eventToBeats = new Map<string, alphaTab.model.Beat[]>();

	const s = new m.Score();
	s.title = opts.title ?? '';

	// Master bars: meter, key, tempo, beaming from grouping (the same in every part).
	layout.measures.forEach((ml) => {
		const r = ml.resolved;
		const mb = new m.MasterBar();
		mb.timeSignatureNumerator = r.time.num;
		mb.timeSignatureDenominator = r.time.den;
		const rules = new m.BeamingRules();
		const unit = DURATION[r.time.den];
		if (unit !== undefined) {
			rules.groups.set(unit, r.group.slice());
			mb.beamingRules = rules;
		}
		if (r.changes.bpm) mb.tempoAutomations.push(m.Automation.buildTempoAutomation(false, 0, r.bpm, 2));
		for (const t of r.tempos) {
			const ratio = toNumber(t.at) / toNumber(r.capacity);
			mb.tempoAutomations.push(m.Automation.buildTempoAutomation(false, Math.min(1, Math.max(0, ratio)), t.bpm, 2));
		}
		s.addMasterBar(mb);
	});

	const state = { warnedNested: false };
	tracks.forEach((track, i) => addPart(s, score, track, i, layouts[i], opts, beatToEvent, eventToBeats, warnings, state));

	if (opts.clickTrack) addClickTrack(s, layout, opts.accentGroups ?? true, score.tracks.length);

	s.finish(settingsFor());
	return { score: s, layout, layouts, rendered: [part], beatToEvent, eventToBeats, warnings };
}

/** One part as an alphaTab track. */
function addPart(
	s: alphaTab.model.Score,
	score: OurScore,
	track: OurScore['tracks'][number],
	index: number,
	layout: TrackLayout,
	opts: AdapterOptions,
	beatToEvent: Map<number, BeatRef>,
	eventToBeats: Map<string, alphaTab.model.Beat[]>,
	warnings: string[],
	state: { warnedNested: boolean }
) {
	const tuning = trackTuning(score, track);
	const open = openStrings(tuning);
	const strings = open.length - 1;
	// A drum part is a percussion staff: notes by MIDI number, General MIDI channel 10, no tab.
	const drums = isDrumTuning(tuning);
	const t = new m.Track();
	t.name = track.name;
	t.shortName = track.name.slice(0, 3);
	t.playbackInfo.program = opts.program ?? (tuning.kind === 'bass' ? 33 : 29);
	[t.playbackInfo.primaryChannel, t.playbackInfo.secondaryChannel] = drums ? [9, 9] : channelPair(index);
	// Pan for General MIDI playback (0–16, 8 = centre); the level is set live by the player.
	t.playbackInfo.balance = Math.round(8 + (track.pan ?? 0) * 8);
	const staff = new m.Staff();
	staff.showStandardNotation = drums || opts.view !== 'tab';
	staff.showTablature = !drums && opts.view !== 'notate';
	staff.isPercussion = drums;
	const tunings: number[] = [];
	for (let str = 1; str <= strings; str++) tunings.push(open[str]); // alphaTab: highest string first
	staff.stringTuning = new m.Tuning(tuning.name, tunings, false);
	t.addStaff(staff);
	s.addTrack(t);

	const isBass = tuning.kind === 'bass';
	let prevBeat: alphaTab.model.Beat | null = null;
	let prevEvent: NoteEvent | null = null;
	layout.measures.forEach((ml) => {
		const bar = new m.Bar();
		bar.clef = drums ? m.Clef.Neutral : isBass ? m.Clef.F4 : m.Clef.G2;
		bar.clefOttava = drums ? m.Ottavia.Regular : m.Ottavia._8vb;
		bar.keySignature = (drums ? 0 : ml.resolved.key) as alphaTab.model.KeySignature;
		bar.keySignatureType = m.KeySignatureType.Major;
		staff.addBar(bar);
		const voice = new m.Voice();
		bar.addVoice(voice);
		if (!ml.beats.length) {
			// An empty measure: alphaTab draws a whole-bar rest.
			const b = new m.Beat();
			b.isEmpty = true;
			b.duration = m.Duration.Whole;
			voice.addBeat(b);
			return;
		}
		for (const lb of ml.beats) {
			const b = new m.Beat();
			b.duration = DURATION[baseValue(lb.written).d] ?? m.Duration.Sixteenth;
			b.dots = isDotted(lb.written) ? 1 : 0;
			if (lb.tuplets.length) {
				let n = 1;
				let mm = 1;
				for (const tp of lb.tuplets) {
					n *= tp.n;
					mm *= tp.m;
				}
				if (lb.tuplets.length > 1 && !state.warnedNested) {
					warnings.push(
						`Nested tuplets are drawn and exported as one combined ratio (e.g. ${n}:${mm}); timing is kept.`
					);
					state.warnedNested = true;
				}
				b.tupletNumerator = n;
				b.tupletDenominator = mm;
			}
			// Beam overrides apply between this beat and the one before it.
			if (lb.part === 0 && !lb.carried && lb.event.beam && prevBeat && prevBeat.voice === voice) {
				prevBeat.beamingMode = lb.event.beam === 'break' ? m.BeatBeamingMode.ForceSplitToNext : m.BeatBeamingMode.ForceMergeWithNext;
			}
			if (lb.event.kind === 'note') {
				const ev = lb.event;
				const startsEvent = lb.part === 0;
				// Accents are heard: every beat plays at forte (velocity 95) and an accented one at fortissimo plus
				// alphaTab's accent step (127), so unaccented notes are 0.65 of an accent's level through the Synth
				// Engine's velocity curve ((95/127)^1.5). Dynamics aren't drawn (ScoreView hides them).
				if (startsEvent && ev.accent) b.dynamics = m.DynamicValue.FF;
				for (const p of ev.pitches) {
					const n = new m.Note();
					if (drums) {
						n.percussionArticulation = t.getOrRegisterPercussionArticulation(drumArticulation(open[p.str] + p.fret));
						if (startsEvent && ev.accent) n.accentuated = m.AccentuationType.Normal;
						if (lb.tieFromPrev) n.isTieDestination = true;
						b.addNote(n);
						continue;
					}
					n.string = strings + 1 - p.str;
					n.fret = p.fret;
					if (opts.outOfRange && outOfRange(p.fret, opts.outOfRange.maxFret)) {
						n.style = new m.NoteStyle();
						n.style.colors.set(m.NoteSubElement.GuitarTabFretNumber, opts.outOfRange.color);
					}
					if (p.spell) n.accidentalMode = ACCIDENTAL_MODE[parseSpell(p.spell).alter] ?? m.NoteAccidentalMode.Default;
					if (lb.tieFromPrev) n.isTieDestination = true;
					else if (startsEvent && prevEvent?.tie && samePitch(prevEvent.pitches, p, open))
						n.isTieDestination = true;
					if (startsEvent && ev.accent) n.accentuated = m.AccentuationType.Normal;
					if (startsEvent && p.tech && prevBeat && prevEvent) {
						// tech marks the destination note; the note before it on the same string starts the H/P or slide.
						const origin = prevBeat.notes.find((x) => x.string === n.string);
						if (origin) {
							if (p.tech === 'h' || p.tech === 'p') origin.isHammerPullOrigin = true;
							else if (p.tech === 'sl') origin.slideOutType = m.SlideOutType.Legato;
						}
					}
					b.addNote(n);
				}
			}
			voice.addBeat(b);
			beatToEvent.set(b.id, { eventId: lb.event.id, measureIndex: ml.index, part: lb.part });
			const list = eventToBeats.get(lb.event.id) ?? [];
			list.push(b);
			eventToBeats.set(lb.event.id, list);
			prevBeat = b;
			if (lb.event.kind === 'note') prevEvent = lb.event;
			else if (lb.part === lb.parts - 1 || lb.parts <= 1) prevEvent = null;
		}
	});
}

/** A one-beat score holding just these pitches, for sounding a note as it is placed or moved. */
export function soundBeat(score: OurScore, pitches: Pitch[], part = 0): alphaTab.model.Beat {
	const track = score.tracks[part] ?? score.tracks[0];
	const one = measure([chord(frac(1, 4), pitches)], { time: { num: 4, den: 4 }, group: [1, 1, 1, 1], bpm: 120, key: 0 });
	const r = toAlphaTab({ ...score, tracks: [{ ...track, measures: [one] }] }, { view: 'notate' });
	return r.score.tracks[0].staves[0].bars[0].voices[0].beats[0];
}

function samePitch(prev: Pitch[], p: Pitch, open: number[]): boolean {
	const target = open[p.str] + p.fret;
	return prev.some((q) => open[q.str] + q.fret === target);
}

/** A woodblock track with the click: high on the bar, mid on group starts, low on pulses. */
function addClickTrack(s: alphaTab.model.Score, layout: TrackLayout, accentGroups: boolean, index: number) {
	const t = new m.Track();
	t.name = 'Click';
	t.shortName = 'Clk';
	t.playbackInfo.program = 115; // Woodblock
	[t.playbackInfo.primaryChannel, t.playbackInfo.secondaryChannel] = channelPair(index);
	const staff = new m.Staff();
	staff.showTablature = false;
	staff.showStandardNotation = true;
	t.addStaff(staff);
	s.addTrack(t);
	const PITCH = { bar: 84, group: 79, pulse: 72 };
	for (const ml of layout.measures) {
		const bar = new m.Bar();
		bar.keySignature = ml.resolved.key as alphaTab.model.KeySignature;
		staff.addBar(bar);
		const voice = new m.Voice();
		bar.addVoice(voice);
		const clicks = clickPattern(ml.resolved, accentGroups);
		clicks.forEach((c, i) => {
			const next = clicks[i + 1]?.at ?? ml.resolved.capacity;
			const len = toNumber(next) - toNumber(c.at);
			const pieces = splitLength(len);
			pieces.forEach((piece, j) => {
				const b = new m.Beat();
				b.duration = DURATION[baseValue(piece).d];
				b.dots = isDotted(piece) ? 1 : 0;
				if (j === 0) {
					const n = new m.Note();
					n.octave = Math.floor(PITCH[c.level] / 12) - 1;
					n.tone = PITCH[c.level] % 12;
					b.addNote(n);
				}
				voice.addBeat(b);
			});
		});
	}
}

/** A click's length as note values (the first sounds, the rest are rests). */
function splitLength(len: number): Fraction[] {
	const out: Fraction[] = [];
	let left = frac(Math.round(len * 128), 128);
	for (const d of [1, 2, 4, 8, 16, 32, 64, 128]) {
		const v = frac(1, d);
		while (toNumber(left) >= toNumber(v) - 1e-9) {
			out.push(v);
			left = frac(left.n * v.d - v.n * left.d, left.d * v.d);
		}
	}
	return out;
}

/** Writes a Guitar Pro 7 file (.gp). */
export function exportGp(score: OurScore, title = ''): { bytes: Uint8Array; warnings: string[] } {
	const r = toAlphaTab(score, { view: 'both', title });
	const exporter = new alphaTab.exporter.Gp7Exporter();
	const bytes = exporter.export(r.score, settingsFor());
	return { bytes, warnings: r.warnings };
}

/** A standard MIDI file (type 1, a track per instrument) of the score: notes, tempo, each instrument's sound. */
export function exportMidi(score: OurScore, title = ''): { bytes: Uint8Array; warnings: string[] } {
	const r = toAlphaTab(score, { view: 'both', title });
	const file = new alphaTab.midi.MidiFile();
	file.format = alphaTab.midi.MidiFileFormat.MultiTrack;
	new alphaTab.midi.MidiFileGenerator(r.score, settingsFor(), new alphaTab.midi.AlphaSynthMidiFileHandler(file, true)).generate();
	return { bytes: file.toBinary(), warnings: r.warnings };
}

/** Reads a Guitar Pro (3–7) file into alphaTab's model, e.g. to check what survived an export. */
export function readGp(bytes: Uint8Array): alphaTab.model.Score {
	return alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settingsFor());
}

export type { LayoutBeat };
