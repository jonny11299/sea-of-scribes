<script lang="ts">
	import Glossary from './Glossary.svelte';
	import { onMount, onDestroy } from 'svelte';
	import { app, saveSettings, type Theme } from './state.svelte';
	import { THEMES } from './themes';
	import { initMidi, listInputs, selectInput, onDevicesChanged, onLog, setLogging, midiLog, summarize, type MidiLogEntry } from './midi';
	import { midiToName } from '../engine/pitch';

	/** Text size choices: 70% to 130% in steps of 5. */
	const TEXT_SIZES = Array.from({ length: 13 }, (_, i) => 70 + i * 5);

	let inputs = $state<{ id: string; name: string }[]>([]);
	let midiOk = $state<boolean | null>(null);
	let logging = $state(false);
	let rows = $state<MidiLogEntry[]>([]);
	let summary = $state<ReturnType<typeof summarize> | null>(null);
	let calibrating = $state<number | null>(null); // channel waiting for an open string
	let mode = $state<'Strum' | 'Synth'>('Strum');
	let off: (() => void) | null = null;
	let offDevices: (() => void) | null = null;

	async function refresh() {
		const a = await initMidi();
		midiOk = !!a;
		inputs = listInputs();
		const chosen = selectInput(app.settings.midiInputId);
		if (chosen && chosen !== app.settings.midiInputId) {
			app.settings.midiInputId = chosen;
			saveSettings();
		}
	}

	onMount(async () => {
		await refresh();
		offDevices = onDevicesChanged(() => refresh());
		off = onLog((e) => {
			if (calibrating !== null && e.type === 'on') {
				const open = app.settings.mustangOpen.slice();
				open[e.channel - 1] = e.note!;
				app.settings.mustangOpen = open;
				saveSettings();
				calibrating = e.channel < 6 ? e.channel + 1 : null;
			}
			if (logging) {
				rows = [...rows.slice(-199), e];
				summary = summarize(midiLog);
			}
		});
	});

	onDestroy(() => {
		off?.();
		offDevices?.();
		setLogging(false);
	});

	function toggleLog() {
		logging = !logging;
		setLogging(logging);
	}

	function clearLog() {
		midiLog.length = 0;
		rows = [];
		summary = null;
	}

	let t0 = $derived(rows[0]?.t ?? 0);

	function exportLog(): string {
		const s = summarize(midiLog);
		const lines = [
			`# MIDI log — ${new Date().toISOString()} — mode noted by user: ${mode}`,
			`# messages ${s.messages}; types ${s.types.map(([k, v]) => `${k}:${v}`).join(' ')}; widest chord spread ${s.chordSpreadMs?.toFixed(1) ?? '—'} ms`,
			...s.channels.map(([ch, c]) => `# ch${ch}: notes ${c.min}–${c.max} (${c.max - c.min} frets?), vel ${c.velMin}–${c.velMax}, ${c.ons} note-ons`),
			'time_ms\tch\ttype\tdata',
			...midiLog.map((e) => `${(e.t - (midiLog[0]?.t ?? 0)).toFixed(2)}\t${e.channel}\t${e.type}\t${e.data.join(' ')}`)
		];
		return lines.join('\n');
	}

	async function copyLog() {
		await navigator.clipboard.writeText(exportLog());
	}

	function setTheme(t: Theme) {
		app.settings.theme = t;
		saveSettings();
	}
</script>

<div class="settings">
	<p class="jump"><a href="#glossary" onclick={(e) => { e.preventDefault(); document.getElementById('glossary')?.scrollIntoView({ behavior: app.settings.animations ? 'smooth' : 'auto' }); }}>Glossary: every key and what it does ↓</a></p>
	<section>
		<h2>Appearance</h2>
		<div class="themes">
			{#each THEMES as { id, label } (id)}
				<!-- Each card is painted in its own theme: data-theme swaps the variables inside it. -->
				<button aria-pressed={app.settings.theme === id} onclick={() => setTheme(id)} class="theme styled" data-theme={id}>{label}</button>
			{/each}
		</div>
		<label class="row" title="Every theme uses the same size"><span>Text size</span><select class="short" value={Math.round(app.settings.textScale * 100)} onchange={(e) => { app.settings.textScale = Number(e.currentTarget.value) / 100; saveSettings(); }}>{#each TEXT_SIZES as n (n)}<option value={n}>{n}%</option>{/each}</select></label>
		<label class="row"><span>Show additive time signatures (8+7+8/16)</span><input type="checkbox" bind:checked={app.settings.showAdditiveTime} onchange={saveSettings} /></label>
		<label class="row" title="Off is lighter on the computer: the playhead steps from beat to beat and the synth displays stay still"><span>Animations</span><input type="checkbox" bind:checked={app.settings.animations} onchange={saveSettings} /></label>
	</section>

	<section>
		<h2>Editing</h2>
		<label class="row"><span>Default grouping size (new meters)</span><input type="number" min="1" max="16" bind:value={app.settings.groupSize} onchange={saveSettings} /></label>
		<label class="row"><span>Highest fret</span><input type="number" min="12" max="36" bind:value={app.settings.maxFret} onchange={saveSettings} /></label>
		<label class="row"><span>Sound notes as you place or move them</span><input type="checkbox" bind:checked={app.settings.soundOnEdit} onchange={saveSettings} /></label>
		<label class="row"><span>Step entry from the guitar (when not recording)</span><input type="checkbox" bind:checked={app.settings.stepEntry} onchange={saveSettings} /></label>
	</section>

	<section>
		<h2>MIDI device</h2>
		{#if midiOk === false}
			<p class="bad">Web MIDI isn't available here. Use the desktop app, Chrome or Edge.</p>
		{:else}
			<label class="row">
				<span>Input</span>
				<select
					bind:value={app.settings.midiInputId}
					onchange={() => {
						selectInput(app.settings.midiInputId);
						saveSettings();
					}}
				>
					{#if !inputs.length}<option value={null}>No MIDI inputs found</option>{/if}
					{#each inputs as i (i.id)}<option value={i.id}>{i.name}</option>{/each}
				</select>
				<button onclick={refresh}>Rescan</button>
			</label>
		{/if}

		<h3>Mustang strings</h3>
		<p class="mute">Channel 1 = high E (string 1) … channel 6 = low E. Fret = incoming note − the channel's open note.</p>
		<div class="open">
			{#each app.settings.mustangOpen as n, i (i)}
				<label>
					<span>Ch {i + 1}</span>
					<input type="number" min="0" max="127" bind:value={app.settings.mustangOpen[i]} onchange={saveSettings} />
					<span class="mute">{midiToName(n)}</span>
				</label>
			{/each}
		</div>
		<button aria-pressed={calibrating !== null} onclick={() => (calibrating = calibrating === null ? 1 : null)}>
			{calibrating === null ? 'Calibrate: play each open string, high to low' : `Play open string ${calibrating} (channel ${calibrating})…`}
		</button>
	</section>

	<section class="logger">
		<h2>MIDI logger</h2>
		<p class="mute">
			Log what the Mustang sends in Strum Mode and Synth Mode before trusting the chord window, legato detection and accent
			threshold. Strum chords, single notes, hammer-ons and pull-offs, soft and hard. Copy the log into the project notes.
		</p>
		<div class="row">
			<label>Mode on the guitar <select bind:value={mode}><option>Strum</option><option>Synth</option></select></label>
			<button aria-pressed={logging} onclick={toggleLog}>{logging ? 'Stop logging' : 'Start logging'}</button>
			<button onclick={clearLog}>Clear</button>
			<button onclick={copyLog} disabled={!midiLog.length}>Copy log</button>
		</div>
		{#if summary}
			<div class="summary">
				<p>{summary.messages} messages · {summary.types.map(([k, v]) => `${k} ${v}`).join(' · ')} · widest chord spread {summary.chordSpreadMs?.toFixed(1) ?? '—'} ms</p>
				<table>
					<thead><tr><th>Ch</th><th>Lowest</th><th>Highest</th><th>Span</th><th>Velocity</th><th>Note-ons</th></tr></thead>
					<tbody>
						{#each summary.channels as [ch, c] (ch)}
							<tr><td>{ch}</td><td>{c.min} {midiToName(c.min)}</td><td>{c.max}</td><td>{c.max - c.min}</td><td>{c.velMin}–{c.velMax}</td><td>{c.ons}</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
		<div class="log">
			<table>
				<thead><tr><th>ms</th><th>Ch</th><th>Type</th><th>Note</th><th>Vel</th><th>Bytes</th></tr></thead>
				<tbody>
					{#each rows.slice().reverse() as e, i (i)}
						<tr>
							<td>{(e.t - t0).toFixed(1)}</td><td>{e.channel}</td><td>{e.type}</td>
							<td>{e.note !== undefined ? `${e.note} ${midiToName(e.note)}` : ''}</td><td>{e.vel ?? ''}</td>
							<td class="mute">{e.data.map((b) => b.toString(16).padStart(2, '0')).join(' ')}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
	<section class="wide" id="glossary">
		<h2>Glossary</h2>
		<p class="mute">Every key and what it does, starting with the basics. F1 shows this list anywhere.</p>
		<Glossary />
	</section>
</div>

<style>
	.settings {
		height: 100%;
		overflow: auto;
		padding: var(--space-m) var(--space-s-l);
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 28em), 1fr));
		gap: var(--space-l);
		align-content: start;
	}
	/* Each section is a card with two corner flourishes (design/VISUAL.md §0). */
	section {
		position: relative;
		display: grid;
		gap: var(--space-2xs);
		align-content: start;
		padding: var(--space-s) var(--space-s) var(--space-s) calc(var(--space-s) + var(--space-3xs));
		border: var(--hair) solid var(--orn-line);
		border-radius: var(--radius-card);
		background: color-mix(in srgb, var(--surface) 70%, transparent);
	}
	section::before {
		content: '';
		position: absolute;
		inset: var(--space-3xs);
		pointer-events: none;
		background: var(--orn);
		opacity: 0.8;
		mask:
			url('../assets/art/corner-tl.svg') top left / var(--space-l) var(--space-l) no-repeat,
			url('../assets/art/corner-br.svg') bottom right / var(--space-l) var(--space-l) no-repeat;
	}
	/* Headings end in a rule with the fleuron, in place of the ❦ every other heading has. */
	h2::after {
		content: '';
		height: 0.8em;
		align-self: center;
		background: var(--orn);
		mask:
			url('../assets/art/fleuron.svg') right center / 3.6em 0.9em no-repeat,
			linear-gradient(90deg, #000, #000 70%, transparent) left center / calc(100% - 4em) var(--hair) no-repeat;
	}
	.logger,
	.wide,
	.jump {
		grid-column: 1 / -1;
	}
	.jump a {
		color: var(--primary);
	}
	.row {
		display: flex;
		gap: var(--space-2xs);
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
	}
	label.row {
		flex-wrap: nowrap;
	}
	label.row select {
		min-width: 0;
		flex: 1;
	}
	/* Short choices: as wide as they need, at the right like the other controls. */
	label.row select.short {
		flex: none;
	}
	.row input[type='number'] {
		width: calc(8ch * var(--ch-floor));
	}
	/* At least three cards a row (asked for): a card is 6.6em wide, or a third of the row when that's narrower. More fit
	   when there's room. Sized in the cards' own font, so 6.6em means the same here as on the card. */
	.themes {
		display: grid;
		grid-template-columns: repeat(auto-fill, min(6.6em, calc((100% - 2 * var(--space-2xs)) / 3)));
		gap: var(--space-2xs);
		font-size: calc(var(--step--1) * var(--font-scale));
	}
	/* Theme picker: small preview cards, each in its own theme's colours and ornament ink. */
	.theme {
		position: relative;
		display: grid;
		place-items: end start;
		height: 4.6em;
		padding: 0.4em 0.55em;
		/* --orn-line is computed on the root, so it would carry the page's ink, not this card's theme. */
		border: var(--hair) solid color-mix(in srgb, var(--orn) 55%, transparent);
		border-radius: var(--radius-card);
		color: var(--heading);
		background: var(--sheet);
		font-size: calc(var(--step--1) * var(--font-scale));
		overflow: hidden;
	}
	.theme:hover {
		background: var(--sheet);
		border-color: var(--orn);
	}
	.theme::before {
		content: '';
		position: absolute;
		inset: 5px;
		background: var(--orn);
		mask:
			url('../assets/art/corner-tl.svg') top left / 1.75em 1.75em no-repeat,
			url('../assets/art/corner-tr.svg') top right / 1.75em 1.75em no-repeat;
	}
	.theme[aria-pressed='true'] {
		color: var(--heading);
		background: var(--sheet);
		border-color: var(--orn);
		box-shadow:
			0 0 0 2px var(--bg),
			0 0 0 3px var(--orn);
	}
	/* The chosen one also says so in shape, not only in colour: an ivy leaf between the top corners. */
	.theme[aria-pressed='true']::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 0.5em;
		width: 1em;
		height: 1em;
		translate: -50% 0;
		background: var(--orn-soft);
		mask: url('../assets/art/ivy.svg') center / contain no-repeat;
	}
	.open {
		display: grid;
		/* Three across when there's room, two when the card is narrow (the card's padding takes some). */
		grid-template-columns: repeat(auto-fit, minmax(9.5em, 1fr));
		gap: var(--space-2xs);
	}
	.open label {
		white-space: nowrap;
		display: flex;
		gap: var(--space-3xs);
		align-items: center;
	}
	.open input {
		width: calc(7ch * var(--ch-floor));
		padding-inline: var(--space-3xs);
	}
	p {
		margin: 0;
	}
	.log {
		max-height: 40vh;
		overflow: auto;
		border: var(--hair) solid var(--orn-line);
		border-radius: var(--radius-card);
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		text-align: left;
		padding: 0 var(--space-2xs);
		border-bottom: var(--hair) solid color-mix(in srgb, var(--border) 40%, transparent);
	}
</style>
