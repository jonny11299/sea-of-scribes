/** A mono 16-bit WAV of a fading tone. `step` sets its pitch, so different steps make different files. */
export function wav(step = 20, seconds = 1) {
	const n = Math.round(44100 * seconds);
	const b = Buffer.alloc(44 + n * 2);
	b.write('RIFF', 0);
	b.writeUInt32LE(36 + n * 2, 4);
	b.write('WAVEfmt ', 8);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(44100, 24);
	b.writeUInt32LE(88200, 28);
	b.writeUInt16LE(2, 32);
	b.writeUInt16LE(16, 34);
	b.write('data', 36);
	b.writeUInt32LE(n * 2, 40);
	for (let i = 0; i < n; i++)
		b.writeInt16LE(Math.round(20000 * (1 - i / n) * Math.sin(i / step)), 44 + i * 2);
	return b;
}
