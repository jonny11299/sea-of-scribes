<script lang="ts">
	/**
	 * The Drum Sampler (IDEAS 7): what plays a drum part, in place of the waveform synth and the sampler. Left to
	 * right: the four banks, the bank's 16 pads (as on an MPC: pad 1 bottom left), and the selected pad's settings,
	 * with each filter stacked over its envelope. Every pad plays from the score whichever bank is showing.
	 */
	import Knob from './Knob.svelte';
	import EnvelopeView from './EnvelopeView.svelte';
	import SampleBrowser from './SampleBrowser.svelte';
	import { SAMPLE_DRAG } from './drag';
	import { peaksPath } from './shapes';
	import { synth, changed, loadLibraryPad, loadPadFile, clearPad, envToAllPads, auditionPad } from './synth.svelte';
	import {
		knobToFreq,
		freqToKnob,
		formatFreq,
		formatPercent,
		noteName,
		PAD_GAIN_MAX,
		PAD_GAIN_MIN,
		type Env,
		type FilterType
	} from '../../audio/patch';
	import { DRUM_BANKS, DRUM_LOW, GM_DRUMS, PADS_PER_BANK } from '../../engine/drums';

	const drums = $derived(synth.patch.drums);
	let bank = $state(0);
	let selected = $state(0);
	const pad = $derived(drums.pads[selected]);
	const info = $derived(synth.pads[selected]);
	const BANKS = ['A', 'B', 'C', 'D'];
	const FILTERS: { id: FilterType; label: string; title: string }[] = [
		{ id: 'lowpass', label: 'LP', title: 'Low-pass' },
		{ id: 'highpass', label: 'HP', title: 'High-pass' },
		{ id: 'bandpass', label: 'BP', title: 'Band-pass' }
	];

	/** The bank's pads, top row first, so pad 1 lands bottom left. */
	const rows = $derived(
		[3, 2, 1, 0].map((r) => [0, 1, 2, 3].map((c) => bank * PADS_PER_BANK + r * 4 + c))
	);
	const label = (i: number) => `${noteName(DRUM_LOW + i)}`;

	function edit<T extends object>(part: T, change: Partial<T>) {
		Object.assign(part, change);
		changed();
	}

	let over = $state<number | null>(null);
	/** A sample from the browser goes on the pad; files dropped together fill pads from this one up. */
	async function drop(i: number, e: DragEvent) {
		e.preventDefault();
		over = null;
		selected = i;
		const id = e.dataTransfer?.getData(SAMPLE_DRAG);
		if (id) return void loadLibraryPad(i, id);
		const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.size);
		for (const [k, f] of files.entries()) if (i + k < drums.pads.length) await loadPadFile(i + k, f);
	}
	let input = $state<HTMLInputElement>();
	function pick(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (file) void loadPadFile(selected, file);
		(e.currentTarget as HTMLInputElement).value = '';
	}

	// ---- the selected pad's waveform, with Start and End dragged on it ----
	let wavW = $state(300);
	const WAV_H = 70;
	const xOf = (v: number) => 2 + v * (wavW - 4);
	let dragging: 'start' | 'end' | null = null;
	function at(e: PointerEvent) {
		const r = (e.currentTarget as SVGElement).getBoundingClientRect();
		return Math.max(0, Math.min(1, (e.clientX - r.left - 2) / Math.max(1, r.width - 4)));
	}
	function down(e: PointerEvent) {
		if (!pad.src) return;
		const v = at(e);
		dragging = Math.abs(v - pad.start) <= Math.abs(v - pad.end) ? 'start' : 'end';
		(e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
		move(e);
	}
	function move(e: PointerEvent) {
		if (!dragging) return;
		const v = Math.round(at(e) * 1000) / 1000;
		if (dragging === 'start') edit(pad, { start: Math.min(v, pad.end - 0.005) });
		else edit(pad, { end: Math.max(v, pad.start + 0.005) });
	}

	const db = (v: number) => `${v > 0 ? '+' : ''}${v} dB`;
	const setEnv = (kind: 'amp' | 'filter', c: Partial<Env>) => {
		if (kind === 'amp') edit(pad.amp, c);
		else edit(pad.filter.env, c);
	};
	const seconds = (v: number) => (info.seconds ? `${(v * info.seconds).toFixed(3)} s` : formatPercent(v));
</script>

<section class="panel drums" aria-label="Drum Sampler">
	<header class="panel-head">
		<h2>Drum Sampler</h2>
		<span class="mute">64 pads, {noteName(DRUM_LOW)} (MIDI {DRUM_LOW}) up, a half step each. Drop samples on the pads.</span>
		<Knob
			label="Level"
			value={drums.level}
			format={(v) => formatPercent(v)}
			reset={0.8}
			onchange={(level) => edit(drums, { level })}
		/>
	</header>
	<div class="body">
		<div class="banks" role="group" aria-label="Pad banks">
			{#each BANKS as b, i (b)}
				<button
					class="bank"
					aria-pressed={bank === i}
					title="Bank {b}: pads {i * 16 + 1}–{i * 16 + 16}, {noteName(DRUM_LOW + i * 16)} to {noteName(DRUM_LOW + i * 16 + 15)}"
					onclick={() => (bank = i)}>{b}</button
				>
			{/each}
		</div>
		<div class="pads" role="group" aria-label="Pads, bank {BANKS[bank]}">
			{#each rows as row, r (r)}
				{#each row as i (i)}
					{@const p = drums.pads[i]}
					<button
						class="pad"
						class:full={!!p.src}
						class:over={over === i}
						aria-pressed={selected === i}
						aria-label="Pad {i + 1}, {label(i)}{p.src ? `, ${p.name}` : ', empty'}"
						title="{label(i)} (MIDI {DRUM_LOW + i}){GM_DRUMS[DRUM_LOW + i] ? ` · General MIDI ${GM_DRUMS[DRUM_LOW + i]}` : ''}. Click to select and play; drop a sample here"
						onclick={() => {
							selected = i;
							auditionPad(i);
						}}
						ondragover={(e) => {
							e.preventDefault();
							over = i;
						}}
						ondragleave={() => (over = null)}
						ondrop={(e) => drop(i, e)}
					>
						<span class="num">{i + 1}</span>
						<span class="note">{label(i)}</span>
						<span class="name">{p.src ? p.name : (GM_DRUMS[DRUM_LOW + i] ?? '')}</span>
						{#if synth.pads[i].loading}<span class="mute small">Loading…</span>{/if}
					</button>
				{/each}
			{/each}
		</div>
		<div class="settings">
			<div class="pad-head">
				<h3>Pad {selected + 1} · {label(selected)}</h3>
				<span class="mute">{pad.src ? pad.name : 'Empty'}{GM_DRUMS[DRUM_LOW + selected] ? ` · GM ${GM_DRUMS[DRUM_LOW + selected]}` : ''}</span>
				<input bind:this={input} type="file" accept="audio/*,.aif,.aiff,.wav,.mp3,.flac,.ogg" hidden onchange={pick} />
				<button onclick={() => input?.click()} title="Load an audio file onto this pad (copied to your samples)">Load…</button>
				<button disabled={!pad.src} onclick={() => clearPad(selected)} title="Empty this pad">Clear</button>
			</div>
			{#if info.error}<p class="error">{info.error}</p>{/if}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="wave" bind:clientWidth={wavW}>
				<svg
					width={wavW}
					height={WAV_H}
					role="img"
					aria-label="Pad {selected + 1} waveform: drag the start and end lines"
					onpointerdown={down}
					onpointermove={move}
					onpointerup={() => (dragging = null)}
				>
					{#if pad.src && info.peaks.length}
						<rect class="outside" x="0" y="0" width={xOf(pad.start)} height={WAV_H} />
						<rect class="outside" x={xOf(pad.end)} y="0" width={wavW - xOf(pad.end)} height={WAV_H} />
						<path class="peaks" d={peaksPath(info.peaks, 2, 3, wavW - 4, WAV_H - 6)} />
						<line class="mark" x1={xOf(pad.start)} x2={xOf(pad.start)} y1="0" y2={WAV_H} />
						<line class="mark" x1={xOf(pad.end)} x2={xOf(pad.end)} y1="0" y2={WAV_H} />
					{:else}
						<text x={wavW / 2} y={WAV_H / 2} text-anchor="middle" dominant-baseline="middle"
							>{info.loading ? 'Loading…' : 'Drop a sample on a pad, or Load…'}</text
						>
					{/if}
				</svg>
			</div>
			<div class="knobrow">
				<Knob label="Gain" value={pad.gain} bipolar toPos={(v) => (v - PAD_GAIN_MIN) / (PAD_GAIN_MAX - PAD_GAIN_MIN)} fromPos={(q) => Math.round((PAD_GAIN_MIN + q * (PAD_GAIN_MAX - PAD_GAIN_MIN)) * 10) / 10} format={db} reset={0} onchange={(gain) => edit(pad, { gain })} />
				<Knob label="Tune" value={pad.tune} bipolar toPos={(v) => (v + 24) / 48} fromPos={(q) => Math.round(q * 48 - 24)} format={(v) => `${v > 0 ? '+' : ''}${v} st`} reset={0} onchange={(tune) => edit(pad, { tune })} />
				<Knob label="Start" title="Where the sample starts (drag the line too)" value={pad.start} fromPos={(q) => Math.min(Math.round(q * 1000) / 1000, pad.end - 0.005)} format={seconds} reset={0} onchange={(start) => edit(pad, { start })} />
				<Knob label="End" title="Where the sample stops (drag the line too)" value={pad.end} fromPos={(q) => Math.max(Math.round(q * 1000) / 1000, pad.start + 0.005)} format={seconds} reset={1} onchange={(end) => edit(pad, { end })} />
			</div>
			<div class="two">
				<div class="stack">
					<fieldset class="box">
						<legend>
							<label>
								<input type="checkbox" checked={pad.filter.on} onchange={(e) => edit(pad.filter, { on: e.currentTarget.checked })} />
								Filter
							</label>
						</legend>
						<div class="filter" class:inactive={!pad.filter.on}>
							<div class="seg" role="group" aria-label="Pad filter type">
								{#each FILTERS as t (t.id)}
									<button aria-pressed={pad.filter.type === t.id} title={t.title} onclick={() => edit(pad.filter, { type: t.id })}>{t.label}</button>
								{/each}
							</div>
							<div class="knobrow">
								<Knob label="Cutoff" value={pad.filter.cutoff} toPos={freqToKnob} fromPos={(q) => Math.round(knobToFreq(q))} format={formatFreq} reset={20000} onchange={(cutoff) => edit(pad.filter, { cutoff })} />
								<Knob label="Res" value={pad.filter.res} format={(v) => formatPercent(v)} fromPos={(q) => Math.round(q * 100) / 100} reset={0.1} onchange={(res) => edit(pad.filter, { res })} />
								<Knob label="Env amt" title="How far the filter envelope moves the cutoff (100% = 7 octaves up)" value={pad.filter.amount} bipolar toPos={(v) => (v + 1) / 2} fromPos={(q) => Math.round((q * 2 - 1) * 100) / 100} format={(v) => formatPercent(v, true)} reset={0} onchange={(amount) => edit(pad.filter, { amount })} />
							</div>
						</div>
					</fieldset>
					<EnvelopeView env={pad.filter.env} synth="sampler" kind="filter" dim={!pad.filter.on} onedit={(c) => setEnv('filter', c)} />
					<button class="all" onclick={() => envToAllPads(selected, 'filter')} title="Copy this filter envelope to all 64 pads">Assign this filter envelope to all pads</button>
				</div>
				<div class="stack">
					<EnvelopeView env={pad.amp} synth="sampler" kind="amp" onedit={(c) => setEnv('amp', c)} />
					<p class="mute small">A pad plays one-shot, Start to End, whatever the note's length; Release fades it out by End.</p>
					<button class="all" onclick={() => envToAllPads(selected, 'amp')} title="Copy this amp envelope to all 64 pads">Assign this amp envelope to all pads</button>
				</div>
			</div>
		</div>
	</div>
	<SampleBrowser pad={{ number: selected + 1, load: (id) => void loadLibraryPad(selected, id) }} />
</section>

<style>
	.panel {
		display: grid;
		gap: var(--space-2xs);
		padding: var(--space-xs);
		background: var(--surface);
		border: var(--hair) solid var(--border);
		border-radius: 0.4em;
	}
	.panel-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-s);
	}
	.panel-head .mute {
		flex: 1;
	}
	.body {
		display: grid;
		grid-template-columns: auto minmax(16em, 26em) minmax(0, 1fr);
		gap: var(--space-s);
		align-items: start;
	}
	.banks {
		display: grid;
		gap: var(--space-3xs);
	}
	.bank {
		width: 2.4em;
		height: 2.4em;
		padding: 0;
		font-weight: bold;
	}
	.bank[aria-pressed='true'] {
		background: var(--glow);
		border-color: var(--glow);
		color: var(--bg);
		box-shadow: 0 0 0.5em color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent);
	}
	.pads {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-3xs);
	}
	.pad {
		position: relative;
		aspect-ratio: 1;
		display: grid;
		grid-template-rows: auto 1fr auto;
		align-items: start;
		justify-items: start;
		padding: 0.35em 0.45em;
		background: var(--screen);
		border: var(--hair) solid var(--screen-edge);
		border-radius: var(--radius-card);
		white-space: normal;
		text-align: left;
		overflow: hidden;
	}
	.pad.full {
		background: color-mix(in srgb, var(--glow) 18%, var(--screen));
		border-color: color-mix(in srgb, var(--glow) 55%, var(--screen-edge));
	}
	.pad[aria-pressed='true'] {
		border-color: var(--glow);
		box-shadow: inset 0 0 0 2px var(--glow);
	}
	.pad.over {
		box-shadow: inset 0 0 0 2px var(--primary);
	}
	.num {
		font-size: 0.75em;
		color: var(--screen-text);
	}
	.note {
		align-self: center;
		font-weight: bold;
		color: var(--text);
	}
	.name {
		font-size: 0.75em;
		line-height: 1.15;
		color: var(--screen-text);
		overflow-wrap: anywhere;
	}
	.full .name {
		color: var(--text);
	}
	.settings {
		display: grid;
		gap: var(--space-2xs);
		min-width: 0;
	}
	.pad-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2xs);
	}
	.pad-head .mute {
		flex: 1;
	}
	.wave svg {
		display: block;
		width: 100%;
		background: var(--screen);
		border: var(--hair) solid var(--screen-edge);
		border-radius: 0.3em;
		box-shadow: inset 0 0 1.2em var(--screen-shadow);
		cursor: ew-resize;
		touch-action: none;
	}
	.peaks {
		fill: var(--glow);
		stroke: none;
		opacity: 0.85;
	}
	.outside {
		fill: var(--screen-shadow);
		opacity: 0.8;
	}
	.mark {
		stroke: var(--glow);
		stroke-width: 2;
	}
	text {
		fill: var(--screen-text);
		font-size: 0.85em;
	}
	.knobrow {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-around;
		gap: var(--space-3xs);
	}
	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(16em, 1fr));
		gap: var(--space-s);
	}
	.stack {
		display: grid;
		gap: var(--space-2xs);
		align-content: start;
	}
	.box {
		display: grid;
		gap: var(--space-3xs);
		margin: 0;
		padding: var(--space-3xs) var(--space-2xs) var(--space-2xs);
		border: var(--hair) solid var(--screen-grid);
		min-width: 0;
	}
	legend label {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	input[type='checkbox'] {
		--check: var(--glow);
	}
	.inactive {
		opacity: 0.55;
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: var(--space-3xs);
	}
	.seg button[aria-pressed='true'] {
		background: color-mix(in srgb, var(--glow) 22%, var(--bg));
		color: var(--text);
		border-color: var(--glow);
	}
	.all {
		justify-self: start;
	}
	.small {
		font-size: 0.85em;
		margin: 0;
	}
	.error {
		color: var(--bad);
		margin: 0;
	}
	@media (max-width: 70em) {
		.body {
			grid-template-columns: auto minmax(0, 1fr);
		}
		.settings {
			grid-column: 1 / -1;
		}
	}
</style>
