// Texts that come with their own alignment, read a chapter at a time like DBT; the alignment is handed
// to the library as a full-alignments layer of its own.
//
// Drafts (drafts.json, static/data/drafts.json): the Tanakh drafts of github.com/global-tanakh, CC0,
// one repository per language, shown as one more edition of their language (id t:<repository>).
// The chapters are read live from the repository (raw.githubusercontent.com), FORMAT.md there:
//   <BOOK>/<BOOK>_<CCC>.md     front matter, "# title", "## heading" lines, one verse a line:
//                              "chapter:verse<TAB>text"
//   <BOOK>/<BOOK>_<CCC>.align  as below; "# text" is the SHA-256 of the .md's verse lines as
//                              "chapter:verse:text", in order, joined by newlines
//
// Texts entered by hand: import/<project>/<book><ccc>.txt and .align, served by the local dev server
// only (scripts/import-texts.mjs), shown as an edition of their own.
//   .txt    make-tanakh's prose draft: !!<meta>!! lines, ===title===, ==heading==, v<n> verse
//           markers, //1 //2 poetry lines, a blank line between paragraphs, {X: …} inline notes
//   .align  make-tanakh's scripts/full_align.py working file: "# text <hash>", then per verse
//           <verse>\t<main string>\t<fn string>\t<profile>, ordinals into the source words (sourceWords)
import { sourceWords } from 'bible-song-builder';
import { ORDER } from './catalog.js';

const NT = new Set(ORDER.slice(ORDER.indexOf('MAT')));
const ISO = 'bar'; // Bavarian, the ISO 639-3 group of Viennese; the library has no settings for it, so defaults

const get = (url, opts = { cache: 'no-store' }) => fetch(url, opts).then((r) => {
	if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
	return r.text();
});
const file = (project, book, c, ext) => `/import/${project}/${book.toLowerCase()}${String(c).padStart(3, '0')}.${ext}`;
const draftFile = (route, book, c, ext) =>
	`https://raw.githubusercontent.com/${route.repo}/${route.branch}/${book}/${book}_${String(c).padStart(3, '0')}.${ext}`;

let draftList = null;
/** The drafts of a language as editions (the shape catalog.editions gives); [] when it has none */
export async function drafts(iso) {
	draftList ??= fetch('/data/drafts.json').then((r) => (r.ok ? r.json() : {})).catch((e) => { draftList = null; throw e; });
	return Object.entries(await draftList).filter(([, d]) => d.iso === iso).map(([id, d]) => {
		const short = id.slice(2);
		const route = { route: 'draft', repo: d.repo, branch: d.branch };
		const books = d.books.map((b) => ({
			code: b.code, name: b.name, testament: NT.has(b.code) ? 'nt' : 'ot',
			chapters: Math.max(...b.chapters), chapterList: b.chapters, aligned: true
		}));
		return {
			id, short, iso, languageName: d.name, imported: true, draft: { repo: d.repo, branch: d.branch, review: d.review, word: d.draftWord },
			name: `${d.native}, Tanakh draft${d.draftWord ? ` (${d.draftWord})` : ''}`,
			licence: `CC0-1.0, a draft not yet reviewed (https://github.com/${d.repo})`, licenceKind: 'free',
			dir: 'ltr', books, route: { ot: route, nt: route }, base: '',
			alignment: { full_layer: `draft-${short}`, compact_edition: null, verse_map: '_versification_eng.json', books: books.map((b) => b.code) }
		};
	});
}

/** The projects in import/ with aligned chapters: [{id, books: {MAT: [5, 8]}}]. Only on the local dev
 *  server (vite dev, also under netlify dev): a built site, on Netlify or in vite preview, never asks. */
export async function projects() {
	if (!import.meta.env.DEV) return [];
	try {
		const res = await fetch('/import/index.json', { cache: 'no-store' });
		if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return [];
		return (await res.json()).projects || [];
	} catch {
		return [];
	}
}

/** A project as an edition (the shape catalog.editions gives) */
export async function edition(project) {
	const books = [];
	let meta = {};
	for (const [code, list] of Object.entries(project.books).sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))) {
		const d = draft(await get(file(project.id, code, list[0], 'txt')));
		if (!books.length) meta = d.meta;
		books.push({ code, name: d.bookName || code, testament: NT.has(code) ? 'nt' : 'ot', chapters: Math.max(...list), chapterList: list, aligned: true });
	}
	const route = { route: 'import', project: project.id };
	return {
		id: `import:${project.id}`, short: project.id, iso: ISO, imported: true,
		name: `${project.id}, entered by hand`,
		licence: [meta.Status, meta.Translation?.replace(/\s*\([^)]*\.txt\)/g, '')].filter(Boolean).join('; ') || 'entered by hand',
		dir: 'ltr', books, route: { ot: route, nt: route }, base: '', meta,
		alignment: { full_layer: `import-${project.id}`, compact_edition: null, verse_map: '_versification_eng.json', books: books.map((b) => b.code) }
	};
}

// make-tanakh's bridge_align.MARK and full_align.NOTE (Python's \w is Unicode)
const MARK = /(?<![\p{L}\p{N}_>.])v(\d+)(?=\s)/u;
const NOTE = /\{[A-Z]:[\s\S]*?\}/g;
const POETRY = /^\/\/(\d*)\s+/;

/** The draft: {meta, bookName, chapterTitle, verses: [[v, raw]] (bridge_align.draft_verses, kept
 *  exact for the text hash), and the layout: paragraphStarts, headingBefore, poetryVerses (verse numbers)} */
function draft(text) {
	const meta = {};
	let title = null;
	const body = [];
	for (const l of text.split(/\r\n|\n|\r/)) {
		const m = /^!!<([^:>]+):\s*(.*?)>!!\s*$/.exec(l);
		if (l.startsWith('!!<')) {
			if (m) meta[m[1].trim()] = m[2];
		} else if (/^===.*===\s*$/.test(l) && title === null) title = l.trim().replace(/^=+|=+$/g, '');
		else body.push(l);
	}
	const stream = [];
	let buf = [];
	const flush = () => { if (buf.length) stream.push(['t', buf.join(' ')]); buf = []; };
	for (const l of body) {
		if (/^==.*==\s*$/.test(l)) { flush(); stream.push(['h', l.trim()]); }
		else if (l.trim()) buf.push(l.trim());
		else flush();
	}
	flush();
	const verses = [], paragraphStarts = [], headingBefore = [], poetryVerses = [];
	let pending = false;
	for (const [kind, t] of stream) {
		if (kind === 'h') { pending = true; continue; }
		const parts = t.split(new RegExp(MARK.source, 'gu'));
		const poetry = POETRY.test(t);
		const lead = parts[0].replace(POETRY, '').trim();
		if (parts[0].trim() && verses.length) verses[verses.length - 1][1] += ' ' + parts[0].trim();
		if (poetry && lead && verses.length) poetryVerses.push(verses[verses.length - 1][0]);
		for (let i = 1; i < parts.length - 1; i += 2) {
			const v = parseInt(parts[i], 10);
			if (i === 1 && !lead) {
				if (!poetry) paragraphStarts.push(v);
				if (pending) headingBefore.push(v);
			}
			if (poetry) poetryVerses.push(v);
			verses.push([v, `v${parts[i]} ` + parts[i + 1].trim()]);
			pending = false;
		}
	}
	return { meta, chapterTitle: title, bookName: title ? title.split(',')[0].trim() : null, verses, paragraphStarts, headingBefore, poetryVerses };
}

// full_align.verse_text: no verse marker, no inline notes, single spaces
const hashText = (raw) => raw.trim().replace(/^v\d+\s+/, '').replace(NOTE, ' ').replace(/\s+/g, ' ').trim();
// the sung text: also without the poetry marks
const singText = (raw) => hashText(raw).replace(/(^|\s)\/\/\d*(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();

const sha256 = async (text) => {
	const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** full_align.text_hash: sha256 of the "c:v:text" lines, sorted */
function textHash(c, verses) {
	return sha256(verses.map(([v, raw]) => [v, hashText(raw)]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
		.map(([v, t]) => `${c}:${v}:${t}`).join('\n'));
}

/** A draft's .md: {bookName, verses: [[v, text]], headingBefore: [v], hashed: the "c:v:text" lines the
 *  .align's "# text" is the hash of} */
function draftMd(md) {
	const rows = md.split(/\r\n|\n|\r/);
	let i = 0;
	if (rows[0]?.trim() === '---') { for (i = 1; i < rows.length && rows[i].trim() !== '---'; i++); i++; }
	let title = null, pending = false;
	const verses = [], headingBefore = [], hashed = [];
	for (; i < rows.length; i++) {
		const row = rows[i];
		if (row.startsWith('## ')) pending = true;
		else if (row.startsWith('# ')) title ??= row.slice(2).trim();
		else {
			const m = /^(\d+:(\d+)[a-z]?)\t(.*)$/.exec(row);
			if (!m) continue;
			hashed.push(row.replace('\t', ':'));
			const v = parseInt(m[2], 10);
			if (verses.length && verses[verses.length - 1][0] === v) verses[verses.length - 1][1] += ' ' + m[3].trim(); // 3a, 3b
			else verses.push([v, m[3].trim()]);
			if (pending) headingBefore.push(v);
			pending = false;
		}
	}
	const bookName = title ? (title.includes(',') ? title.replace(/,[^,]*$/, '') : title.replace(/\s+\d+\s*$/, '')).trim() : null;
	return { bookName, verses, headingBefore, hashed: hashed.join('\n') };
}

// the sung text of a draft verse: >>…<< (Danish typing of »…«) as the quotation marks they stand for
const draftSing = (t) => t.replace(/>>/g, '»').replace(/<</g, '«').replace(/\s+/g, ' ').trim();

/** The .align's rows: {hash, rows: Map verse -> [main, fn]} */
function alignRows(align) {
	let hash = null;
	const rows = new Map();
	for (const l of align.split(/\r\n|\n|\r/)) {
		if (l.startsWith('# text ')) hash = l.slice(7).trim();
		else if (l && !l.startsWith('#')) {
			const [v, main = '', fn = ''] = l.split('\t');
			rows.set(parseInt(v, 10), [main, fn]);
		}
	}
	return { hash, rows };
}

const chapters = new Map();

/** One chapter: {input (for bookText), rows: Map verse -> [main, fn], fresh (the alignment was made
 *  from this text)} */
function chapter(edition, book, c) {
	const key = `${edition.id}|${book}|${c}`;
	if (!chapters.has(key)) {
		chapters.set(key, (async () => {
			const k = (v) => `${c}:${v}`;
			const route = edition.route.ot;
			if (route.route === 'draft') {
				const [md, align] = await Promise.all([get(draftFile(route, book, c, 'md'), {}), get(draftFile(route, book, c, 'align'), {})]);
				const d = draftMd(md);
				const { hash, rows } = alignRows(align);
				const starts = d.headingBefore.map(k);
				const input = {
					verses: Object.fromEntries(d.verses.map(([v, t]) => [k(v), draftSing(t)]).filter(([, t]) => t)),
					paragraphStarts: starts, headingBefore: starts, poetryVerses: [], name: d.bookName || book
				};
				return { input, rows, fresh: hash !== null && hash === await sha256(d.hashed) };
			}
			const project = edition.short;
			const [txt, align] = await Promise.all([get(file(project, book, c, 'txt')), get(file(project, book, c, 'align'))]);
			const d = draft(txt);
			const { hash, rows } = alignRows(align);
			const input = {
				verses: Object.fromEntries(d.verses.map(([v, raw]) => [k(v), singText(raw)]).filter(([, t]) => t)),
				paragraphStarts: d.paragraphStarts.map(k), headingBefore: d.headingBefore.map(k), poetryVerses: d.poetryVerses.map(k),
				name: d.bookName || book
			};
			return { input, rows, fresh: hash !== null && hash === await textHash(c, d.verses) };
		})().catch((e) => { chapters.delete(key); throw e; }));
	}
	return chapters.get(key);
}

/** bookText's input for one chapter */
export const chapterText = async (edition, book, c) => (await chapter(edition, book.code, c)).input;

/** The library's files, with this edition's alignment as a full-alignments layer: the main strings
 *  parallel to the source words of the book (the library's sourceWords, from part-alignments' index
 *  _index/<BOOK>.json), and {fn} in the .meta.json. Only chapters whose text
 *  still matches their alignment are given; stale(book) names the others. */
export function withAlignment(files, edition) {
	const layer = edition.alignment.full_layer;
	const built = new Map();
	// a draft: only the chapters the page has read (the song's and its neighbours'), not the whole book
	// from GitHub; a text entered by hand: all its chapters
	const wanted = (code, book) => (edition.draft
		? [...chapters.keys()].filter((k) => k.startsWith(`${edition.id}|${code}|`)).map((k) => Number(k.split('|')[2])).sort((a, b) => a - b)
		: book?.chapterList || []);
	const build = (code) => {
		const list = wanted(code, edition.books.find((b) => b.code === code));
		const key = `${code}|${list.join(',')}`;
		if (!built.has(key)) {
			built.set(key, (async () => {
				const { lexemes } = await sourceWords(files, code);
				const got = await Promise.all(list.map(async (c) => [c, await chapter(edition, code, c)]));
				const fresh = new Map(got.filter(([, x]) => x.fresh));
				const pick = (i) => Object.keys(lexemes).map((ref) => {
					const m = /^\S+ (\d+):(\d+)$/.exec(ref);
					const ch = m && fresh.get(parseInt(m[1], 10));
					return (ch && ch.rows.get(parseInt(m[2], 10))?.[i]) || '';
				});
				return { main: pick(0), fn: pick(1), stale: got.filter(([, x]) => !x.fresh).map(([c]) => c) };
			})().catch((e) => { built.delete(key); throw e; }));
		}
		return built.get(key);
	};
	const own = new RegExp(`/${layer}/([0-9A-Z]{3})_[0-9a-f]+(\\.meta)?\\.json$`);
	return {
		text: files.text,
		json: async (ds, path) => {
			const m = ds === 'full-alignments-manual' ? own.exec(path) : null;
			if (!m) return files.json(ds, path);
			const b = await build(m[1]);
			return m[2] ? { fn: b.fn } : b.main;
		},
		stale: async (code) => (await build(code)).stale
	};
}
