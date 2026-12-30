<script lang="ts">
	/**
	 * The effects, stacked in the order the sound goes through them (pedal → saturator → EQ to begin with). They act
	 * on the waveform synth and the sampler together. Each has its own colour (global.css), grey while off. An effect
	 * moves with its ↑ ↓ buttons or by dragging its header; × takes it out (keeping its settings) and the Add buttons
	 * below put one in at the end.
	 */
	import Knob from './Knob.svelte';
	import FxModule from './FxModule.svelte';
	import FxScreen from './FxScreen.svelte';
	import { app, editor } from '../state.svelte';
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
		CHORUS_DELAY_MAX,
		CHORUS_DELAY_MIN,
		CHORUS_FEEDBACK_MAX,
		CHORUS_RATE_MAX,
		CHORUS_RATE_MIN,
		DELAY_FEEDBACK_MAX,
		DELAY_MAX_MS,
		DELAY_MIN_MS,
		DELAY_NOTES,
		FX_IDS,
		FX_NAMES,
		REVERB_DECAY_MAX,
		REVERB_DECAY_MIN,
		REVERB_PREDELAY_MAX,
		delaySeconds,
		type Chorus,
		type Delay,
		type DelayFeel,
		type DelayNote,
		type Reverb,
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

	// ---- the chain: order, adding, removing, dragging ----
	const COLORS: Record<FxId, string> = {
		pedal: '--fx-pedal',
		saturator: '--fx-saturator',
		eq: '--fx-eq',
		chorus: '--fx-chorus',
		delay: '--fx-delay',
		reverb: '--fx-reverb'
	};
	const missing = $derived(FX_IDS.filter((id) => !fx.order.includes(id)));
	function setOrder(order: FxId[]) {
		fx.order = order;
		changed();
	}
	function moveTo(id: FxId, to: number) {
		const order = fx.order.filter((x) => x !== id);
		order.splice(Math.max(0, Math.min(order.length, to)), 0, id);
		setOrder(order);
	}
	/** Put in at the end of the chain, switched on (its settings are the ones it had when last taken out). */
	function add(id: FxId) {
		fx[id].on = true;
		setOrder([...fx.order, id]);
	}
	let dragging = $state<FxId | null>(null);
	/** Where the dragged effect would land: before the effect at this place (the length: at the end). */
	let dropAt = $state<number | null>(null);
	function over(e: DragEvent, i: number) {
		if (!dragging) return;
		e.preventDefault();
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		dropAt = e.clientY < r.top + r.height / 2 ? i : i + 1;
	}
	function drop(e: DragEvent) {
		if (!dragging || dropAt === null) return;
		e.preventDefault();
		const from = fx.order.indexOf(dragging);
		moveTo(dragging, dropAt > from ? dropAt - 1 : dropAt);
		dragging = null;
		dropAt = null;
	}
	/** What every effect's frame gets: its name, colour, switch, place in the chain and the chain's controls. */
	const mod = (id: FxId, i: number) => ({
		title: FX_NAMES[id],
		color: COLORS[id],
		on: fx[id].on,
		light: id === 'eq',
		first: i === 0,
		last: i === fx.order.length - 1,
		ontoggle: () => toggle(id),
		onmove: (by: -1 | 1) => moveTo(id, i + by),
		onremove: () => setOrder(fx.order.filter((x) => x !== id)),
		ondragstart: (e: DragEvent) => {
			dragging = id;
			e.dataTransfer?.setData('text/plain', FX_NAMES[id]);
			if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
		},
		ondragend: () => {
			dragging = null;
			dropAt = null;
		}
	});

	// ---- the new effects' knobs and screens ----
	/** A knob over a range on a log scale (frequencies, times). */
	const logKnob = (min: number, max: number, format: (v: number) => string, round = (v: number) => Math.round(v * 100) / 100) => ({
		toPos: (v: number) => Math.log(v / min) / Math.log(max / min),
		fromPos: (p: number) => round(min * Math.pow(max / min, p)),
		format
	});
	const upTo = (max: number) => ({
		toPos: (v: number) => v / max,
		fromPos: (q: number) => Math.round(q * max * 100) / 100,
		format: (v: number) => formatPercent(v)
	});
	const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v * 10) / 10} ms`);
	const NOTES = DELAY_NOTES.map((n) => ({ id: String(n), label: `1/${n}`, title: n === 1 ? 'A whole note' : `A 1/${n} note` }));
	const FEELS: { id: DelayFeel; label: string; title: string }[] = [
		{ id: 'straight', label: 'Straight', title: 'The note value as it is' },
		{ id: 'dotted', label: 'Dotted', title: 'Half as long again' },
		{ id: 'triplet', label: 'Triplet', title: 'Two thirds as long' }
	];
	/** The tempo a synced delay follows: the selected measure's, where playback starts. */
	const bpm = $derived.by(() => {
		void app.rev;
		const ed = editor();
		const [m] = ed.selectedMeasures();
		return ed.resolved()[Math.min(m, ed.track.measures.length - 1)]?.bpm ?? 120;
	});

	const line = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
	/** Each copy's sway over two seconds, around its centre delay (full depth fills the screen): left solid, right faint. */
	function chorusTraces(c: Chorus) {
		const sway = c.depth / 2; // of the screen's height either way
		return [0, 1].map((side) => ({
			faint: side === 1,
			d: line(
				Array.from({ length: 201 }, (_, i) => {
					const t = (i / 200) * 2;
					return [i / 2, 50 - 88 * sway * Math.sin(2 * Math.PI * c.rate * t + (side * Math.PI) / 2)];
				})
			)
		}));
	}
	/** The echoes as bars over time, each as loud as Feedback leaves it; ping-pong's right-hand echoes faint. */
	function delayTraces(d: Delay, bpm: number) {
		const t = delaySeconds(d, bpm);
		const span = Math.max(1, Math.min(8, t * 6.5));
		const bars: [string, string] = ['', ''];
		for (let k = 1, amp = 1; k * t < span && amp > 0.01; k++, amp *= d.feedback) {
			const side = d.pingPong ? (k - 1) % 2 : 0;
			const x = ((k * t) / span) * 100;
			bars[side] += `M ${x.toFixed(2)} 97 V ${(97 - amp * 85).toFixed(2)} `;
		}
		return {
			traces: [{ d: 'M 0.6 97 V 12', faint: true }, { d: bars[0] }, ...(bars[1] ? [{ d: bars[1], faint: true }] : [])],
			grid: Array.from({ length: Math.floor(span) }, (_, i) => ((i + 1) / span) * 100).filter((x) => x < 100)
		};
	}
	/** Level in dB over time, 0 at the top to −60 at the bottom: the lows solid, the highs (damped) faint. */
	function reverbTraces(r: Reverb) {
		const pre = r.preDelay / 1000;
		const span = Math.max(0.5, pre + r.decay * 1.15);
		const x = (s: number) => (s / span) * 100;
		const fall = (decay: number) => line([[0, 97], [x(pre), 97], [x(pre), 5], [x(pre + decay), 95], [100, 95]]);
		return {
			traces: [{ d: fall(r.decay) }, { d: fall(r.decay / (1 + 3 * r.damping)), faint: true }],
			grid: Array.from({ length: Math.floor(span) }, (_, i) => x(i + 1)).filter((v) => v < 100)
		};
	}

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

{#snippet pedalFx(i: number)}
	<FxModule {...mod('pedal', i)}>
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

{/snippet}

{#snippet saturatorFx(i: number)}
	<FxModule {...mod('saturator', i)}>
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

{/snippet}

{#snippet eqFx(i: number)}
	<FxModule {...mod('eq', i)}>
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
{/snippet}

{#snippet chorusFx(i: number)}
	<FxModule {...mod('chorus', i)}>
		{@const c = fx.chorus}
		<div class="split">
			<FxScreen label="Chorus sway: each copy's delay over two seconds" traces={chorusTraces(c)} hgrid={[50]} />
			<div class="knobrow">
				<Knob label="Rate" title="How fast the delay sways" value={c.rate} {...logKnob(CHORUS_RATE_MIN, CHORUS_RATE_MAX, (v) => `${v} Hz`)} reset={start.chorus.rate} onchange={(rate) => edit(c, { rate })} />
				<Knob label="Depth" title="How far the delay sways" value={c.depth} {...percent} reset={start.chorus.depth} onchange={(depth) => edit(c, { depth })} />
				<Knob label="Delay" title="The delay it sways around: short is a chorus, very short a flanger" value={c.delay} {...logKnob(CHORUS_DELAY_MIN, CHORUS_DELAY_MAX, ms, (v) => Math.round(v * 10) / 10)} reset={start.chorus.delay} onchange={(delay) => edit(c, { delay })} />
				<Knob label="Feedback" title="Fed back into itself: a metallic ring" value={c.feedback} {...upTo(CHORUS_FEEDBACK_MAX)} reset={0} onchange={(feedback) => edit(c, { feedback })} />
				<Knob label="Width" title="0: both copies in the middle; 100%: one left, one right" value={c.width} {...percent} reset={1} onchange={(width) => edit(c, { width })} />
				<Knob label="Mix" title="Dry to only the copies" value={c.mix} {...percent} reset={start.chorus.mix} onchange={(mix) => edit(c, { mix })} />
				<Knob label="Volume" title="Level of the whole effect, after Mix" value={c.volume} {...db(VOLUME_RANGE)} onchange={(volume) => edit(c, { volume })} />
			</div>
		</div>
	</FxModule>
{/snippet}

{#snippet delayFx(i: number)}
	<FxModule {...mod('delay', i)}>
		{@const d = fx.delay}
		{@const view = delayTraces(d, bpm)}
		<div class="split">
			<div class="stack">
				<FxScreen label="Delay echoes over time" traces={view.traces} grid={view.grid} />
				<div class="row">
					<label title="Echo a note value at the song's tempo">
						<input type="checkbox" checked={d.sync} onchange={(e) => edit(d, { sync: e.currentTarget.checked })} />
						Sync
					</label>
					<label title="Echoes bounce between left and right">
						<input type="checkbox" checked={d.pingPong} onchange={(e) => edit(d, { pingPong: e.currentTarget.checked })} />
						Ping-pong
					</label>
					<span class="mute time">{d.sync ? `1/${d.note}${d.feel === 'straight' ? '' : ` ${d.feel}`} at ${bpm} BPM: ` : ''}{ms(delaySeconds(d, bpm) * 1000)}</span>
				</div>
			</div>
			<div class="stack">
				{#if d.sync}
					{@render choices('Delay note', NOTES, String(d.note), (id) => edit(d, { note: Number(id) as DelayNote }))}
					{@render choices('Delay feel', FEELS, d.feel, (id) => edit(d, { feel: id as DelayFeel }))}
				{/if}
				<div class="knobrow">
					{#if !d.sync}
						<Knob label="Time" title="How long until each echo" value={d.time} {...logKnob(DELAY_MIN_MS, DELAY_MAX_MS, ms, (v) => Math.round(v))} reset={start.delay.time} onchange={(time) => edit(d, { time })} />
					{/if}
					<Knob label="Feedback" title="How much of each echo comes back" value={d.feedback} {...upTo(DELAY_FEEDBACK_MAX)} reset={start.delay.feedback} onchange={(feedback) => edit(d, { feedback })} />
					<Knob label="Low cut" title="Each echo loses what's below this" value={d.lowCut} {...hz} reset={start.delay.lowCut} onchange={(lowCut) => edit(d, { lowCut })} />
					<Knob label="High cut" title="Each echo loses what's above this" value={d.highCut} {...hz} reset={start.delay.highCut} onchange={(highCut) => edit(d, { highCut })} />
					<Knob label="Mix" title="Dry to only the echoes" value={d.mix} {...percent} reset={start.delay.mix} onchange={(mix) => edit(d, { mix })} />
					<Knob label="Volume" title="Level of the whole effect, after Mix" value={d.volume} {...db(VOLUME_RANGE)} onchange={(volume) => edit(d, { volume })} />
				</div>
			</div>
		</div>
	</FxModule>
{/snippet}

{#snippet reverbFx(i: number)}
	<FxModule {...mod('reverb', i)}>
		{@const r = fx.reverb}
		{@const view = reverbTraces(r)}
		<div class="split">
			<FxScreen label="Reverb: how the room dies away, lows and highs" traces={view.traces} grid={view.grid} />
			<div class="knobrow">
				<Knob label="Decay" title="Seconds for the room to fall silent (60 dB)" value={r.decay} {...logKnob(REVERB_DECAY_MIN, REVERB_DECAY_MAX, (v) => `${v} s`)} reset={start.reverb.decay} onchange={(decay) => edit(r, { decay })} />
				<Knob label="Pre-delay" title="How long before the room answers" value={r.preDelay} toPos={(v) => v / REVERB_PREDELAY_MAX} fromPos={(q) => Math.round(q * REVERB_PREDELAY_MAX)} format={ms} reset={start.reverb.preDelay} onchange={(preDelay) => edit(r, { preDelay })} />
				<Knob label="Damping" title="How much faster the highs die away than the lows" value={r.damping} {...percent} reset={start.reverb.damping} onchange={(damping) => edit(r, { damping })} />
				<Knob label="Width" title="0: mono; 100%: as wide as it goes" value={r.width} {...percent} reset={1} onchange={(width) => edit(r, { width })} />
				<Knob label="Low cut" title="What goes into the room loses what's below this" value={r.lowCut} {...hz} reset={start.reverb.lowCut} onchange={(lowCut) => edit(r, { lowCut })} />
				<Knob label="High cut" title="What goes into the room loses what's above this" value={r.highCut} {...hz} reset={start.reverb.highCut} onchange={(highCut) => edit(r, { highCut })} />
				<Knob label="Mix" title="Dry to only the room" value={r.mix} {...percent} reset={start.reverb.mix} onchange={(mix) => edit(r, { mix })} />
				<Knob label="Volume" title="Level of the whole effect, after Mix" value={r.volume} {...db(VOLUME_RANGE)} onchange={(volume) => edit(r, { volume })} />
			</div>
		</div>
	</FxModule>
{/snippet}

<section class="effects" aria-label="Effects">
	<h2>Effects</h2>
	<div class="chain" role="list" aria-label="Effects in signal order">
	{#each fx.order as id, i (id)}
		<div
			class="place"
			class:dragged={dragging === id}
			class:drop-before={dropAt === i && dragging !== null}
			class:drop-after={dropAt === i + 1 && i === fx.order.length - 1 && dragging !== null}
			role="listitem"
			ondragover={(e) => over(e, i)}
			ondrop={drop}
		>
			{#if id === 'pedal'}
				{@render pedalFx(i)}
			{:else if id === 'saturator'}
				{@render saturatorFx(i)}
			{:else if id === 'eq'}
				{@render eqFx(i)}
			{:else if id === 'chorus'}
				{@render chorusFx(i)}
			{:else if id === 'delay'}
				{@render delayFx(i)}
			{:else}
				{@render reverbFx(i)}
			{/if}
		</div>
	{:else}
		<p class="mute empty">No effects: the sound goes straight through.</p>
	{/each}
	</div>
	{#if missing.length}
		<div class="add" role="group" aria-label="Add an effect">
			<span class="mute">Add</span>
			{#each missing as id (id)}
				<button title="Put the {FX_NAMES[id]} at the end of the chain" onclick={() => add(id)}>+ {FX_NAMES[id]}</button>
			{/each}
		</div>
	{/if}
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
	.chain {
		display: grid;
		gap: var(--space-xs);
	}
	.place {
		position: relative;
	}
	.place.dragged {
		opacity: 0.5;
	}
	/* Where a dragged effect would land: a line in the primary colour above (or below the last) effect. */
	.drop-before::before,
	.drop-after::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		height: 3px;
		border-radius: 2px;
		background: var(--primary);
	}
	.drop-before::before {
		top: calc(var(--space-xs) / -2 - 1.5px);
	}
	.drop-after::after {
		bottom: calc(var(--space-xs) / -2 - 1.5px);
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2xs);
	}
	.empty {
		margin: 0;
	}
	.time {
		font-variant-numeric: tabular-nums;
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
