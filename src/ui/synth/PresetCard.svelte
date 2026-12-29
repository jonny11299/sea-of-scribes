<script lang="ts">
	/** Presets: a browser with Default and User folders, the ones used last, and saving the current sound. */
	import { synth, applyPreset, savePreset, presetFileFor } from './synth.svelte';
	import { library, defaultPresets, type PresetEntry } from './library.svelte';
	import { openFolder } from './library';
	import { parseTags } from './presetFile';
	import { inElectron } from '../platform';
	import { isMac } from '../state.svelte';

	type Folder = 'default' | 'user' | 'recent';
	let folder = $state<Folder>('default');
	let open = $state(true);
	let query = $state('');
	let saving = $state(false);
	let busy = $state(false);
	let name = $state('');
	let tags = $state('');
	let error = $state('');
	let nameInput = $state<HTMLInputElement>();
	let dialog: HTMLDialogElement;
	/** The preset waiting for an answer in the dialog, or for the current sound to be saved first. */
	let next = $state<PresetEntry | null>(null);

	const p = $derived(synth.patch);
	const all = $derived([...defaultPresets, ...library.presets]);
	const words = $derived(
		query
			.toLowerCase()
			.split(/[\s,#]+/)
			.filter(Boolean)
	);
	const shown = $derived(
		words.length
			? all.filter((x) => {
					const text = [x.name, ...x.tags].join(' ').toLowerCase();
					return words.every((w) => text.includes(w));
				})
			: { default: defaultPresets, user: library.presets, recent: library.recentPresets }[folder]
	);
	const empty = $derived(
		words.length
			? 'Nothing matches'
			: folder === 'user'
				? 'No presets of your own yet: set up a sound and press Save preset'
				: 'Nothing used yet'
	);

	const cleanName = $derived(name.trim());
	const file = $derived(presetFileFor(cleanName));
	const valid = $derived(file !== '.json');
	const replaces = $derived(
		valid && library.presets.some((x) => x.id.toLowerCase() === `user:${file}`.toLowerCase())
	);

	function choose(f: Folder) {
		folder = f;
		query = '';
	}
	/** Opens a preset, asking first if that would lose changes. */
	function choosePreset(x: PresetEntry) {
		if (busy) return;
		if (!p.edited) return openPreset(x);
		next = x;
		dialog.showModal();
	}
	function openPreset(x: PresetEntry) {
		stopSaving();
		applyPreset(x);
	}
	function cancelOpen() {
		dialog.close();
		stopSaving();
	}
	function saveFirst() {
		dialog.close();
		startSaving();
	}
	function openWithoutSaving() {
		dialog.close();
		if (next) openPreset(next);
	}
	function stopSaving() {
		saving = false;
		next = null;
	}
	function startSaving() {
		const own = library.presets.find((x) => x.id === p.presetId);
		name = own?.name ?? '';
		tags = own?.tags.join(', ') ?? '';
		error = '';
		saving = true;
		queueMicrotask(() => nameInput?.focus());
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!valid || busy) return;
		busy = true;
		error = '';
		try {
			await savePreset(cleanName, parseTags(tags));
			// Looked up again: the save may have just replaced the very preset that was picked.
			const then = next && (all.find((x) => x.id === next!.id) ?? next);
			stopSaving();
			if (then) applyPreset(then);
			else choose('user');
		} catch (err) {
			error = `Couldn't save: ${err instanceof Error ? err.message : err}`;
		} finally {
			busy = false;
		}
	}
	async function browse() {
		try {
			await openFolder('presets');
		} catch (err) {
			error = `Couldn't open the folder: ${err instanceof Error ? err.message : err}`;
		}
	}
</script>

{#snippet item(x: PresetEntry)}
	<button class="item" aria-pressed={p.presetId === x.id} onclick={() => choosePreset(x)}>
		<span>{x.name}</span>
		{#if x.tags.length}<span class="tags">{x.tags.map((t) => `#${t}`).join(' ')}</span>{/if}
	</button>
{/snippet}

<!-- Keys stay in the dialog: the score's shortcuts must not act behind it. Esc cancels. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	aria-labelledby="unsaved-title"
	aria-describedby="unsaved-text"
	onkeydown={(e) => e.stopPropagation()}
	oncancel={(e) => {
		e.preventDefault();
		cancelOpen();
	}}
>
	<h3 id="unsaved-title">Save first?</h3>
	<p id="unsaved-text">Opening a new preset will lose unsaved changes to your instrument.</p>
	<div class="answers">
		<button onclick={cancelOpen}>Cancel</button>
		<button onclick={openWithoutSaving}>Don’t save</button>
		<!-- svelte-ignore a11y_autofocus -->
		<button class="on" autofocus onclick={saveFirst}>Save first</button>
	</div>
</dialog>

<section class="card" aria-label="Preset">
	<header>
		<h2>Preset</h2>
		<span class="current" title={p.edited ? 'Changed since the preset was loaded or saved' : ''}>
			{p.preset}{#if p.edited}<em class="mute"> · edited</em>{/if}
		</span>
		<button onclick={() => startSaving()} disabled={saving}>Save preset…</button>
	</header>

	{#if saving}
		<form onsubmit={save} aria-label="Save preset">
			<label>Name <input bind:this={nameInput} bind:value={name} maxlength="80" /></label>
			<label class="grow">
				Tags <input bind:value={tags} placeholder="lead, dark, tapping" maxlength="200" />
			</label>
			<button type="submit" disabled={!valid || busy}>{replaces ? 'Replace' : 'Save'}</button>
			<button type="button" onclick={stopSaving} disabled={busy}>Cancel</button>
			{#if next}<span class="mute">“{next.name}” opens once this is saved.</span>{/if}
			{#if replaces}<span class="mute">
					You already have “{cleanName}”. Saving replaces it.
				</span>{/if}
		</form>
	{/if}
	{#if error || library.error}<p class="bad">{error || library.error}</p>{/if}

	<div class="browser">
		<nav aria-label="Preset folders">
			<button class="folder" aria-expanded={open} onclick={() => (open = !open)}>
				<span aria-hidden="true">{open ? '▾' : '▸'}</span> Browser
			</button>
			{#if open}
				<button
					class="folder sub"
					aria-pressed={!words.length && folder === 'default'}
					onclick={() => choose('default')}
				>
					Default <span class="mute">{defaultPresets.length}</span>
				</button>
				<button
					class="folder sub"
					aria-pressed={!words.length && folder === 'user'}
					onclick={() => choose('user')}
				>
					User <span class="mute">{library.presets.length}</span>
				</button>
			{/if}
			<button
				class="folder"
				aria-pressed={!words.length && folder === 'recent'}
				onclick={() => choose('recent')}
			>
				Recently used
			</button>
		</nav>
		<div class="files">
			<div class="tools">
				<input
					type="search"
					bind:value={query}
					placeholder="Search names and tags"
					aria-label="Search presets"
				/>
				<button
					onclick={browse}
					disabled={!inElectron}
					title={inElectron ? 'Open your presets folder' : 'Only in the desktop app'}
				>
					Browse in {isMac ? 'Finder' : 'Explorer'}
				</button>
			</div>
			<div class="list" role="group" aria-label="Presets">
				{#each shown as x (x.id)}{@render item(x)}{:else}<p class="mute">{empty}</p>{/each}
			</div>
		</div>
	</div>
</section>

<style>
	.card {
		position: relative;
		display: grid;
		gap: var(--space-2xs);
		padding: var(--space-xs);
		background: var(--surface);
		border: var(--hair) solid var(--orn-line);
		border-radius: 0.4em;
	}
	/* One corner flourish at the bottom right (the heading and Save button own the top, the browser list the bottom
	   left), and the Settings heading rule. */
	.card::before {
		content: '';
		position: absolute;
		inset: var(--space-3xs);
		pointer-events: none;
		background: var(--orn);
		opacity: 0.8;
		mask: url('../../assets/art/corner-br.svg') bottom right / var(--space-l) var(--space-l) no-repeat;
	}
	h2::after {
		content: '';
		height: 0.8em;
		align-self: center;
		background: var(--orn);
		mask:
			url('../../assets/art/fleuron.svg') right center / 3.6em 0.9em no-repeat,
			linear-gradient(90deg, #000, #000 70%, transparent) left center / calc(100% - 4em) var(--hair)
				no-repeat;
	}
	header,
	form,
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2xs);
	}
	h2 {
		flex: 1;
	}
	form label {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	form .grow {
		flex: 1;
	}
	form .grow input {
		flex: 1;
		min-width: 8em;
	}
	p {
		margin: 0;
	}
	dialog {
		max-width: min(90vw, 32em);
		padding: var(--space-s);
		color: var(--text);
		background: var(--surface);
		border: var(--line) solid var(--border);
		border-radius: 0.4em;
	}
	dialog::backdrop {
		background: color-mix(in srgb, var(--bg) 65%, transparent);
	}
	dialog p {
		margin: var(--space-2xs) 0 var(--space-s);
	}
	.answers {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-2xs);
	}
	.browser {
		display: grid;
		grid-template-columns: 12em minmax(0, 1fr);
		gap: var(--space-xs);
	}
	nav {
		display: grid;
		align-content: start;
		gap: var(--space-3xs);
	}
	button {
		border-width: var(--hair);
	}
	.folder {
		text-align: left;
		background: transparent;
		border-color: transparent;
	}
	.folder.sub {
		margin-left: var(--space-s);
	}
	.folder:hover {
		background: var(--button-hover);
	}
	.folder[aria-pressed='true'] {
		color: var(--text);
		background: color-mix(in srgb, var(--primary) 18%, transparent);
		border-color: var(--primary);
	}
	.files {
		display: grid;
		align-content: start;
		gap: var(--space-2xs);
		min-width: 0;
	}
	.tools input {
		flex: 1;
		min-width: 8em;
	}
	.list {
		display: flex;
		flex-wrap: wrap;
		align-content: start;
		gap: var(--space-3xs);
		min-height: 5em;
		max-height: 11em;
		overflow: auto;
	}
	.item {
		display: grid;
		justify-items: start;
		align-content: start;
	}
	.tags {
		font-size: 0.85em;
		opacity: 0.7;
	}
	@media (max-width: 50em) {
		.browser {
			grid-template-columns: minmax(0, 1fr);
		}
		nav {
			display: flex;
			flex-wrap: wrap;
		}
		.folder.sub {
			margin-left: 0;
		}
	}
</style>
