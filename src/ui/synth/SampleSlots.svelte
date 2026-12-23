<script lang="ts">
	/** The sampler's three slots, one compact row each, with lines showing them merge into one sound. */
	import Knob from './Knob.svelte';
	import { synth, changed, loadSlotFile, loadLibrarySample, clearSlot } from './synth.svelte';
	import { SAMPLE_DRAG } from './drag';
	import { peaksPath } from './shapes';
	import { formatPercent, formatTime, TUNE_RANGE } from '../../audio/patch';

	let over = $state<number | null>(null);
	const inputs: HTMLInputElement[] = $state([]);

	function pick(i: number, e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (file) void loadSlotFile(i, file);
		(e.currentTarget as HTMLInputElement).value = '';
	}
	function drop(i: number, e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		over = null;
		const id = e.dataTransfer?.getData(SAMPLE_DRAG);
		if (id) return void loadLibrarySample(i, id);
		const file = e.dataTransfer?.files?.[0];
		if (file) void loadSlotFile(i, file);
	}

	let wavW = $state(200);
	let wavH = $state(34);
	const startX = (start: number) => 2 + start * (wavW - 4);
</script>

<div class="slots">
	<div class="rows">
		{#each synth.patch.sampler.slots as slot, i (i)}
			{@const info = synth.slots[i]}
			<div class="row" class:empty={!slot.src}>
				<span class="num">{i + 1}</span>
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="wave"
					class:over={over === i}
					bind:clientWidth={wavW}
					bind:clientHeight={wavH}
					ondragover={(e) => {
						e.preventDefault();
						over = i;
					}}
					ondragleave={() => (over = null)}
					ondrop={(e) => drop(i, e)}
					title="Drop a sample or an audio file here (AIFF, WAV, MP3, FLAC, OGG). Files are copied to your samples"
				>
					{#if info.peaks.length}
						<svg width={wavW} height={wavH}>
							<line class="axis" x1="0" x2={wavW} y1={wavH / 2} y2={wavH / 2} />
							<path
								class="peaks"
								style:opacity={0.35 + slot.level * 0.65}
								d={peaksPath(info.peaks, 2, 2, wavW - 4, wavH - 4)}
							/>
							<!-- Sample start: what comes before the line isn't played. -->
							<rect class="skipped" x="0" y="0" width={startX(slot.start)} height={wavH} />
							<line
								class="start"
								x1={startX(slot.start)}
								x2={startX(slot.start)}
								y1="0"
								y2={wavH}
							/>
						</svg>
						<span class="name">
							{slot.name}<span class="mute"> · {info.seconds.toFixed(1)} s</span>
						</span>
					{:else}
						<span class="placeholder mute">
							{info.loading ? 'Loading…' : info.error || 'Empty — load or drop a sample'}
						</span>
					{/if}
					{#if info.error && info.peaks.length}<span class="error bad">{info.error}</span>{/if}
				</div>
				<div class="buttons">
					<button onclick={() => inputs[i].click()} title="Load a sample into slot {i + 1}">
						Load
					</button>
					<button
						onclick={() => clearSlot(i)}
						disabled={!slot.src}
						title="Empty slot {i + 1}"
						aria-label="Empty slot {i + 1}"
					>
						×
					</button>
					<input
						bind:this={inputs[i]}
						type="file"
						accept="audio/*,.aif,.aiff,.wav,.mp3,.flac,.ogg,.m4a"
						hidden
						onchange={(e) => pick(i, e)}
					/>
					<label
						class="loop"
						title={info.hasLoop
							? "Play the file's sustain loop while a note is held"
							: 'This file has no sustain loop'}
					>
						<input
							type="checkbox"
							checked={slot.loop && info.hasLoop}
							disabled={!info.hasLoop}
							onchange={(e) => {
								slot.loop = e.currentTarget.checked;
								changed();
							}}
						/>
						Loop
					</label>
				</div>
				<Knob
					size="s"
					label="Vol"
					value={slot.level}
					format={(v) => formatPercent(v)}
					reset={0.8}
					disabled={!slot.src}
					onchange={(v) => {
						slot.level = v;
						changed();
					}}
				/>
				<Knob
					size="s"
					label="Tune"
					title="Semitones from the sample's own pitch. Set from a note in the file name (e.g. A3, F#4, Bb2) so the sample plays in key; 0 plays it unshifted at C3"
					value={slot.tune}
					bipolar
					toPos={(v) => (v + TUNE_RANGE) / (2 * TUNE_RANGE)}
					fromPos={(p) => Math.round(p * 2 * TUNE_RANGE - TUNE_RANGE)}
					format={(v) => `${v > 0 ? '+' : ''}${v} st`}
					reset={0}
					disabled={!slot.src}
					onchange={(v) => {
						slot.tune = v;
						changed();
					}}
				/>
				<Knob
					size="s"
					label="Start"
					title="Where in the sample each note starts playing"
					value={slot.start}
					fromPos={(p) => Math.round(p * 1000) / 1000}
					format={(v) => (v === 0 ? '0 ms' : formatTime(v * info.seconds * 1000))}
					reset={0}
					disabled={!slot.src}
					onchange={(v) => {
						slot.start = v;
						changed();
					}}
				/>
			</div>
		{/each}
	</div>
	<svg class="merge" viewBox="0 0 60 100" preserveAspectRatio="none" aria-hidden="true">
		{#each synth.patch.sampler.slots as slot, i (i)}
			<path
				class:dim={!slot.src}
				style:stroke-width={slot.src ? 1 + slot.level * 2 : 1}
				d="M 0 {16.7 + i * 33.3} C 30 {16.7 + i * 33.3} 30 50 56 50"
				vector-effect="non-scaling-stroke"
			/>
		{/each}
		<circle cx="56" cy="50" r="3" />
	</svg>
</div>

<style>
	.slots {
		display: grid;
		grid-template-columns: 1fr 2.5em;
		align-items: stretch;
	}
	.rows {
		display: grid;
		gap: var(--space-3xs);
		min-width: 0;
	}
	.row {
		display: grid;
		grid-template-columns: 1.2em minmax(6em, 1fr) auto auto auto auto;
		align-items: center;
		gap: var(--space-2xs);
		padding: var(--space-3xs);
		border: var(--hair) solid var(--screen-grid);
		border-radius: 0.3em;
	}
	.num {
		color: var(--glow);
		text-align: center;
	}
	.wave {
		position: relative;
		height: 2.9em;
		background: var(--screen);
		border: var(--hair) solid var(--screen-edge);
		border-radius: 0.25em;
		overflow: hidden;
		min-width: 0;
	}
	.wave.over {
		border-color: var(--glow);
		box-shadow: 0 0 0.5em var(--glow);
	}
	.wave svg {
		position: absolute;
		inset: 0;
	}
	.axis {
		stroke: var(--screen-grid);
	}
	.peaks {
		fill: var(--glow);
	}
	.skipped {
		fill: var(--screen);
		opacity: 0.65;
	}
	.start {
		stroke: var(--dot);
		stroke-width: 1.5;
	}
	.name,
	.placeholder,
	.error {
		position: absolute;
		left: var(--space-3xs);
		top: 0;
		font-size: 0.85em;
		color: var(--screen-text);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: calc(100% - var(--space-2xs));
		text-shadow: 0 0 3px var(--screen);
	}
	/* Readable over a loud waveform. */
	.name {
		padding: 0 var(--space-3xs);
		left: 0;
		border-radius: 0 0 0.25em 0;
		background: color-mix(in srgb, var(--screen) 70%, transparent);
	}
	.placeholder {
		top: 50%;
		transform: translateY(-50%);
	}
	.error {
		top: auto;
		bottom: 0;
	}
	.buttons {
		display: grid;
		grid-template-columns: auto auto;
		justify-content: start;
		gap: var(--space-3xs);
	}
	.buttons button {
		padding: 0 var(--space-3xs);
		border-width: var(--hair);
	}
	.loop {
		grid-column: 1 / -1;
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		font-size: 0.9em;
	}
	.merge {
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.merge path {
		fill: none;
		stroke: var(--glow);
		opacity: 0.8;
	}
	.merge path.dim {
		opacity: 0.2;
		stroke-dasharray: 3 3;
	}
	.merge circle {
		fill: var(--glow);
	}
	@media (max-width: 60em) {
		.row {
			grid-template-columns: 1.2em minmax(6em, 1fr) auto;
		}
	}
</style>
