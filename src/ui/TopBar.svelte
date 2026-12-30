<script lang="ts">
	import { app, editor, isMac, type WindowTab } from './state.svelte';
	import * as actions from './actions';
	import * as arrangement from './record/record.svelte';
	import { groupingToString, timeToString } from '../engine/meter';

	const tabs: { id: WindowTab; label: string }[] = [
		{ id: 'notate', label: 'Notate' },
		{ id: 'tab', label: 'Tab' },
		{ id: 'record', label: 'Record' },
		{ id: 'synth', label: 'Synth Engine' },
		{ id: 'settings', label: 'Settings' }
	];

	// The project's name: click to rename; Enter or a click away keeps it, Esc doesn't.
	let naming = $state(false);
	let nameText = $state('');
	let cancelled = false;
	async function commitName() {
		if (!naming) return;
		naming = false;
		if (!cancelled) await actions.renameProject(nameText);
	}
	const focus = (el: HTMLInputElement) => {
		el.focus();
		el.select();
	};

	// New, Open, Save, Save As: buttons, or a File menu in a narrow window.
	const m = isMac ? '⌘' : 'Ctrl+';
	const FILE = [
		{ label: 'New', title: `New project (${m}N)`, keys: `${m}N`, run: () => actions.newProject() },
		{ label: 'Open', title: `Open a project (${m}O)`, keys: `${m}O`, run: () => actions.openProject() },
		{ label: 'Save', title: `Save (${m}S)`, keys: `${m}S`, run: () => actions.saveProject() },
		{ label: 'Save As', title: `Save as a new project (${isMac ? '⇧⌘' : 'Ctrl+Shift+'}S)`, keys: isMac ? '⇧⌘S' : 'Ctrl+Shift+S', run: () => actions.saveProject(true) }
	] as const;

	// The export list: what each kind of file keeps.
	const EXPORTS = [
		{ format: 'gp', name: 'Guitar Pro 7', about: 'Notation and tab with every instrument. Opens in Guitar Pro 7 and 8, and MuseScore.' },
		{ format: 'mid', name: 'MIDI', about: 'Notes and tempo, a track per instrument, for a DAW or another notation app.' }
	] as const;
	const focusFirst = (el: HTMLButtonElement, first: boolean) => {
		if (first) el.focus();
	};

	// The save note keeps its last words while it fades out.
	const NOTES = { saving: 'Saving…', saved: 'Saved ✓', failed: 'Not saved' } as const;
	let noteText = $state('');
	$effect(() => {
		if (app.saving) noteText = NOTES[app.saving];
	});

	// On the Record tab the transport plays and records the arrangement (its own playhead), not the score.
	const arr = $derived(app.tab === 'record');
	const recording = $derived(arr ? arrangement.rec.recording : app.recording);

	// Values at the selected measure.
	const at = $derived.by(() => {
		void app.rev;
		const ed = editor();
		const [m] = ed.selectedMeasures();
		const r = ed.resolved()[Math.min(m, ed.track.measures.length - 1)];
		return { measure: m, bpm: r?.bpm ?? 120, time: r ? timeToString(r.time) : '4/4', group: r ? groupingToString(r.group) : '' };
	});

	let bpmText = $state('');
	$effect(() => {
		bpmText = String(at.bpm);
	});

	/**
	 * The bar's layout, picked by measuring (not fixed breakpoints: text size, the font and the song's name all change the
	 * widths). The transport is always centred. Widest first:
	 * - one: tabs | transport | project, on one row, the side columns equal so the transport is centred;
	 * - two: the transport alone on the top row, the tabs and the project on the row below;
	 * - three: the transport, the tabs, the project, a row each.
	 * In two and three, New, Open, Save and Save As fold into a File menu when the row is too narrow for them.
	 * Each group keeps its natural width in every layout, and the folded-away buttons stay laid out (hidden), so every
	 * width can be measured whichever layout is showing.
	 */
	type Layout = 'one' | 'two' | 'three';
	let bar = $state<HTMLElement>();
	let layout = $state<Layout>('two');
	let folded = $state(false);
	let fileOpen = $state(false);
	let fileBox = $state<HTMLElement>();

	function fit() {
		if (!bar) return;
		const q = (s: string) => bar!.querySelector(s)?.getBoundingClientRect().width ?? 0;
		const gap = (s: string) => parseFloat(getComputedStyle(bar!.querySelector(s) ?? bar!).columnGap) || 0;
		const cs = getComputedStyle(bar);
		const room = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
		const g = parseFloat(cs.columnGap) || 0;
		const tabs = q('.tabs');
		const transport = q('.transport');
		const project = (fold: boolean) =>
			q('.title .name') + q('.save-note') + gap('.project') + (fold ? q('.file-menu') : q('.file-buttons')) + gap('.file') + q('.export');
		const choices: [Layout, boolean, boolean][] = [
			['one', false, 2 * Math.max(tabs, project(false)) + transport + 2 * g <= room],
			['two', false, tabs + g + project(false) <= room],
			['two', true, tabs + g + project(true) <= room],
			['three', false, project(false) <= room],
			['three', true, true]
		];
		const [l, f] = choices.find((c) => c[2])!;
		layout = l;
		folded = f;
		if (!f) fileOpen = false;
	}
	// Measured after the browser lays out, one frame later, so a change of layout never feeds back into the same frame.
	$effect(() => {
		void naming; // the name is a button or a field: observe whichever is there
		if (!bar) return;
		let frame = 0;
		const ro = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(fit);
		});
		ro.observe(bar);
		for (const el of bar.querySelectorAll('.tabs, .transport, .title .name, .save-note, .file-buttons, .file-menu, .export')) ro.observe(el);
		fit();
		return () => {
			ro.disconnect();
			cancelAnimationFrame(frame);
		};
	});

	function commitBpm() {
		const v = Number(bpmText);
		if (v && v !== at.bpm) editor().tempo(v);
		else bpmText = String(at.bpm);
	}
</script>

<svelte:window
	onmousedown={(e) => {
		if (app.exporting && !(e.target as HTMLElement).closest('.export')) app.exporting = false;
	}}
/>

<div class="bar" bind:this={bar} data-layout={layout}>
	<nav class="tabs" aria-label="Windows">
		{#each tabs as t (t.id)}
			<button class="tab styled" class:active={app.tab === t.id} onclick={() => (app.tab = t.id)}>{t.label}</button>
		{/each}
	</nav>

	<div class="transport" aria-label="Transport">
		<label class="field" title="Tempo from the selected measure on">
			<span class="mute">BPM</span>
			<input
				type="number"
				min="10"
				max="999"
				bind:value={bpmText}
				onchange={commitBpm}
				onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
			/>
		</label>
		<button class="meter" title="Meter and grouping from the selected measure (T)" onclick={() => (app.box = { kind: 'meter', initial: '' })}>
			<span class="sig">{at.time}</span>
			<span class="mute">{at.group}</span>
		</button>
		<button
			class="rec"
			class:armed={recording}
			aria-pressed={!!recording}
			title={arr ? 'Record MIDI into the armed lane from the playhead' : 'Record from the selected measure'}
			onclick={arr ? arrangement.record : actions.toggleRecord}
		>
			<!-- As wide as its longest label always, so recording never changes the bar's layout. -->
			<span class="rec-label"
				><span>● {recording === 'count-in' ? 'Count-in' : recording ? 'Recording' : 'Record'}</span><span class="sizer" aria-hidden="true">● Recording</span></span
			>
		</button>
		<button
			aria-pressed={arr ? arrangement.rec.playing && !recording : app.playing}
			title={arr ? 'Play the arrangement from the playhead / stop (Space)' : 'Play from the selected note / stop (Space)'}
			onclick={arr ? arrangement.togglePlay : actions.togglePlay}
			disabled={!arr && !app.playerReady && !app.recording}
		>
			▶ Play
		</button>
		<button title="Stop" onclick={arr ? arrangement.stop : actions.stop}>■ Stop</button>
		<label class="field" title="Metronome">
			<input type="checkbox" bind:checked={app.settings.metronome} />
			<span>Click</span>
		</label>
	</div>

	<!-- The name and the file buttons are one block: they wrap together. -->
	<div class="project">
		<div class="title">
			<div class="title-inner">
				{#if naming}
					<input
						class="name styled"
						aria-label="Project name"
						bind:value={nameText}
						use:focus
						onblur={commitName}
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
							else if (e.key === 'Escape') {
								cancelled = true;
								(e.currentTarget as HTMLInputElement).blur();
							}
						}}
					/>
				{:else}
					<button
						class="name styled"
						title="{app.project.dir ?? 'Not saved yet'} · click to rename"
						onclick={() => {
							nameText = app.project.name;
							cancelled = false;
							naming = true;
						}}
					>
						{app.project.name}{editor().dirty && app.rev >= 0 ? ' •' : ''}
					</button>
				{/if}
				<span class="save-note {app.saving ?? ''}" role="status" aria-live="polite">
					{noteText}
				</span>
			</div>
		</div>

		<div class="file">
			<!-- The buttons, or (in a narrow window) the File menu. The one not in use stays laid out but hidden, to be measured. -->
			<div class="file-buttons" class:measure={folded} inert={folded}>
				{#each FILE as f (f.label)}
					<button title={f.title} onclick={f.run}>{f.label}</button>
				{/each}
			</div>
			<div
				class="file-menu"
				class:measure={!folded}
				inert={!folded}
				role="presentation"
				bind:this={fileBox}
				onmouseenter={() => (fileOpen = true)}
				onmouseleave={() => (fileOpen = false)}
				onfocusout={(e) => {
					if (!fileBox?.contains(e.relatedTarget as Node)) fileOpen = false;
				}}
				onkeydown={(e) => {
					if (e.key === 'Escape' && fileOpen) {
						e.stopPropagation();
						fileOpen = false;
					}
				}}
			>
				<button class="menu-button" aria-haspopup="menu" aria-expanded={fileOpen} title="New, Open, Save, Save As" onclick={() => (fileOpen = true)}
					>File</button
				>
				{#if fileOpen}
					<div class="menu" role="menu" aria-label="File">
						{#each FILE as f (f.label)}
							<button
								role="menuitem"
								onclick={() => {
									fileOpen = false;
									f.run();
								}}><span>{f.label}</span><span class="keys">{f.keys}</span></button
							>
						{/each}
					</div>
				{/if}
			</div>
			<div class="export">
				<button
					aria-haspopup="true"
					aria-expanded={app.exporting}
					title="Export the song as another kind of file ({isMac ? '⌘' : 'Ctrl+'}E)"
					onclick={() => (app.exporting = !app.exporting)}>Export</button
				>
				{#if app.exporting}
					<div class="exports" role="group" aria-label="Export as">
						{#each EXPORTS as x, i (x.format)}
							<button class="option" use:focusFirst={i === 0} onclick={() => actions.exportFile(x.format)}>
								<span class="what">{x.name} <span class="ext">.{x.format}</span></span>
								<span class="about">{x.about}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	/* Ornaments (design/VISUAL.md §0): a double hairline rule along the bottom, fading at both ends. Static only;
	   nothing here repaints while editing or playing. */
	.bar {
		position: relative;
		display: grid;
		align-items: center;
		column-gap: var(--space-s);
		padding: var(--space-2xs) var(--space-s-l) calc(var(--space-2xs) + 0.75rem);
		background:
			linear-gradient(90deg, transparent, var(--orn) 12%, var(--orn) 88%, transparent) bottom 0 left 0 / 100% var(--hair) no-repeat,
			linear-gradient(90deg, transparent, var(--orn-line) 18%, var(--orn-line) 82%, transparent) bottom 4px left 0 / 100% var(--hair) no-repeat,
			var(--surface);
		/* Rows sit half as far apart as the groups in a row. */
		row-gap: calc(var(--space-s) / 2);
	}
	/* The layouts (picked in the script by measuring). The tabs and the transport keep their natural width; the project
	   takes the rest of its row, its name centred in the room left of the file buttons. */
	.bar[data-layout='one'] {
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
	}
	.bar[data-layout='two'] {
		grid-template-columns: auto minmax(0, 1fr);
	}
	.bar[data-layout='three'] {
		grid-template-columns: minmax(0, 1fr);
	}
	.bar:not([data-layout='one']) .transport {
		grid-row: 1;
		grid-column: 1 / -1;
	}
	.bar:not([data-layout='one']) .tabs,
	.bar:not([data-layout='one']) .project {
		grid-row: 2;
	}
	.bar[data-layout='three'] .project {
		grid-row: 3;
	}
	.tabs,
	.transport {
		width: max-content;
	}
	.tabs {
		justify-self: start;
	}
	.transport {
		justify-self: center;
	}
	.project {
		display: flex;
		align-items: center;
		gap: var(--space-s);
		min-width: 0;
	}
	/* Three columns: the name in the middle, the save note to its right. The side columns stay equal while there
	   is room, so the name is centred; only when it's tight does the note's column push it left. */
	.title {
		flex: 1 1 auto;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
	}
	.title-inner {
		display: contents;
	}
	.title .name {
		grid-column: 2;
	}
	.tabs {
		display: flex;
		gap: var(--space-3xs);
		white-space: nowrap;
	}
	/* Window tabs: no boxes. Muted text, and a swash with a flower under the open one. */
	.tab {
		position: relative;
		font-size: calc(var(--step-0) * var(--font-scale));
		border-color: transparent;
		background: transparent;
		padding-bottom: 0.55em;
		color: var(--text-mute);
	}
	.tab:hover {
		background: transparent;
		color: var(--heading);
	}
	.tab.active {
		color: var(--heading);
	}
	.tab.active::after {
		content: '';
		position: absolute;
		left: 8%;
		right: 8%;
		bottom: 0;
		height: 0.55em;
		background: var(--orn);
		mask: url('../assets/art/swash.svg') center / 100% 100% no-repeat;
	}
	.tab:focus-visible {
		outline: var(--hair) solid var(--orn);
	}
	/* Transport as a cartouche: a hairline frame with an inner hairline, and a curling scroll at each end. */
	.transport {
		position: relative;
		display: flex;
		align-items: center;
		white-space: nowrap;
		padding: var(--space-3xs) 0.5em;
		border: var(--hair) solid var(--orn-line);
		border-radius: 999px;
		background: var(--bg);
		box-shadow:
			inset 0 0 0 3px var(--bg),
			inset 0 0 0 4px color-mix(in srgb, var(--orn) 22%, transparent);
	}
	.transport::before,
	.transport::after {
		content: '';
		position: absolute;
		top: 50%;
		width: 14px;
		height: 34px;
		translate: 0 -50%;
		background: var(--orn);
		pointer-events: none;
	}
	.transport::before {
		left: -15px;
		mask: url('../assets/art/cap-l.svg') center / contain no-repeat;
	}
	.transport::after {
		right: -15px;
		mask: url('../assets/art/cap-r.svg') center / contain no-repeat;
	}
	/* Flat inside the frame until hovered. */
	.transport button {
		padding-inline: 0.55em;
		border-color: transparent;
		background: transparent;
		border-radius: 999px;
	}
	.transport button:hover {
		background: var(--button-hover);
	}
	.transport button[aria-pressed='true'] {
		background: var(--primary);
		color: var(--bg);
	}
	.field {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		padding-inline: var(--space-3xs);
	}
	.field input[type='number'] {
		width: calc(7ch * var(--ch-floor));
		text-align: center;
		padding-inline: var(--space-3xs);
		border: 0;
		border-bottom: var(--hair) solid var(--orn-line);
		border-radius: 0;
		background: transparent;
		/* An underline in the cartouche, not a sunk field. */
		box-shadow: none;
		/* No spinner arrows: they covered the last digit. */
		appearance: textfield;
	}
	.field input[type='number']:focus {
		box-shadow: none;
		border-bottom-color: var(--primary);
	}
	.meter {
		display: flex;
		gap: var(--space-2xs);
		align-items: baseline;
	}
	.sig {
		font-weight: bold;
	}
	.rec {
		color: var(--bad);
		font-weight: bold;
	}
	.rec-label {
		display: inline-grid;
	}
	.rec-label > span {
		grid-area: 1 / 1;
	}
	.sizer {
		visibility: hidden;
	}
	/* Recording stays red even though it is also a pressed button. */
	.transport .rec.armed[aria-pressed] {
		background: var(--bad);
		border-color: var(--bad);
		color: var(--bg);
	}
	.file {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		white-space: nowrap;
	}
	.file-buttons {
		display: flex;
		gap: var(--space-3xs);
	}
	/* The set not in use: laid out at its natural width (to be measured), unseen, unclickable, out of the tab order. */
	.file .measure {
		position: absolute;
		top: 0;
		right: 0;
		width: max-content;
		visibility: hidden;
		pointer-events: none;
	}
	/* File: a button with a chevron, and its menu hanging below it, as Transpose on the Notate toolbar. */
	.file-menu {
		position: relative;
	}
	.menu-button {
		padding-right: 1.6em;
		background-image:
			linear-gradient(45deg, transparent 50%, var(--text-mute) 50%),
			linear-gradient(135deg, var(--text-mute) 50%, transparent 50%);
		background-position:
			calc(100% - 0.95em) 55%,
			calc(100% - 0.63em) 55%;
		background-size: 0.32em 0.32em;
		background-repeat: no-repeat;
	}
	.menu {
		position: absolute;
		top: 100%;
		right: 0;
		z-index: 30;
		display: grid;
		gap: var(--space-3xs);
		min-width: 12em;
		/* Joins the button with no gap, so moving the pointer down onto the menu keeps it open. */
		padding: var(--space-2xs);
		background: var(--surface);
		border: var(--hair) solid var(--orn-line);
		border-radius: var(--radius-card);
		box-shadow: 0 var(--space-3xs) var(--space-xs) var(--field-shadow);
	}
	.menu button {
		display: flex;
		justify-content: space-between;
		gap: var(--space-s);
	}
	.keys {
		color: var(--text-mute);
	}
	/* The main file action gets a framed plaque: a double hairline. */
	.export > button {
		border-color: var(--orn);
		box-shadow:
			inset 0 0 0 2px var(--surface),
			inset 0 0 0 3px var(--orn-line);
	}
	/* The song's name between two sprigs. */
	.name {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
		font-size: calc(var(--step-0) * var(--font-scale));
		color: var(--heading);
	}
	.name::before,
	.name::after {
		content: '';
		width: 1.5em;
		height: 0.75em;
		background: var(--orn);
		mask: url('../assets/art/sprig.svg') center / contain no-repeat;
	}
	.name::before {
		scale: -1 1;
	}
	button.name {
		border: 0;
		padding: 0;
		background: transparent;
		cursor: text;
	}
	button.name:hover {
		background: transparent;
		color: var(--text);
	}
	input.name {
		width: 18ch;
		padding: 0 var(--space-3xs);
		border: 0;
		background: var(--bg);
		/* Edited in place: an outline in the primary colour, not a sunk field. */
		outline: var(--hair) solid var(--primary);
		box-shadow: none;
	}
	/* Beside the name: Saving…, then Saved (or Not saved, with the reason in the status bar). */
	/* Its room is kept whether it shows or not, so saving never changes the bar's layout (no jump to a new row). */
	.save-note {
		grid-column: 3;
		justify-self: start;
		min-width: 4.6em;
		padding-left: 0.3em;
		white-space: nowrap;
		font-size: calc(var(--step--1) * var(--font-scale));
		color: var(--text-mute);
		opacity: 0;
		transition: opacity 0.4s;
	}
	.save-note.saving,
	.save-note.saved,
	.save-note.failed {
		opacity: 1;
		transition: none;
	}
	.save-note.saved {
		color: var(--heading);
	}
	.save-note.failed {
		color: var(--bad);
	}
	.export {
		position: relative;
	}
	/* The export list hangs under its button, in the surface colour with a hairline, as the colour picker does. */
	.exports {
		position: absolute;
		top: calc(100% + var(--space-3xs));
		right: 0;
		z-index: 30;
		display: grid;
		gap: var(--space-3xs);
		width: 22rem;
		padding: var(--space-2xs);
		background: var(--surface);
		border: var(--hair) solid var(--border);
		box-shadow: 0 0.4rem 1.2rem color-mix(in srgb, var(--text) 18%, transparent);
	}
	.exports .option {
		display: grid;
		gap: 0.15em;
		justify-items: start;
		text-align: left;
		padding: var(--space-2xs);
		border-color: transparent;
		background: transparent;
		white-space: normal;
	}
	.exports .option:hover,
	.exports .option:focus-visible {
		background: var(--button-hover);
		border-color: var(--orn-line);
	}
	.what {
		color: var(--heading);
	}
	.ext {
		color: var(--text-mute);
		font-size: 0.85em;
	}
	.about {
		color: var(--text-mute);
		font-size: 0.85em;
		line-height: 1.35;
	}
	input.name::before,
	input.name::after {
		content: none;
	}
</style>
