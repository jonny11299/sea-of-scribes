/**
 * Velocity mapping, after Ableton's Velocity MIDI effect: an input range, an output range and a curve
 * between them. One threshold on the output splits accented from normal notes.
 */
export interface VelocitySettings {
	inLow: number;
	inHigh: number;
	outLow: number;
	outHigh: number;
	/** −1 … 1. Positive lifts soft notes (concave), negative pushes them down (convex). */
	curve: number;
	/** Output velocity at or above which a note is accented. */
	threshold: number;
}

export const DEFAULT_VELOCITY: VelocitySettings = {
	inLow: 0,
	inHigh: 127,
	outLow: 0,
	outHigh: 127,
	curve: 0,
	threshold: 110
};

export function mapVelocity(v: number, s: VelocitySettings): number {
	const span = Math.max(1, s.inHigh - s.inLow);
	const x = Math.min(1, Math.max(0, (v - s.inLow) / span));
	const c = Math.max(-1, Math.min(1, s.curve));
	const y = c >= 0 ? 1 - Math.pow(1 - x, 1 + 3 * c) : Math.pow(x, 1 - 3 * c);
	return Math.round(s.outLow + y * (s.outHigh - s.outLow));
}

/** Accented: mapped velocity at or above the threshold. Legato notes (H/P) are never accented. */
export function isAccent(v: number, s: VelocitySettings, legato = false): boolean {
	return !legato && mapVelocity(v, s) >= s.threshold;
}
