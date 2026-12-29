<script lang="ts">
	/**
	 * A rotary knob. Drag up/down (Shift for fine), scroll, arrow keys; double-click resets.
	 * Works on a 0–1 knob position, so any scale (log time, log frequency, integers) maps through toPos/fromPos.
	 */
	let {
		value,
		label,
		toPos = (v: number) => v,
		fromPos = (p: number) => p,
		format = (v: number) => String(Math.round(v * 100)) + '%',
		onchange,
		reset,
		bipolar = false,
		disabled = false,
		size = 'm',
		title = ''
	}: {
		value: number;
		label: string;
		toPos?: (v: number) => number;
		fromPos?: (p: number) => number;
		format?: (v: number) => string;
		onchange: (v: number) => void;
		reset?: number;
		bipolar?: boolean;
		disabled?: boolean;
		size?: 's' | 'm';
		title?: string;
	} = $props();

	const SWEEP = 270;
	const START = 135; // degrees, clockwise from 3 o'clock
	let drag: { y: number; pos: number } | null = null;
	const pos = $derived(Math.min(1, Math.max(0, toPos(value))));

	function set(p: number) {
		const v = fromPos(Math.min(1, Math.max(0, p)));
		if (v !== value) onchange(v);
	}

	function point(deg: number, r: number) {
		const a = (deg * Math.PI) / 180;
		return `${(20 + r * Math.cos(a)).toFixed(2)} ${(20 + r * Math.sin(a)).toFixed(2)}`;
	}
	function arc(from: number, to: number, r: number) {
		if (Math.abs(to - from) < 0.01) return '';
		const a0 = START + from * SWEEP;
		const a1 = START + to * SWEEP;
		const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
		const sweep = a1 > a0 ? 1 : 0;
		return `M ${point(a0, r)} A ${r} ${r} 0 ${large} ${sweep} ${point(a1, r)}`;
	}

	function down(e: PointerEvent) {
		if (disabled || e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		(e.currentTarget as HTMLElement).focus();
		drag = { y: e.clientY, pos };
		e.preventDefault();
	}
	function move(e: PointerEvent) {
		if (!drag) return;
		const dy = drag.y - e.clientY;
		drag.pos += dy / (e.shiftKey ? 1000 : 180);
		drag.y = e.clientY;
		set(drag.pos);
	}
	function up() {
		drag = null;
	}
	function wheel(e: WheelEvent) {
		if (disabled) return;
		e.preventDefault();
		set(pos + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.002 : 0.01));
	}
	function key(e: KeyboardEvent) {
		const step = e.shiftKey ? 0.002 : 0.01;
		const d = {
			ArrowUp: step,
			ArrowRight: step,
			ArrowDown: -step,
			ArrowLeft: -step,
			PageUp: 0.1,
			PageDown: -0.1
		}[e.key];
		if (d === undefined) {
			if (e.key === 'Home') set(0);
			else if (e.key === 'End') set(1);
			else return;
		} else set(pos + d);
		e.preventDefault();
		e.stopPropagation();
	}
</script>

<div class="knob {size}" class:disabled title={title || label}>
	<div
		class="dial"
		role="slider"
		tabindex={disabled ? -1 : 0}
		aria-label={label}
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuenow={Math.round(pos * 100)}
		aria-valuetext={format(value)}
		aria-disabled={disabled}
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onwheel={wheel}
		onkeydown={key}
		ondblclick={() => reset !== undefined && !disabled && onchange(reset)}
	>
		<svg viewBox="0 0 40 40" aria-hidden="true">
			<path class="track" d={arc(0, 1, 16)} />
			<path
				class="value"
				d={bipolar ? arc(Math.min(0.5, pos), Math.max(0.5, pos), 16) : arc(0, pos, 16)}
			/>
			<circle class="cap" cx="20" cy="20" r="11" />
			<line
				class="pointer"
				x1="20"
				y1="20"
				x2={point(START + pos * SWEEP, 10).split(' ')[0]}
				y2={point(START + pos * SWEEP, 10).split(' ')[1]}
			/>
		</svg>
	</div>
	<span class="label">{label}</span>
	<span class="readout">{format(value)}</span>
</div>

<style>
	.knob {
		display: grid;
		justify-items: center;
		gap: 0;
		min-width: 4.2em;
		user-select: none;
	}
	.dial {
		width: 2.8em;
		height: 2.8em;
		cursor: ns-resize;
		touch-action: none;
		border-radius: 50%;
	}
	.s .dial {
		width: 2.2em;
		height: 2.2em;
	}
	.disabled {
		opacity: 0.4;
	}
	.disabled .dial {
		cursor: default;
	}
	svg {
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.track {
		fill: none;
		stroke: var(--knob-track);
		stroke-width: 3.5;
		stroke-linecap: round;
	}
	.value {
		fill: none;
		stroke: var(--glow);
		stroke-width: 3.5;
		stroke-linecap: round;
		filter: drop-shadow(
			0 0 2px color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent)
		);
	}
	.cap {
		fill: var(--knob-cap);
		stroke: var(--knob-track);
		stroke-width: 1;
	}
	.pointer {
		stroke: var(--text);
		stroke-width: 2;
		stroke-linecap: round;
	}
	.label {
		font-size: 0.85em;
		color: var(--text-mute);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.readout {
		font-size: 0.85em;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
</style>
