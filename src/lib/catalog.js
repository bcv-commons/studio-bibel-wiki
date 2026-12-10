// The bibles catalog (bcv-commons/bibles, cdn.bibel.wiki), read in the browser just in time:
// languages, a language's editions with their books and text route, and which of them have a
// bcv-commons alignment (static/data/alignments/<iso>.json, made from the release by npm run data).
import { byChapter } from './text.js';

export const CDN = 'https://cdn.bibel.wiki/';

const cache = new Map();

/** JSON of a URL, fetched once per page visit. A failure is not kept, so trying again fetches again
 *  (after a lost connection, say). */
export function getJson(url) {
	if (!cache.has(url)) {
		cache.set(url, fetch(url).then((r) => {
			if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
			return r.json();
		}).catch((e) => {
			cache.delete(url);
			throw e;
		}));
	}
	return cache.get(url);
}

/** Whether an error is a failed connection (fetch's TypeError), not an answer from a server */
// a failed fetch is a TypeError with the browser's own words (Chrome "Failed to fetch", Safari "Load failed",
// Firefox "NetworkError when …", Node "fetch failed"); any other TypeError is an error in the code, not the connection
const NET = /failed to fetch|load failed|networkerror|network error|fetch failed/i;
export const offline = (e) => (e instanceof TypeError && NET.test(e.message || ''))
	|| (typeof navigator !== 'undefined' && navigator.onLine === false);

// a file the catalog does not have counts as empty; a lost connection is an error, not "nothing there"
const orEmpty = (p, empty) => p.catch((e) => {
	if (offline(e)) throw e;
	return empty;
});
const langDir = (iso) => `${CDN}catalog/${iso[0]}/${iso}/`;

/** [{iso, name, own, draftOnly}] of the languages with an edition the site offers (languages.json) or a
 *  draft (drafts.json), by name; draftOnly: the catalog has nothing for it */
export async function languages() {
	const [isos, names, drafts] = await Promise.all([getJson('/data/languages.json'),
		orEmpty(getJson(`${CDN}dbt/_app/language-names.json`), { l: {} }), orEmpty(getJson('/data/drafts.json'), {})]);
	const draftNames = Object.fromEntries(Object.values(drafts).map((d) => [d.iso, [d.name, d.native]]));
	return [...new Set([...isos, ...Object.keys(draftNames)])].map((iso) => {
		const n = names.l[iso] || draftNames[iso];
		const [name, own] = Array.isArray(n) ? n : [n || iso, null];
		return { iso, name, own: own && own !== name ? own : null, draftOnly: !isos.includes(iso) };
	}).sort((a, b) => a.name.localeCompare(b.name));
}

/** A text route the site reads: helloAO by chapter, the CDN's own book USJ, or a DBT fileset
 *  (Sofria or plain verses, by chapter through the site's key proxy) */
export const readable = (r) => !!r && (r.route === 'helloao' || ((r.route === 'sofria' || r.route === 'usj') && !!r.path) || byChapter(r));

// --- Which editions are offered (the studio's choice, not song logic) -------------------------------
// A song set to a text is an adaptation of it, so:
//  1. no edition whose licence forbids derivatives (ND);
//  2. a DBT (Bible Brain) edition only where its licence is stated as Creative Commons or the public
//     domain, or for a book no edition from another source has, or, as an exception, for a book it has
//     aligned when no edition from another source has that book aligned.
// A DBT edition that states no licence is ND where the same text states ND under another source
// (sameTextND).
// The licence is the catalog's `license.spdx` (bibles, doc/catalog-books.md): SPDX ids where the source
// names the licence, null for a plain copyright. Several ids are alternatives (openbible) or an older and
// a newer notice (eBible); any one of them may be used, so an edition is ND only if every id is ND.
// Editions on the CDN that books.json does not list (eBible, CrossWire) have only their _meta.json
// licences, read as text by the same rule.
const ND = (t) => /no[\s-]?deriv/i.test(t) || /(^|[^a-z])(by-)?(nc-)?nd([^a-z]|$)/i.test(t) || /\bND\b/.test(t);
const FREE = /creative\s*commons|\bCC[\s-]?(BY|0)\b|public\s*domain|LicenseRef-PublicDomain/i;

/** 'nd' (no derivatives), 'free' (stated CC without ND, or public domain) or 'unknown' (a plain
 *  copyright, or nothing stated) */
function licenceKind(lic = {}) {
	let terms;
	if (Array.isArray(lic.spdx) || lic.spdx === null) terms = lic.spdx || [];
	else if (Array.isArray(lic.licenses)) terms = lic.licenses.map((l) => `${l.type || ''} ${l.url || ''}`);
	else terms = [Object.values(lic).filter((v) => typeof v === 'string').join(' ')];
	terms = terms.filter(Boolean);
	if (terms.length && terms.every(ND)) return 'nd';
	return terms.some((t) => FREE.test(t) && !ND(t)) ? 'free' : 'unknown';
}

/** id -> the testaments ('nt', 'ot') in which a DBT edition is ND through a copy: DBT's marks are a bare
 *  copyright, while the same text under another source (PKF, eBible through helloAO) often states
 *  CC BY-NC-ND. overlap.json clusters editions with the same text (by a few probe chapters); a DBT
 *  member without a licence of its own takes ND from a member that states it. Other sources keep their
 *  own licence: sources can disagree (openbible lists the BSB as CC BY-NC-ND), and a probe cluster can
 *  hold close but different translations. */
function sameTextND(entries, clusters) {
	const kind = (id) => licenceKind(entries[id]?.license);
	const out = new Map();
	for (const [key, list] of Object.entries(clusters)) {
		const t = key.split(':')[1].startsWith('o') ? 'ot' : 'nt';
		for (const c of list) {
			const ids = c.ids || [];
			if (!ids.some((id) => id[0] !== 'd' && kind(id) === 'nd')) continue;
			for (const id of ids.filter((id) => id[0] === 'd' && kind(id) === 'unknown')) {
				if (!out.has(id)) out.set(id, new Set());
				out.get(id).add(t);
			}
		}
	}
	return out;
}

const SPDX_NAME = { 'LicenseRef-PublicDomain': 'Public domain' };
const spdxName = (id) => SPDX_NAME[id] || id.replace(/^LicenseRef-/, '');

/** the licence as the song's notes give it. Where the catalog names it (license.spdx): the holder (PKF),
 *  the licences that allow songs, and where it is stated (spdxSource, the catalog's own override with the
 *  publisher's statement; else the source's link). Otherwise the source's own words: DBT's mark, or the
 *  link. */
function licenceLine(lic = {}) {
	const ids = (lic.spdx || []).filter((id) => !ND(id));
	if (ids.length) {
		const where = lic.spdxSource || lic.licenseUrl;
		return [lic.holder, ids.map(spdxName).join(' or ')].filter(Boolean).join(', ') + (where ? ` (${where})` : '');
	}
	if (lic.holder || lic.license) return [lic.holder, lic.license].filter(Boolean).join(', ');
	return lic.licenseUrl || lic.type || lic.mark || '';
}

/** rule 2 above, book by book; drops a DBT edition left with no book */
function dbtRule(list) {
	const other = (e) => e.id[0] !== 'd';
	const has = new Set(list.filter(other).flatMap((e) => e.books.map((b) => b.code)));
	const hasAligned = new Set(list.filter(other).flatMap((e) => e.books.filter((b) => b.aligned).map((b) => b.code)));
	return list.flatMap((e) => {
		if (other(e) || e.licenceKind === 'free') return [e];
		const books = e.books.filter((b) => !has.has(b.code) || (b.aligned && !hasAligned.has(b.code)));
		return books.length ? [{ ...e, books }] : [];
	});
}

/** The language's editions the site can read and offers: [{id, short, iso, name, licence, licenceKind,
 *  dir, books, route, base, alignment}], aligned ones first. books: [{code, name, testament,
 *  chapters|null, aligned}]. `alignments` is the site's /data/alignments/<iso>.json; npm run data passes
 *  it in, to list only the languages with something to offer. */
export async function editions(iso, alignments) {
	const [books, routes, aligned, overlap] = await Promise.all([
		orEmpty(getJson(langDir(iso) + 'books.json'), { entries: {} }),
		orEmpty(getJson(langDir(iso) + 'text-route.json'), { entries: {} }),
		alignments || orEmpty(getJson(`/data/alignments/${iso}.json`), {}),
		orEmpty(getJson(langDir(iso) + 'overlap.json'), { entries: {} })]);
	const ndIn = sameTextND(books.entries || {}, overlap.entries || {});
	const base = routes.base || CDN;
	const ids = new Set([...Object.keys(books.entries || {}),
		...Object.values(routes.entries || {}).flatMap((e) => Object.keys(e))]);
	const out = [];
	for (const id of ids) {
		const route = { ot: routes.entries?.[`${iso}:ot`]?.[id], nt: routes.entries?.[`${iso}:nt`]?.[id] };
		if (!readable(route.ot) && !readable(route.nt)) continue;
		let e = books.entries?.[id];
		let bookList;
		if (e) {
			bookList = (e.books || []).map((b) => ({ code: b.code, name: b.n || b.code, testament: b.t, chapters: b.c ?? null }));
		} else {
			// editions on the CDN (eBible, CrossWire) list their books in their _meta.json
			const path = (route.ot || route.nt).path;
			if (!path) continue; // a DBT edition that books.json does not list: its books are unknown
			const meta = await orEmpty(getJson(`${base}${path}_meta.json`), null);
			if (!meta) continue;
			e = { n: meta.name, license: { licenseUrl: (meta.licenses || []).map((l) => l.type || l.url).filter(Boolean).join(', '), licenses: meta.licenses || [] }, dir: meta.direction };
			bookList = (meta.books || []).map((code) => ({ code, name: code, testament: null, chapters: null }));
		}
		const kind = licenceKind(e.license);
		if (kind === 'nd') continue;
		const ndHere = ndIn.get(id); // DBT: testaments where its text is ND under another source
		const al = aligned[id] || (e.collection && aligned[`p:${e.collection}`]) || null; // PKF: by collection
		bookList = bookList.map((b) => ({ ...b, testament: b.testament || (NT.has(b.code) ? 'nt' : 'ot') }))
			.filter((b) => readable(route[b.testament]) && !ndHere?.has(b.testament))
			.map((b) => ({ ...b, aligned: !!al && al.books.includes(b.code) }));
		if (!bookList.length) continue;
		out.push({
			id, short: id.slice(id.indexOf(':') + 1), iso, name: e.n || id,
			licence: licenceLine(e.license), licenceKind: kind, dir: e.dir || 'ltr',
			books: bookList.sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code)),
			route, base, alignment: al
		});
	}
	return dbtRule(out).sort((a, b) => (!!b.alignment - !!a.alignment) || a.name.localeCompare(b.name));
}

export const ORDER = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
	+ 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH '
	+ '1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV').split(' ');
const NT = new Set(ORDER.slice(ORDER.indexOf('MAT')));
