/** The loading screen written into index.html: shown from the first paint until the score first draws. */

declare global {
	interface Window {
		sosBoot?: number;
	}
}

/** Takes the loading screen away. Safe to call more than once. */
export function bootDone() {
	clearInterval(window.sosBoot);
	document.getElementById('boot')?.remove();
}
