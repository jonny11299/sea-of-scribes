/**
 * A minimal XML reader and writer for our own formats (score.xml, take files).
 * Elements, attributes, comments, declarations and self-closing tags. Text content is ignored.
 * No dependency on DOMParser, so the engine runs in Node (tests) and the browser alike.
 */
export interface XmlNode {
	name: string;
	attrs: Record<string, string>;
	children: XmlNode[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
		if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
		return ENTITIES[e] ?? m;
	});
}

export function escapeAttr(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function parseXml(text: string): XmlNode {
	let i = 0;
	const root: XmlNode = { name: '#root', attrs: {}, children: [] };
	const stack: XmlNode[] = [root];
	const err = (msg: string): never => {
		const line = text.slice(0, i).split('\n').length;
		throw new Error(`XML error on line ${line}: ${msg}`);
	};
	while (i < text.length) {
		const lt = text.indexOf('<', i);
		if (lt < 0) break;
		i = lt;
		if (text.startsWith('<!--', i)) {
			const end = text.indexOf('-->', i);
			if (end < 0) err('unclosed comment');
			i = end + 3;
			continue;
		}
		if (text.startsWith('<?', i) || text.startsWith('<!', i)) {
			const end = text.indexOf('>', i);
			if (end < 0) err('unclosed declaration');
			i = end + 1;
			continue;
		}
		if (text.startsWith('</', i)) {
			const end = text.indexOf('>', i);
			if (end < 0) err('unclosed end tag');
			const name = text.slice(i + 2, end).trim();
			const top = stack.pop();
			if (!top || top.name !== name) err(`expected </${top?.name}>, found </${name}>`);
			i = end + 1;
			continue;
		}
		// Start tag
		i++;
		const nameMatch = /^[A-Za-z_][\w.:-]*/.exec(text.slice(i));
		if (!nameMatch) err('bad tag name');
		const node: XmlNode = { name: nameMatch![0], attrs: {}, children: [] };
		i += nameMatch![0].length;
		const attrRe = /\s*([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/y;
		for (;;) {
			attrRe.lastIndex = i;
			const am = attrRe.exec(text);
			if (!am) break;
			node.attrs[am[1]] = decode(am[3] ?? am[4] ?? '');
			i = attrRe.lastIndex;
		}
		while (/\s/.test(text[i] ?? '')) i++;
		stack[stack.length - 1].children.push(node);
		if (text.startsWith('/>', i)) {
			i += 2;
		} else if (text[i] === '>') {
			i++;
			stack.push(node);
		} else err(`unexpected "${text[i] ?? 'end of file'}" in <${node.name}>`);
	}
	if (stack.length !== 1) err(`unclosed <${stack[stack.length - 1].name}>`);
	const elements = root.children;
	if (elements.length !== 1) err('expected exactly one root element');
	return elements[0];
}

/** Serializes with two-space indentation; attribute order follows insertion order. */
export function writeXml(node: XmlNode, indent = ''): string {
	const attrs = Object.entries(node.attrs)
		.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
		.join('');
	if (!node.children.length) return `${indent}<${node.name}${attrs}/>`;
	const inner = node.children.map((c) => writeXml(c, indent + '  ')).join('\n');
	return `${indent}<${node.name}${attrs}>\n${inner}\n${indent}</${node.name}>`;
}

export function el(name: string, attrs: Record<string, string | number | boolean | undefined> = {}, children: XmlNode[] = []): XmlNode {
	const a: Record<string, string> = {};
	for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) a[k] = String(v);
	return { name, attrs: a, children };
}
