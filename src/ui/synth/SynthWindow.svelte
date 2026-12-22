<script lang="ts">
	/**
	 * The Synth Engine page: presets, the waveform synth and the sampler. Everything here plays the score
	 * (unless General MIDI is chosen) and the notes sounded while editing.
	 */
	import Knob from './Knob.svelte';
	import EnvelopeView from './EnvelopeView.svelte';
	import Routing from './Routing.svelte';
	import SampleSlots from './SampleSlots.svelte';
	import Keyboard from './Keyboard.svelte';
	import { synth, changed, setEnv, linkEnv, applyPreset } from './synth.svelte';
	import { wavePath } from './shapes';
	import {
		PRESET_NAMES,
		knobToTime,
		timeToKnob,
		knobToFreq,
		freqToKnob,
		formatTime,
		formatFreq,
		formatPercent,
		MAX_VOICES,
		TIME_MIN,
		type SynthId,
		type Wave,
		type FilterType
	} from '../../audio/patch';

	const p = $derived(synth.patch);

	const WAVES: { id: Wave; label: string }[] = [
		{ id: 'sine', label: 'Sine' },
		{ id: 'triangle', label: 'Tri' },
		{ id: 'sawtooth', label: 'Saw' },
		{ id: 'square', label: 'Square' }
	];
	const FILTERS: { id: FilterType; label: string; title: string }[] = [
		{ id: 'lowpass', label: 'LP', title: 'Low-pass' },
		{ id: 'highpass', label: 'HP', title: 'High-pass' },
		{ id: 'bandpass', label: 'BP', title: 'Band-pass' }
	];

	const round = (ms: number) => (ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms));
	const glideFormat = (ms: number) => (ms <= TIME_MIN * 1.5 ? 'Off' : formatTime(ms));
</script>

{#snippet power(id: SynthId, title: string)}
	<header class="panel-head">
		<button
			class="power"
			aria-pressed={p[id].on}
			title={p[id].on
				? `Turn the ${title.toLowerCase()} off`
				: `Turn the ${title.toLowerCase()} on`}
			onclick={() => {
				p[id].on = !p[id].on;
				changed();
			}}
		>
			⏻
		</button>
		<h2>{title}</h2>
		<Knob
			size="s"
			label="Level"
			value={p[id].level}
			format={(v) => formatPercent(v)}
			reset={0.8}
			onchange={(v) => {
				p[id].level = v;
				changed();
			}}
		/>
	</header>
{/snippet}

{#snippet filterBox(id: SynthId)}
	{@const f = p[id].filter}
	<fieldset class="box">
		<legend>
			<label>
				<input
					type="checkbox"
					checked={f.on}
					onchange={(e) => {
						f.on = e.currentTarget.checked;
						changed();
					}}
				/>
				Filter
			</label>
		</legend>
		<div class="seg" role="group" aria-label="Filter type">
			{#each FILTERS as t (t.id)}
				<button
					aria-pressed={f.type === t.id}
					title={t.title}
					disabled={!f.on}
					onclick={() => {
						f.type = t.id;
						changed();
					}}
				>
					{t.label}
				</button>
			{/each}
		</div>
		<div class="knobrow">
			<Knob
				label="Cutoff"
				value={f.cutoff}
				toPos={freqToKnob}
				fromPos={(q) => Math.round(knobToFreq(q))}
				format={formatFreq}
				reset={20000}
				disabled={!f.on}
				onchange={(v) => {
					f.cutoff = v;
					changed();
				}}
			/>
			<Knob
				label="Res"
				value={f.res}
				format={(v) => formatPercent(v)}
				fromPos={(q) => Math.round(q * 100) / 100}
				reset={0.1}
				disabled={!f.on}
				onchange={(v) => {
					f.res = v;
					changed();
				}}
			/>
			<Knob
				label="Env amt"
				title="How far the filter envelope moves the cutoff (100% = 7 octaves up)"
				value={f.amount}
				bipolar
				toPos={(v) => (v + 1) / 2}
				fromPos={(q) => Math.round((q * 2 - 1) * 100) / 100}
				format={(v) => formatPercent(v, true)}
				reset={0}
				disabled={!f.on}
				onchange={(v) => {
					f.amount = v;
					changed();
				}}
			/>
		</div>
	</fieldset>
{/snippet}

{#snippet envelopes(id: SynthId)}
	<div class="envs">
		<EnvelopeView
			env={p[id].filter.env}
			synth={id}
			kind="filter"
			linked={p.link.filter}
			disabled={!p[id].filter.on}
			onedit={(c) => setEnv(id, 'filter', c)}
			onlink={() => linkEnv(id, 'filter')}
		/>
		<EnvelopeView
			env={p[id].amp}
			synth={id}
			kind="amp"
			linked={p.link.amp}
			onedit={(c) => setEnv(id, 'amp', c)}
			onlink={() => linkEnv(id, 'amp')}
		/>
	</div>
{/snippet}

<div class="synth-page">
	<header class="top">
		<h1>Synth Engine</h1>
		<div class="presets" role="group" aria-label="Presets">
			<span class="mute">Presets</span>
			{#each PRESET_NAMES as name (name)}
				<button aria-pressed={p.preset === name} onclick={() => applyPreset(name)}>{name}</button>
			{/each}
			{#if p.edited}<span class="mute edited" title="Changed since the preset was loaded">
					{p.preset} · edited
				</span>{/if}
		</div>
		<div class="engine" role="group" aria-label="What plays the score">
			<span class="mute">Score plays through</span>
			<button
				aria-pressed={p.engine === 'synth'}
				onclick={() => {
					p.engine = 'synth';
					changed(false);
				}}
			>
				Synth Engine
			</button>
			<button
				aria-pressed={p.engine === 'gm'}
				title="alphaTab's General MIDI guitar sound, as before"
				onclick={() => {
					p.engine = 'gm';
					changed(false);
				}}
			>
				General MIDI
			</button>
		</div>
		<Knob
			label="Master"
			value={p.master}
			format={(v) => formatPercent(v)}
			reset={0.8}
			onchange={(v) => {
				p.master = v;
				changed();
			}}
		/>
	</header>

	<Keyboard />

	<section class="panel" class:off={!p.wave.on} aria-label="Waveform synth">
		{@render power('wave', 'Waveform Synth')}
		<Routing id="wave" />
		<div class="body">
			<div class="col">
				<fieldset class="box">
					<legend>Oscillator</legend>
					<div class="waves" role="group" aria-label="Waveform">
						{#each WAVES as wv (wv.id)}
							<button
								aria-pressed={p.wave.wave === wv.id}
								onclick={() => {
									p.wave.wave = wv.id;
									changed();
								}}
							>
								<svg viewBox="0 0 28 14" aria-hidden="true">
									<path d={wavePath(wv.id, 1, 1, 26, 12)} />
								</svg>
								{wv.label}
							</button>
						{/each}
					</div>
					<div class="knobrow">
						<Knob
							label="Octave"
							value={p.wave.octave}
							bipolar
							toPos={(v) => (v + 3) / 6}
							fromPos={(q) => Math.round(q * 6 - 3)}
							format={(v) => `${v > 0 ? '+' : ''}${v}`}
							reset={0}
							onchange={(v) => {
								p.wave.octave = v;
								changed();
							}}
						/>
						<Knob
							label="Fine"
							value={p.wave.fine}
							bipolar
							toPos={(v) => (v + 100) / 200}
							fromPos={(q) => Math.round(q * 200 - 100)}
							format={(v) => `${v > 0 ? '+' : ''}${v} ct`}
							reset={0}
							onchange={(v) => {
								p.wave.fine = v;
								changed();
							}}
						/>
					</div>
				</fieldset>
				<fieldset class="box">
					<legend>Voicing</legend>
					<div class="checks">
						<label title="One note at a time">
							<input
								type="checkbox"
								checked={p.wave.mono}
								onchange={(e) => {
									p.wave.mono = e.currentTarget.checked;
									changed();
								}}
							/>
							Mono
						</label>
						<label
							title="Mono: a note played while another is held glides there without restarting the envelopes"
						>
							<input
								type="checkbox"
								checked={p.wave.legato}
								disabled={!p.wave.mono}
								onchange={(e) => {
									p.wave.legato = e.currentTarget.checked;
									changed();
								}}
							/>
							Legato
						</label>
					</div>
					<div class="knobrow">
						<Knob
							label="Voices"
							title="Most notes at once (poly)"
							value={p.wave.mono ? 1 : p.wave.voices}
							toPos={(v) => (v - 1) / (MAX_VOICES - 1)}
							fromPos={(q) => Math.round(1 + q * (MAX_VOICES - 1))}
							format={(v) => (p.wave.mono ? 'Mono' : String(v))}
							reset={8}
							disabled={p.wave.mono}
							onchange={(v) => {
								p.wave.voices = v;
								changed();
							}}
						/>
						<Knob
							label="Glide"
							title="Time to slide from one note's pitch to the next"
							value={p.wave.glide}
							toPos={timeToKnob}
							fromPos={(q) => round(knobToTime(q))}
							format={glideFormat}
							reset={TIME_MIN}
							onchange={(v) => {
								p.wave.glide = v;
								changed();
							}}
						/>
					</div>
				</fieldset>
			</div>
			{@render filterBox('wave')}
			{@render envelopes('wave')}
		</div>
	</section>

	<section class="panel" class:off={!p.sampler.on} aria-label="Sampler">
		{@render power('sampler', 'Sampler')}
		<Routing id="sampler" />
		<div class="body sampler">
			<fieldset class="box">
				<legend>Samples</legend>
				<SampleSlots />
			</fieldset>
			{@render filterBox('sampler')}
			{@render envelopes('sampler')}
		</div>
	</section>
</div>

<style>
	.synth-page {
		height: 100%;
		overflow: auto;
		padding: var(--space-s) var(--space-s-l) var(--space-l);
		display: grid;
		gap: var(--space-s);
		align-content: start;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-s);
	}
	.presets,
	.engine {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3xs);
	}
	.engine {
		margin-left: auto;
	}
	.edited {
		font-style: italic;
	}
	.panel {
		display: grid;
		gap: var(--space-2xs);
		padding: var(--space-xs);
		background: var(--surface);
		border: var(--hair) solid var(--border);
		border-radius: 0.4em;
	}
	.panel.off .body {
		opacity: 0.55;
	}
	.panel-head {
		display: flex;
		align-items: center;
		gap: var(--space-2xs);
	}
	.panel-head h2 {
		flex: 1;
	}
	.power {
		width: 2em;
		height: 2em;
		padding: 0;
		border-radius: 50%;
		border-width: var(--hair);
	}
	.power[aria-pressed='true'] {
		background: var(--glow);
		border-color: var(--glow);
		box-shadow: 0 0 0.5em var(--glow);
	}
	.body {
		display: grid;
		grid-template-columns: minmax(14em, 1fr) minmax(13em, 0.8fr) minmax(20em, 1.5fr);
		gap: var(--space-s);
		align-items: start;
	}
	.body.sampler {
		grid-template-columns: minmax(26em, 2fr) minmax(13em, 0.8fr) minmax(20em, 1.5fr);
	}
	@media (max-width: 80em) {
		.body,
		.body.sampler {
			grid-template-columns: 1fr 1fr;
		}
		.envs {
			grid-column: 1 / -1;
			grid-template-columns: 1fr 1fr;
		}
		.body.sampler .box:first-child {
			grid-column: 1 / -1;
		}
	}
	@media (max-width: 50em) {
		.body,
		.body.sampler,
		.envs {
			grid-template-columns: 1fr;
		}
	}
	.col {
		display: grid;
		gap: var(--space-2xs);
	}
	.box {
		display: grid;
		gap: var(--space-2xs);
		margin: 0;
		padding: var(--space-2xs) var(--space-xs) var(--space-xs);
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
	legend label {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		color: var(--text);
	}
	.envs {
		display: grid;
		gap: var(--space-s);
	}
	.knobrow {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-around;
		gap: var(--space-2xs);
	}
	.waves,
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: var(--space-3xs);
	}
	.waves button,
	.seg button {
		display: grid;
		justify-items: center;
		padding: var(--space-3xs);
		border-width: var(--hair);
	}
	.waves svg {
		width: 2em;
		height: 1em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linejoin: round;
	}
	.waves button[aria-pressed='true'],
	.seg button[aria-pressed='true'] {
		background: transparent;
		color: var(--glow);
		border-color: var(--glow);
		box-shadow: inset 0 0 0.6em color-mix(in srgb, var(--glow) 35%, transparent);
	}
	.checks {
		display: flex;
		gap: var(--space-s);
	}
	.checks label {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
</style>
