<script lang="ts">
	/**
	 * The effects, stacked in the order the sound goes through them: pedal → saturator → EQ. They act on the
	 * waveform synth and the sampler together. Each has its own colour (global.css), grey while off.
	 */
	import Knob from './Knob.svelte';
	import FxModule from './FxModule.svelte';
	import CurveView from './CurveView.svelte';
	import EqView from './EqView.svelte';
	import { synth, changed } from './synth.svelte';
	import { knobToFreq, freqToKnob, formatFreq, formatPercent } from '../../audio/patch';
	import {
		COLOR_RANGE,
		DRIVE_MAX,
		EQ_RANGE,
		MID_FREQS,
		OUTPUT_RANGE,
		Q_MAX,
		Q_MIN,
		RES_FLAT,
		RES_MAX,
		RES_MIN,
		TONE_RANGE,
		isCut,
		VOLUME_RANGE,
		dbToGain,
		defaultFx,
		pedalDrive,
		pedalShape,
		satShape,
		type FxId,
		type PedalType,
		type SatCurve,
		type SatFilterPlace,
		type SatFilterType
	} from '../../audio/fx';

	const fx = $derived(synth.patch.fx);
	const start = defaultFx();

	const PEDALS: { id: PedalType; label: string; title: string }[] = [
		{
			id: 'overdrive',
			label: 'Overdrive',
			title: 'Warm and soft, still follows how hard you play'
		},
		{ id: 'distortion', label: 'Distortion', title: 'Tight and hard' },
		{ id: 'fuzz', label: 'Fuzz', title: 'Close to a square wave; notes sputter as they die away' }
	];
	const CURVES: { id: SatCurve; label: string; title: string }[] = [
		{ id: 'tube', label: 'Tube', title: 'One side rounds off sooner: warm' },
		{ id: 'soft', label: 'Soft clip', title: 'Smooth and even' },
		{ id: 'hard', label: 'Hard clip', title: 'Cut off flat' },
		{ id: 'diode', label: 'Diode', title: 'Soft above, hard below' },
		{ id: 'linfold', label: 'Lin fold', title: 'Peaks fold back in straight lines' },
		{ id: 'sinefold', label: 'Sine fold', title: 'Peaks fold back smoothly, FM-like' },
		{ id: 'rectify', label: 'Rectify', title: 'Flips the lower half up: an octave higher' },
		{ id: 'crush', label: 'Crush', title: 'Rounds to a few steps: lo-fi' }
	];
	const PLACES: { id: SatFilterPlace; label: string; title: string }[] = [
		{ id: 'off', label: 'Off', title: 'No filter' },
		{ id: 'pre', label: 'Pre', title: 'Filter before the curve' },
		{ id: 'post', label: 'Post', title: 'Filter after the curve' }
	];
	const TYPES: { id: SatFilterType; label: string; title: string }[] = [
		{ id: 'lowpass', label: 'LP', title: 'Low-pass' },
		{ id: 'bandpass', label: 'BP', title: 'Band-pass' },
		{ id: 'highpass', label: 'HP', title: 'High-pass' }
	];
	const BANDS = ['High-pass', 'Low shelf', 'Mid 1', 'Mid 2', 'Mid 3', 'High shelf', 'Low-pass'];

	/** Sets values on one part of the effects and applies them. */
	function edit<T extends object>(part: T, change: Partial<T>) {
		Object.assign(part, change);
		changed();
	}
	const toggle = (id: FxId) => edit(fx[id], { on: !fx[id].on });

	/** Knob settings for a dB value either way of 0. */
	const db = (range: number) => ({
		bipolar: true,
		toPos: (v: number) => (v + range) / (2 * range),
		fromPos: (q: number) => Math.round((q * 2 - 1) * range * 10) / 10,
		format: (v: number) => `${v > 0 ? '+' : ''}${v} dB`,
		reset: 0
	});
	const percent = {
		format: (v: number) => formatPercent(v),
		fromPos: (q: number) => Math.round(q * 100) / 100
	};
	const hz = {
		toPos: freqToKnob,
		fromPos: (q: number) => Math.round(knobToFreq(q)),
		format: formatFreq
	};
	const resKnob = {
		toPos: (v: number) => Math.log(v / RES_MIN) / Math.log(RES_MAX / RES_MIN),
		fromPos: (p: number) => Math.round(RES_MIN * Math.pow(RES_MAX / RES_MIN, p) * 100) / 100,
		format: (v: number) => v.toFixed(2)
	};
	const qKnob = {
		toPos: (v: number) => Math.log(v / Q_MIN) / Math.log(Q_MAX / Q_MIN),
		fromPos: (p: number) => Math.round(Q_MIN * Math.pow(Q_MAX / Q_MIN, p) * 100) / 100,
		format: (v: number) => v.toFixed(2)
	};
</script>

{#snippet choices(
	label: string,
	list: { id: string; label: string; title: string }[],
	value: string,
	pick: (id: string) => void
)}
	<div class="seg" role="group" aria-label={label}>
		{#each list as c (c.id)}
			<button aria-pressed={value === c.id} title={c.title} onclick={() => pick(c.id)}>
				{c.label}
			</button>
		{/each}
	</div>
{/snippet}

<section class="effects" aria-label="Effects">
	<h2>Effects</h2>

	<FxModule title="Pedal" color="--fx-pedal" on={fx.pedal.on} ontoggle={() => toggle('pedal')}>
		{@const d = fx.pedal}
		<div class="split">
			<div class="stack">
				{@render choices('Pedal type', PEDALS, d.type, (id) => edit(d, { type: id as PedalType }))}
				<CurveView
					shape={(v) => pedalShape(d.type, v)}
					drive={pedalDrive(d.type, d.gain)}
					label="{d.type} curve"
				/>
			</div>
			<div class="stack">
				<div class="knobrow">
					<Knob
						label="Gain"
						value={d.gain}
						{...percent}
						reset={start.pedal.gain}
						onchange={(gain) => edit(d, { gain })}
					/>
					<Knob
						label="Bass"
						value={d.bass}
						{...db(TONE_RANGE)}
						onchange={(bass) => edit(d, { bass })}
					/>
					<Knob
						label="Mid"
						value={d.mid}
						{...db(TONE_RANGE)}
						onchange={(mid) => edit(d, { mid })}
					/>
					<Knob
						label="Treble"
						value={d.treble}
						{...db(TONE_RANGE)}
						onchange={(treble) => edit(d, { treble })}
					/>
					<Knob
						label="Output"
						value={d.output}
						{...db(OUTPUT_RANGE)}
						onchange={(output) => edit(d, { output })}
					/>
					<Knob
						label="Mix"
						title="Dry to fully distorted"
						value={d.mix}
						{...percent}
						reset={1}
						onchange={(mix) => edit(d, { mix })}
					/>
					<Knob
						label="Volume"
						title="Level of the whole effect, after Mix"
						value={d.volume}
						{...db(VOLUME_RANGE)}
						onchange={(volume) => edit(d, { volume })}
					/>
				</div>
				<div class="row">
					<span class="mute">Mid at</span>
					{@render choices(
						'Mid frequency',
						MID_FREQS.map((f) => ({
							id: String(f),
							label: formatFreq(f),
							title: `The Mid knob works around ${formatFreq(f)}`
						})),
						String(d.midFreq),
						(id) => edit(d, { midFreq: Number(id) })
					)}
					<label title="Lifts everything below 250 Hz">
						<input
							type="checkbox"
							checked={d.sub}
							onchange={(e) => edit(d, { sub: e.currentTarget.checked })}
						/>
						Sub
					</label>
				</div>
			</div>
		</div>
	</FxModule>

	<FxModule
		title="Saturator"
		color="--fx-saturator"
		on={fx.saturator.on}
		ontoggle={() => toggle('saturator')}
	>
		{@const s = fx.saturator}
		<div class="split">
			<div class="stack">
				<div class="curves" role="group" aria-label="Saturator curve">
					{#each CURVES as c (c.id)}
						<button
							aria-pressed={s.curve === c.id}
							title={c.title}
							onclick={() => edit(s, { curve: c.id })}
						>
							{c.label}
						</button>
					{/each}
				</div>
				<CurveView
					shape={(v) => satShape(s.curve, v)}
					drive={dbToGain(s.drive)}
					label="{s.curve} curve"
				/>
			</div>
			<div class="stack">
				<div class="knobrow">
					<Knob
						label="Drive"
						value={s.drive}
						toPos={(v) => v / DRIVE_MAX}
						fromPos={(q) => Math.round(q * DRIVE_MAX * 10) / 10}
						format={(v) => `${v} dB`}
						reset={start.saturator.drive}
						onchange={(drive) => edit(s, { drive })}
					/>
					<Knob
						label="Output"
						value={s.output}
						{...db(OUTPUT_RANGE)}
						onchange={(output) => edit(s, { output })}
					/>
					<Knob
						label="Mix"
						title="Dry to fully saturated"
						value={s.mix}
						{...percent}
						reset={1}
						onchange={(mix) => edit(s, { mix })}
					/>
					<label class="check" title="Rounds off any peaks left at the end">
						<input
							type="checkbox"
							checked={s.softClip}
							onchange={(e) => edit(s, { softClip: e.currentTarget.checked })}
						/>
						Soft clip out
					</label>
					<Knob
						label="Volume"
						title="Level of the whole effect, after Mix"
						value={s.volume}
						{...db(VOLUME_RANGE)}
						onchange={(volume) => edit(s, { volume })}
					/>
				</div>
				<div class="pair">
					<fieldset class="box">
						<legend>Filter</legend>
						<div class="row">
							{@render choices('Filter position', PLACES, s.filter.place, (id) =>
								edit(s.filter, { place: id as SatFilterPlace })
							)}
							{@render choices('Saturator filter type', TYPES, s.filter.type, (id) =>
								edit(s.filter, { type: id as SatFilterType })
							)}
						</div>
						<div class="knobrow" class:idle={s.filter.place === 'off'}>
							<Knob
								size="s"
								label="Freq"
								value={s.filter.freq}
								{...hz}
								reset={start.saturator.filter.freq}
								onchange={(freq) => edit(s.filter, { freq })}
							/>
							<Knob
								size="s"
								label="Res"
								value={s.filter.res}
								{...percent}
								reset={start.saturator.filter.res}
								onchange={(res) => edit(s.filter, { res })}
							/>
						</div>
					</fieldset>
					<fieldset class="box">
						<legend>
							<label title="Pushes one band harder into the curve, then takes the boost back out">
								<input
									type="checkbox"
									checked={s.color.on}
									onchange={(e) => edit(s.color, { on: e.currentTarget.checked })}
								/>
								Color
							</label>
						</legend>
						<div class="knobrow" class:idle={!s.color.on}>
							<Knob
								size="s"
								label="Freq"
								value={s.color.freq}
								{...hz}
								reset={start.saturator.color.freq}
								onchange={(freq) => edit(s.color, { freq })}
							/>
							<Knob
								size="s"
								label="Width"
								value={s.color.width}
								{...percent}
								reset={start.saturator.color.width}
								onchange={(width) => edit(s.color, { width })}
							/>
							<Knob
								size="s"
								label="Depth"
								title="Above 0 the band distorts more, below 0 less"
								value={s.color.depth}
								{...db(COLOR_RANGE)}
								onchange={(depth) => edit(s.color, { depth })}
							/>
						</div>
					</fieldset>
				</div>
			</div>
		</div>
	</FxModule>

	<FxModule title="EQ" color="--fx-eq" light on={fx.eq.on} ontoggle={() => toggle('eq')}>
		<div class="stack">
			<EqView eq={fx.eq} onedit={(i, change) => edit(fx.eq.bands[i], change)} />
			<div class="bands">
				{#each fx.eq.bands as b, i (i)}
					<fieldset class="box">
						{#if isCut(b)}
							<legend>
								<label title={b.type === 'highpass' ? 'Cuts below the frequency' : 'Cuts above the frequency'}>
									<input type="checkbox" checked={!!b.on} onchange={(e) => edit(b, { on: e.currentTarget.checked })} />
									{i + 1} · {BANDS[i]}
								</label>
							</legend>
						{:else}
							<legend>{i + 1} · {BANDS[i]}</legend>
						{/if}
						<div class="knobrow" class:idle={isCut(b) && !b.on}>
							<Knob
								size="s"
								label="Freq"
								value={b.freq}
								{...hz}
								reset={start.eq.bands[i].freq}
								onchange={(freq) => edit(b, { freq })}
							/>
							{#if isCut(b)}
								<Knob
									size="s"
									label="Res"
									title="Resonance: a peak at the cutoff (0.71 is none)"
									value={b.q}
									{...resKnob}
									reset={RES_FLAT}
									onchange={(q) => edit(b, { q })}
								/>
							{:else}
								<Knob
									size="s"
									label="Gain"
									value={b.gain}
									{...db(EQ_RANGE)}
									onchange={(gain) => edit(b, { gain })}
								/>
							{/if}
							{#if b.type === 'peaking'}
								<Knob
									size="s"
									label="Q"
									title="How narrow the band is"
									value={b.q}
									{...qKnob}
									reset={1}
									onchange={(q) => edit(b, { q })}
								/>
							{/if}
						</div>
					</fieldset>
				{/each}
			</div>
		</div>
	</FxModule>
</section>

<style>
	.effects {
		display: grid;
		gap: var(--space-xs);
		padding: var(--space-xs);
		background: var(--surface);
		border: var(--hair) solid var(--border);
		border-radius: 0.4em;
	}
	.split {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
		gap: var(--space-s);
		align-items: center;
	}
	.stack {
		display: grid;
		gap: var(--space-2xs);
		min-width: 0;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2xs);
	}
	.bands {
		display: grid;
		grid-template-columns: 2fr 2fr 3fr 3fr 3fr 2fr 2fr;
		gap: var(--space-2xs);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-2xs);
	}
	.knobrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-around;
		gap: var(--space-3xs);
	}
	.idle {
		opacity: 0.5;
	}
	.idle:hover,
	.idle:focus-within {
		opacity: 0.8;
	}
	.box {
		display: grid;
		align-content: start;
		gap: var(--space-3xs);
		margin: 0;
		padding: var(--space-3xs) var(--space-2xs) var(--space-2xs);
		border: var(--hair) solid var(--screen-grid);
		border-radius: 0.3em;
		min-width: 0;
	}
	legend {
		padding: 0 var(--space-3xs);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--text-mute);
	}
	label {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	input[type='checkbox'] {
		--check: var(--glow);
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: var(--space-3xs);
	}
	.curves {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-3xs);
	}
	.seg button,
	.curves button {
		padding: var(--space-3xs);
		border-width: var(--hair);
		white-space: nowrap;
	}
	.seg button[aria-pressed='true'],
	.curves button[aria-pressed='true'] {
		background: color-mix(in srgb, var(--glow) 22%, var(--bg));
		color: var(--text);
		border-color: var(--glow);
	}
	@media (max-width: 80em) {
		.split {
			grid-template-columns: minmax(0, 1fr);
		}
		/* Two rows: cut filters and shelves, then the mids. */
		.bands {
			grid-template-columns: repeat(12, 1fr);
		}
		.bands .box {
			grid-column: span 3;
		}
		.bands .box:nth-child(3),
		.bands .box:nth-child(4),
		.bands .box:nth-child(5) {
			grid-column: span 4;
			grid-row: 2;
		}
	}
	@media (max-width: 50em) {
		.pair {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
