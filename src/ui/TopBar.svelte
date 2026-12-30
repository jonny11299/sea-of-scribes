<script lang="ts">
	import { app, editor, isMac, type WindowTab } from './state.svelte';
	import * as actions from './actions';
	import { groupingToString, timeToString } from '../engine/meter';

	const tabs: { id: WindowTab; label: string }[] = [
		{ id: 'notate', label: 'Notate' },
		{ id: 'tab', label: 'Tab' },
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

<div class="bar">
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
			class:armed={app.recording}
			aria-pressed={!!app.recording}
			title="Record from the selected measure"
			onclick={actions.toggleRecord}
		>
			● {app.recording === 'count-in' ? 'Count-in' : app.recording ? 'Recording' : 'Record'}
		</button>
		<button aria-pressed={app.playing} title="Play from the selected note / stop (Space)" onclick={actions.togglePlay} disabled={!app.playerReady && !app.recording}>
			▶ Play
		</button>
		<button title="Stop" onclick={actions.stop}>■ Stop</button>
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
			<button title="New project ({isMac ? '⌘' : 'Ctrl+'}N)" onclick={actions.newProject}>New</button>
			<button title="Open a project ({isMac ? '⌘' : 'Ctrl+'}O)" onclick={actions.openProject}>Open</button>
			<button title="Save ({isMac ? '⌘' : 'Ctrl+'}S)" onclick={() => actions.saveProject()}>Save</button>
			<button title="Save as a new project ({isMac ? '⇧⌘' : 'Ctrl+Shift+'}S)" onclick={() => actions.saveProject(true)}>Save As</button>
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
		display: flex;
		align-items: center;
		gap: var(--space-s);
		padding: var(--space-2xs) var(--space-s-l) calc(var(--space-2xs) + 0.75rem);
		background:
			linear-gradient(90deg, transparent, var(--orn) 12%, var(--orn) 88%, transparent) bottom 0 left 0 / 100% var(--hair) no-repeat,
			linear-gradient(90deg, transparent, var(--orn-line) 18%, var(--orn-line) 82%, transparent) bottom 4px left 0 / 100% var(--hair) no-repeat,
			var(--surface);
		flex-wrap: wrap;
		/* Wrapped rows sit half as far apart as the items in a row. */
		row-gap: calc(var(--space-s) / 2);
	}
	/* The tabs and the project block share the room either side of the transport. In the block, the name is
	   centred in the room left of the file buttons, and the two wrap as one. */
	.tabs,
	.project {
		flex: 1 1 0;
	}
	.project {
		display: flex;
		align-items: center;
		gap: var(--space-s);
		min-width: max-content;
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
		margin-inline: auto;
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
	/* Recording stays red even though it is also a pressed button. */
	.transport .rec.armed[aria-pressed] {
		background: var(--bad);
		border-color: var(--bad);
		color: var(--bg);
	}
	.file {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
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
