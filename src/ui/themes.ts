/**
 * The colour themes, in the order Settings shows them. Each is a data-theme value whose variables live in
 * src/styles/global.css. A dark theme has dark Synth Engine screens with glowing traces and neon instrument colours.
 */
export const THEMES = [
	{ id: 'light', label: 'Light', dark: false },
	{ id: 'dark', label: 'Dark (night)', dark: true },
	{ id: 'jade', label: 'Jade Pavilion', dark: false },
	{ id: 'heathermist', label: 'Heathermist', dark: false },
	{ id: 'mossbrook', label: 'Mossbrook', dark: false },
	{ id: 'inkmoon', label: 'Ink Moon', dark: true },
	{ id: 'rosesmoke', label: 'Rosesmoke', dark: true },
	{ id: 'papyrus', label: 'Papyrus', dark: false },
	{ id: 'charcoal', label: 'Charcoal', dark: true },
	{ id: 'silverpoint', label: 'Silverpoint', dark: false }
] as const;

export type Theme = (typeof THEMES)[number]['id'];
