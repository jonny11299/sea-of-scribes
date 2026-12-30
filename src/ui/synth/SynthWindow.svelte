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
	import Effects from './Effects.svelte';
	import PresetCard from './PresetCard.svelte';
	import InstrumentTabs from '../InstrumentTabs.svelte';
	import SampleBrowser from './SampleBrowser.svelte';
	import DrumSampler from './DrumSampler.svelte';
	import { app, editor } from '../state.svelte';
	import { isDrumTuning } from '../../engine/drums';
	import { library } from './library.svelte';
	import { onMount } from 'svelte';
	import { synth, changed, setEnv, setModEnv, linkEnv } from './synth.svelte';
	import { wavePath } from './shapes';
	import {
		knobToTime,
		timeToKnob,
		knobToFreq,
		freqToKnob,
		formatTime,
		formatFreq,
		formatPercent,
		MAX_VOICES,
		MOD_PITCH_RANGE,
		TIME_MIN,
		type SynthId,
		type Wave,
		type FilterType,
		type ModType
	} from '../../audio/patch';

	const p = $derived(synth.patch);
	/** A drum part: the Drum Sampler takes the place of the waveform synth and the sampler. */
	const drums = $derived.by(() => {
		void app.rev;
		return isDrumTuning(editor().tuning);
	});
	function setType(type: 'drums' | 'pitched') {
		editor().setInstrumentType(type);
	}

	onMount(() => void library.refresh());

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

	const MODS: { id: ModType; label: string; title: string }[] = [
		{ id: 'fm', label: 'FM', title: "Frequency modulation: bends the oscillator's pitch" },
		{ id: 'am', label: 'AM', title: "Amplitude modulation: moves the oscillator's level" }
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

{#snippet waveButtons(value: Wave, label: string, pick: (w: Wave) => void)}
	<div class="waves" role="group" aria-label={label}>
		{#each WAVES as wv (wv.id)}
			<button aria-pressed={value === wv.id} onclick={() => pick(wv.id)}>
				<svg viewBox="0 0 28 14" aria-hidden="true">
					<path d={wavePath(wv.id, 1, 1, 26, 12)} />
				</svg>
				{wv.label}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet modBox()}
	{@const m = p.wave.mod}
	<fieldset class="box mod">
		<legend>
			<label>
				<input
					type="checkbox"
					checked={m.on}
					onchange={(e) => {
						m.on = e.currentTarget.checked;
						changed();
					}}
				/>
				Modulator
			</label>
		</legend>
		<div
			class="filter-controls"
			class:inactive={!m.on}
			title={m.on ? '' : 'Modulator off: set it up here, then switch it on'}
		>
			<div class="seg" role="group" aria-label="Modulation type">
				{#each MODS as t (t.id)}
					<button
						aria-pressed={m.type === t.id}
						title={t.title}
						onclick={() => {
							m.type = t.id;
							changed();
						}}
					>
						{t.label}
					</button>
				{/each}
			</div>
			{@render waveButtons(m.wave, 'Modulator waveform', (w) => {
				m.wave = w;
				changed();
			})}
			<div class="knobrow">
				<Knob
					label="Pitch"
					title="The modulator's pitch, in semitones from the oscillator"
					value={m.pitch}
					bipolar
					toPos={(v) => (v + MOD_PITCH_RANGE) / (2 * MOD_PITCH_RANGE)}
					fromPos={(q) => Math.round((q * 2 - 1) * MOD_PITCH_RANGE)}
					format={(v) => `${v > 0 ? '+' : ''}${v} st`}
					reset={0}
					onchange={(v) => {
						m.pitch = v;
						changed();
					}}
				/>
				<Knob
					label="Amount"
					title="Modulation that is always there"
					value={m.amount}
					format={(v) => formatPercent(v)}
					fromPos={(q) => Math.round(q * 100) / 100}
					reset={0}
					onchange={(v) => {
						m.amount = v;
						changed();
					}}
				/>
				<Knob
					label="Env amt"
					title="How much the mod envelope adds to the amount (or takes away, below zero)"
					value={m.envAmount}
					bipolar
					toPos={(v) => (v + 1) / 2}
					fromPos={(q) => Math.round((q * 2 - 1) * 100) / 100}
					format={(v) => formatPercent(v, true)}
					reset={0}
					onchange={(v) => {
						m.envAmount = v;
						changed();
					}}
				/>
			</div>
		</div>
		<EnvelopeView env={m.env} synth="wave" kind="mod" dim={!m.on} onedit={setModEnv} />
	</fieldset>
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
		<div
			class="filter-controls"
			class:inactive={!f.on}
			title={f.on ? '' : 'Filter off: set it up here, then switch it on'}
		>
			<div class="seg" role="group" aria-label="Filter type">
				{#each FILTERS as t (t.id)}
					<button
						aria-pressed={f.type === t.id}
						title={t.title}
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
					onchange={(v) => {
						f.amount = v;
						changed();
					}}
				/>
			</div>
		</div>
	</fieldset>
{/snippet}

{#snippet voicing(id: SynthId)}
	<fieldset class="box">
		<legend>Voicing</legend>
		<div class="checks">
			<label title="One note at a time">
				<input
					type="checkbox"
					checked={p[id].mono}
					onchange={(e) => {
						p[id].mono = e.currentTarget.checked;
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
					checked={p[id].legato}
					disabled={!p[id].mono}
					onchange={(e) => {
						p[id].legato = e.currentTarget.checked;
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
				value={p[id].mono ? 1 : p[id].voices}
				toPos={(v) => (v - 1) / (MAX_VOICES - 1)}
				fromPos={(q) => Math.round(1 + q * (MAX_VOICES - 1))}
				format={(v) => (p[id].mono ? 'Mono' : String(v))}
				reset={8}
				disabled={p[id].mono}
				onchange={(v) => {
					p[id].voices = v;
					changed();
				}}
			/>
			<Knob
				label="Glide"
				title="Time to slide from one note's pitch to the next"
				value={p[id].glide}
				toPos={timeToKnob}
				fromPos={(q) => round(knobToTime(q))}
				format={glideFormat}
				reset={TIME_MIN}
				onchange={(v) => {
					p[id].glide = v;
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
			dim={!p[id].filter.on}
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

<svelte:window onfocus={() => library.refresh()} />

<div class="synth-page">
	<!-- Which instrument's sound this page shows. -->
	<InstrumentTabs />
	<PresetCard />

	<header class="top">
		<h1>Synth Engine</h1>
		<div class="type" role="group" aria-label="Instrument type">
			<span class="mute">Instrument</span>
			<button aria-pressed={!drums} title="Notes by pitch: notation and tab, played by the waveform synth and the sampler" onclick={() => setType('pitched')}>Pitched</button>
			<button aria-pressed={drums} title="A drum part: a drum staff, played by the Drum Sampler's 64 pads (undo brings the notes back as they were)" onclick={() => setType('drums')}>Drums</button>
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

	{#if drums}
		<DrumSampler />
	{:else}
	<section class="panel" class:off={!p.wave.on} aria-label="Waveform synth">
		{@render power('wave', 'Waveform Synth')}
		<Routing id="wave" />
		<div class="body">
			<div class="col">
				<fieldset class="box">
					<legend>Oscillator</legend>
					{@render waveButtons(p.wave.wave, 'Waveform', (w) => {
						p.wave.wave = w;
						changed();
					})}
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
				{@render voicing('wave')}
			</div>
			{@render filterBox('wave')}
			{@render envelopes('wave')}
			{@render modBox()}
		</div>
	</section>

	<section class="panel" class:off={!p.sampler.on} aria-label="Sampler">
		{@render power('sampler', 'Sampler')}
		<Routing id="sampler" />
		<div class="body sampler">
			<div class="col">
				<fieldset class="box">
					<legend>Slots</legend>
					<SampleSlots />
				</fieldset>
				<SampleBrowser />
			</div>
			<div class="col">
				{@render filterBox('sampler')}
				{@render voicing('sampler')}
			</div>
			{@render envelopes('sampler')}
		</div>
	</section>
	{/if}

	<Effects />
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
	.engine {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3xs);
	}
	.engine {
		margin-left: auto;
	}
	.type {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3xs);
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
		.body.sampler .col:first-child {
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
	.mod {
		grid-column: 1 / -1;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-s);
	}
	@media (max-width: 50em) {
		.mod {
			grid-template-columns: 1fr;
		}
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
	.filter-controls {
		display: grid;
		gap: var(--space-2xs);
		transition: opacity 0.15s;
	}
	.filter-controls.inactive {
		opacity: 0.5;
	}
	.filter-controls.inactive:hover,
	.filter-controls.inactive:focus-within {
		opacity: 0.8;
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
