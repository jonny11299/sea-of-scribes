/**
 * AIFF / AIFF-C reader. Chromium's decodeAudioData doesn't read AIFF, so the sampler parses it here.
 * Also reads the instrument chunk: the root note and the sustain loop, which samplers use.
 */

export interface DecodedSample {
	sampleRate: number;
	channels: Float32Array[];
	/** Root MIDI note from the file's instrument chunk. */
	root?: number;
	/** Sustain loop in frames. */
	loop?: { start: number; end: number };
}

export function isAiff(bytes: ArrayBuffer): boolean {
	if (bytes.byteLength < 12) return false;
	const v = new DataView(bytes);
	const form = fourcc(v, 0);
	const kind = fourcc(v, 8);
	return form === 'FORM' && (kind === 'AIFF' || kind === 'AIFC');
}

export function parseAiff(bytes: ArrayBuffer): DecodedSample {
	const v = new DataView(bytes);
	if (!isAiff(bytes)) throw new Error('Not an AIFF file');
	const aifc = fourcc(v, 8) === 'AIFC';
	let channels = 0;
	let frames = 0;
	let bits = 16;
	let rate = 44100;
	let codec = 'NONE';
	let ssnd: { offset: number; size: number } | null = null;
	let inst: { root: number; loopMode: number; begin: number; end: number } | null = null;
	const markers = new Map<number, number>();

	let pos = 12;
	while (pos + 8 <= v.byteLength) {
		const id = fourcc(v, pos);
		const size = v.getUint32(pos + 4);
		const body = pos + 8;
		if (id === 'COMM') {
			channels = v.getUint16(body);
			frames = v.getUint32(body + 2);
			bits = v.getUint16(body + 6);
			rate = extended80(v, body + 8);
			if (aifc && size >= 22) codec = fourcc(v, body + 18);
		} else if (id === 'SSND') {
			const dataOffset = v.getUint32(body);
			ssnd = { offset: body + 8 + dataOffset, size: size - 8 - dataOffset };
		} else if (id === 'INST' && size >= 20) {
			inst = {
				root: v.getUint8(body),
				loopMode: v.getUint16(body + 8),
				begin: v.getUint16(body + 10),
				end: v.getUint16(body + 12)
			};
		} else if (id === 'MARK') {
			const count = v.getUint16(body);
			let m = body + 2;
			for (let i = 0; i < count && m + 7 <= body + size; i++) {
				const mid = v.getUint16(m);
				const at = v.getUint32(m + 2);
				markers.set(mid, at);
				const nameLen = v.getUint8(m + 6);
				m += 6 + 1 + nameLen + ((nameLen + 1) % 2); // pstring padded to even length
			}
		}
		pos = body + size + (size % 2);
	}
	if (!channels || !ssnd) throw new Error('AIFF file has no audio');

	const little = codec === 'sowt';
	const float = codec === 'fl32' || codec === 'FL32';
	if (!['NONE', 'sowt', 'twos', 'fl32', 'FL32'].includes(codec))
		throw new Error(`Compressed AIFF (${codec}) isn't supported`);
	const bytesPer = float ? 4 : Math.ceil(bits / 8);
	frames = Math.min(frames, Math.floor(ssnd.size / (bytesPer * channels)));
	const out = Array.from({ length: channels }, () => new Float32Array(frames));
	const scale = 1 / Math.pow(2, bytesPer * 8 - 1);
	let p = ssnd.offset;
	for (let f = 0; f < frames; f++) {
		for (let c = 0; c < channels; c++) {
			let s: number;
			if (float) s = v.getFloat32(p, little);
			else if (bytesPer === 1) s = v.getInt8(p) * scale;
			else if (bytesPer === 2) s = v.getInt16(p, little) * scale;
			else if (bytesPer === 3) {
				const b0 = v.getUint8(p);
				const b1 = v.getUint8(p + 1);
				const b2 = v.getUint8(p + 2);
				let n = little ? (b2 << 16) | (b1 << 8) | b0 : (b0 << 16) | (b1 << 8) | b2;
				if (n & 0x800000) n -= 0x1000000;
				s = n * scale;
			} else s = v.getInt32(p, little) * scale;
			out[c][f] = s;
			p += bytesPer;
		}
	}

	const result: DecodedSample = { sampleRate: rate, channels: out };
	if (inst) {
		if (inst.root > 0 && inst.root < 128) result.root = inst.root;
		const start = markers.get(inst.begin);
		const end = markers.get(inst.end);
		if (inst.loopMode !== 0 && start !== undefined && end !== undefined && end > start + 1)
			result.loop = { start, end: Math.min(end, frames) };
	}
	return result;
}

function fourcc(v: DataView, at: number): string {
	return String.fromCharCode(
		v.getUint8(at),
		v.getUint8(at + 1),
		v.getUint8(at + 2),
		v.getUint8(at + 3)
	);
}

/** IEEE 754 80-bit extended float (the AIFF sample rate). */
function extended80(v: DataView, at: number): number {
	const expon = v.getUint16(at) & 0x7fff;
	const sign = v.getUint16(at) & 0x8000 ? -1 : 1;
	const hi = v.getUint32(at + 2);
	const lo = v.getUint32(at + 6);
	if (expon === 0 && hi === 0 && lo === 0) return 0;
	return sign * (hi * Math.pow(2, expon - 16383 - 31) + lo * Math.pow(2, expon - 16383 - 63));
}

/**
 * A root note from a file name like "GrandPiano C3 f", "Bass_F#1" or "Pad Bb2" (Ableton's naming:
 * C3 = MIDI 60). The note must stand apart from a word: "Bass3" or "Track01" name no note.
 */
export function rootFromName(name: string): number | undefined {
	const m = /(?:^|[^A-Za-z0-9#♯♭])([A-Ga-g])(#|♯|b|♭)?(-?\d)(?!\d)/.exec(name);
	if (!m) return undefined;
	const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase() as 'c'];
	const alter = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
	return (parseInt(m[3], 10) + 2) * 12 + base + alter;
}

/** Min/max pairs for drawing a waveform, `buckets` wide, channels mixed. */
export function peaks(channels: Float32Array[], buckets: number): { min: number; max: number }[] {
	const len = channels[0]?.length ?? 0;
	const out: { min: number; max: number }[] = [];
	if (!len) return out;
	const per = len / buckets;
	for (let b = 0; b < buckets; b++) {
		let min = 0;
		let max = 0;
		const from = Math.floor(b * per);
		const to = Math.min(len, Math.floor((b + 1) * per));
		const step = Math.max(1, Math.floor((to - from) / 256)); // sampled, plenty for a picture
		for (let i = from; i < to; i += step) {
			let s = 0;
			for (const ch of channels) s += ch[i];
			s /= channels.length;
			if (s < min) min = s;
			if (s > max) max = s;
		}
		out.push({ min, max });
	}
	return out;
}
