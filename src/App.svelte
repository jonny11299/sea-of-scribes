<script lang="ts">
	import { onMount } from 'svelte';
	import { app, editor, saveSettings } from './ui/state.svelte';
	import TopBar from './ui/TopBar.svelte';
	import ScoreView from './ui/ScoreView.svelte';
	import StatusBar from './ui/StatusBar.svelte';
	import Palette from './ui/Palette.svelte';
	import HelpBox from './ui/HelpBox.svelte';
	import EntryBox from './ui/EntryBox.svelte';
	import SettingsWindow from './ui/SettingsWindow.svelte';
	import SynthWindow from './ui/synth/SynthWindow.svelte';
	import RecordWindow from './ui/record/RecordWindow.svelte';
	import { initSynth, selectSound, applyMix, setTempo } from './ui/synth/synth.svelte';
	import { player } from './ui/player';
	import InstrumentTabs from './ui/InstrumentTabs.svelte';
	import { INSTRUMENT_COLORS } from './engine/model';
	import RecordingPanel from './ui/panels/RecordingPanel.svelte';
	import VelocityPanel from './ui/panels/VelocityPanel.svelte';
	import TuningPanel from './ui/panels/TuningPanel.svelte';
	import MixerPanel from './ui/panels/MixerPanel.svelte';
	import RenderPanel from './ui/panels/RenderPanel.svelte';
	import { handleKey, menuAction } from './ui/keys';
	import { host } from './ui/platform';
	import { initMidi, selectInput, onDevicesChanged, onNote, mapMustang } from './ui/midi';
	import { isRecording } from './ui/recorder';
	import { fingerChord } from './engine/fingering';
	import type { Pitch } from './engine/model';

	// Side tabs: one open at a time. Recording holds the recording and velocity settings.
	const panelList = [
		{ id: 'recording', label: 'Recording' },
		{ id: 'tuning', label: 'Tuning' },
		{ id: 'mixer', label: 'Mixer' }
	] as const;

	const scoreTab = $derived(app.tab === 'notate' || app.tab === 'tab');
	// The score keeps the view it last had while Settings or Synth Engine is open.
	let lastView = $state<'notate' | 'tab'>('notate');
	$effect.pre(() => {
		if (app.tab === 'notate' || app.tab === 'tab') lastView = app.tab;
	});
	const anyPanel = $derived(!!app.render || app.panel !== null);

	// The part being edited: its sound on the Synth Engine page, and its colour as that page's glow (the theme's
	// own glow for the first colour). The theme's primary colour stays.
	$effect(() => {
		void app.rev;
		const ed = editor();
		const t = ed.track;
		selectSound(t.id);
		const c = (t.color ?? ed.part) % INSTRUMENT_COLORS;
		applyMix();
		// A synced delay follows the tempo where playback starts: the selected measure's.
		const [m] = ed.selectedMeasures();
		setTempo(ed.resolved()[Math.min(m, ed.track.measures.length - 1)]?.bpm ?? 120);
		player.setGuitarVolume();
		const root = document.documentElement.style;
		if (c === 0) root.removeProperty('--glow');
		else root.setProperty('--glow', `var(--inst-${c + 1})`);
	});

	onMount(() => {
		saveSettings(); // applies theme and editor settings
		initSynth(); // the saved patch and its samples, so playback sounds right without opening the page
		const offMenu = host?.onMenu((a) => menuAction(a));
		host?.onCloseRequested(async () => {
			if (!editor().dirty || (await host!.confirmDiscard('Quit and discard unsaved changes?'))) host!.closeNow();
		});
		const beforeUnload = (e: BeforeUnloadEvent) => {
			if (!host && editor().dirty) e.preventDefault();
		};
		window.addEventListener('beforeunload', beforeUnload);

		// MIDI: step entry from the guitar when not recording.
		let pending: { pitches: Pitch[]; vel: number; timer: number } | null = null;
		let offNote: (() => void) | undefined;
		let offDevices: (() => void) | undefined;
		initMidi().then((a) => {
			if (!a) return;
			const connect = () => {
				const id = selectInput(app.settings.midiInputId);
				if (id && !app.settings.midiInputId) {
					app.settings.midiInputId = id;
					saveSettings();
				}
			};
			connect();
			offDevices = onDevicesChanged(connect); // a guitar plugged in later
			offNote = onNote((m) => {
				if (!m.on) return;
				if (!isRecording()) app.hits = [...app.hits.slice(-23), { vel: m.vel, t: performance.now() }];
				if (isRecording() || !app.settings.stepEntry || !scoreTab || app.box || app.render) return;
				const p = mapMustang(m.channel, m.note, app.settings.mustangOpen) ?? fingerChord([m.note], editor().tuning)?.[0];
				if (!p) return;
				if (!pending) pending = { pitches: [], vel: m.vel, timer: 0 };
				if (!pending.pitches.some((x) => x.str === p.str)) pending.pitches.push({ str: p.str, fret: p.fret });
				pending.vel = Math.max(pending.vel, m.vel);
				clearTimeout(pending.timer);
				pending.timer = window.setTimeout(() => {
					if (pending) editor().inputPitches(pending.pitches.sort((a, b) => a.str - b.str));
					pending = null;
				}, Math.max(10, app.settings.chordWindowMs));
			});
		});

		return () => {
			offMenu?.();
			offNote?.();
			offDevices?.();
			window.removeEventListener('beforeunload', beforeUnload);
		};
	});
</script>

<!-- A file dropped beside its target must not replace the app with that file. -->
<svelte:window
	onkeydown={handleKey}
	ondragover={(e) => e.preventDefault()}
	ondrop={(e) => e.preventDefault()}
/>

<div class="app">
	<header>
		<TopBar />
		{#if scoreTab}
			<div inert={!!app.render || !!app.recording}>
				<Palette />
				<div class="parts">
					<InstrumentTabs />
					{#if app.rev >= 0 && editor().score.tracks.length > 1}
						<div class="view" role="group" aria-label="Score shows">
							{#each [{ id: 'part', label: 'This instrument' }, { id: 'all', label: 'All instruments' }] as const as v (v.id)}
								<button
									aria-pressed={app.settings.scoreView === v.id}
									onmousedown={(e) => e.preventDefault()}
									onclick={() => {
										app.settings.scoreView = v.id;
										saveSettings();
									}}>{v.label}</button
								>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{/if}
	</header>
	<main>
		<!-- Stays mounted behind the other windows: alphaTab and its sound font load once. -->
		<div class="score" aria-label="Score" class:behind={!scoreTab}>
			<ScoreView view={lastView} active={scoreTab} />
		</div>
		{#if scoreTab}
			<aside class="side" class:open={anyPanel}>
				<div class="toggles" role="toolbar" aria-label="Panels">
					{#each panelList as p (p.id)}
						<button
							class="styled"
							aria-pressed={app.panel === p.id}
							onclick={() => (app.panel = app.panel === p.id ? null : p.id)}
						>
							{p.label}
						</button>
					{/each}
				</div>
				{#if anyPanel}
					<div class="panels">
						{#if app.render}
							{#key app.render.take.id + (app.render.replaceTake ?? '')}
								<RenderPanel />
							{/key}
						{/if}
						{#if app.panel === 'recording'}
							<RecordingPanel />
							<VelocityPanel />
						{:else if app.panel === 'tuning'}
							<TuningPanel />
						{:else if app.panel === 'mixer'}
							<MixerPanel />
						{/if}
					</div>
				{/if}
			</aside>
		{:else if app.tab === 'settings'}
			<div class="window"><SettingsWindow /></div>
		{:else if app.tab === 'record'}
			<div class="window"><RecordWindow /></div>
		{:else}
			<div class="synth window"><SynthWindow /></div>
		{/if}
	</main>
	<StatusBar />
</div>

{#if app.box}
	{#key app.box}
		<EntryBox />
	{/key}
{/if}

{#if app.help}<HelpBox />{/if}

<style>
	.parts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2xs);
		padding: var(--space-3xs) var(--space-s-l) 0;
		background: var(--surface);
		border-bottom: var(--hair) solid var(--orn-line);
		--ribbon-under: var(--surface);
	}
	.view {
		display: flex;
		gap: var(--space-3xs);
	}
	.view button {
		border-width: var(--hair);
	}
	.app {
		height: 100vh;
		display: grid;
		grid-template-rows: auto 1fr auto;
	}
	main {
		min-height: 0;
		position: relative;
	}
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-rows: minmax(0, 1fr);
	}
	.score {
		position: relative;
		min-width: 0;
		min-height: 0;
		/* Score sizing follows the container, so opening a panel rescales it (container query units). */
		container-type: inline-size;
	}
	/* A vine climbing each side gutter (design/VISUAL.md §0). Only on the score tabs, and only when the gutters really
	   exist: ScoreView widens them above about 1250px of score width. One static image per theme and side. Hidden with
	   the score (.behind) because visibility inherits. */
	.score::before,
	.score::after {
		content: '';
		position: absolute;
		bottom: 6px;
		width: 56px;
		height: min(66%, 400px);
		pointer-events: none;
		z-index: 1;
		opacity: 0.8;
		background: url('./assets/art/vine-l-light.svg') bottom center / contain no-repeat;
	}
	.score::before {
		left: 2px;
	}
	.score::after {
		right: 14px; /* clear of the scrollbar */
		background-image: url('./assets/art/vine-r-light.svg');
	}
	:global([data-theme='dark']) .score::before {
		background-image: url('./assets/art/vine-l-dark.svg');
	}
	:global([data-theme='dark']) .score::after {
		background-image: url('./assets/art/vine-r-dark.svg');
	}
	:global([data-theme='papyrus']) .score::before {
		background-image: url('./assets/art/vine-l-papyrus.svg');
	}
	:global([data-theme='papyrus']) .score::after {
		background-image: url('./assets/art/vine-r-papyrus.svg');
	}
	:global([data-theme='rosesmoke']) .score::before {
		background-image: url('./assets/art/vine-l-rosesmoke.svg');
	}
	:global([data-theme='rosesmoke']) .score::after {
		background-image: url('./assets/art/vine-r-rosesmoke.svg');
	}
	:global([data-theme='inkmoon']) .score::before {
		background-image: url('./assets/art/vine-l-inkmoon.svg');
	}
	:global([data-theme='inkmoon']) .score::after {
		background-image: url('./assets/art/vine-r-inkmoon.svg');
	}
	:global([data-theme='heathermist']) .score::before {
		background-image: url('./assets/art/vine-l-heathermist.svg');
	}
	:global([data-theme='heathermist']) .score::after {
		background-image: url('./assets/art/vine-r-heathermist.svg');
	}
	:global([data-theme='jade']) .score::before {
		background-image: url('./assets/art/vine-l-jade.svg');
	}
	:global([data-theme='jade']) .score::after {
		background-image: url('./assets/art/vine-r-jade.svg');
	}
	:global([data-theme='mossbrook']) .score::before {
		background-image: url('./assets/art/vine-l-mossbrook.svg');
	}
	:global([data-theme='mossbrook']) .score::after {
		background-image: url('./assets/art/vine-r-mossbrook.svg');
	}
	:global([data-theme='charcoal']) .score::before {
		background-image: url('./assets/art/vine-l-charcoal.svg');
	}
	:global([data-theme='charcoal']) .score::after {
		background-image: url('./assets/art/vine-r-charcoal.svg');
	}
	:global([data-theme='silverpoint']) .score::before {
		background-image: url('./assets/art/vine-l-silverpoint.svg');
	}
	:global([data-theme='silverpoint']) .score::after {
		background-image: url('./assets/art/vine-r-silverpoint.svg');
	}
	@container (max-width: 1250px) {
		.score::before,
		.score::after {
			display: none;
		}
	}
	.behind {
		visibility: hidden;
	}
	.window {
		position: absolute;
		inset: 0;
		overflow: auto;
		/* No background of its own: the page's (body's, with Heathermist's wash) shows through. The score behind is
		   hidden. */
	}
	.side {
		display: grid;
		grid-template-columns: auto auto;
		border-left: var(--hair) solid var(--orn-line);
		background: var(--surface);
		min-height: 0;
	}
	.toggles {
		display: flex;
		flex-direction: column;
		gap: var(--space-3xs);
		padding: var(--space-2xs) var(--space-3xs);
	}
	/* Side tabs: ribbons with a rounded tail and an ivy leaf above the name. */
	.toggles button {
		position: relative;
		writing-mode: vertical-rl;
		padding: 1.9em var(--space-3xs) var(--space-2xs);
		border: var(--hair) solid var(--orn-line);
		border-radius: 0 0 999px 999px;
	}
	.toggles button::before {
		content: '';
		position: absolute;
		top: 0.45em;
		left: 50%;
		width: 0.9em;
		height: 0.9em;
		translate: -50% 0;
		background: var(--orn);
		mask: url('./assets/art/ivy.svg') center / contain no-repeat;
	}
	.toggles button[aria-pressed='true']::before {
		background: var(--bg);
	}
	.panels {
		width: clamp(16rem, 24vw, 26rem);
		overflow: auto;
		padding: var(--space-s);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-l);
		align-content: start;
		border-left: var(--hair) solid var(--border);
	}
	.synth {
		overflow: hidden;
	}
</style>
