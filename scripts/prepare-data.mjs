#!/usr/bin/env node
// static/data/ for the site, from one bible-song-builder release (npm run data; part of dev and build).
//
//   config.json             the release's client config (config/ of bible-song-builder, its pins)
//   plan/<BOOK>/*.json      the release's song plans (plans.zip)
//   alignments/<iso>.json   catalog edition id -> its bcv-commons alignment: edition folder
//                           (compact_edition, the library's name for it), index, verse map, books, full
//                           layer, from part-alignments manifest.json at the pinned revision
//   languages.json          the languages that have an aligned edition the site can read and that offer
//                           at least one edition under the studio's licence rule (src/lib/catalog.js,
//                           run here against the catalog on cdn.bibel.wiki)
//   version.json            which release and which manifest
//   drafts.json             the draft texts of drafts.json: their books and chapters (scripts/drafts.mjs),
//                           made again on every run, also when the release is already in place
//
// The release is the tag of the bible-song-builder dependency in package.json
// (github:bcv-commons/bible-song-builder#vX.Y.Z), so the library and its data always agree.
// SONG_DATA_DIR=<folder with config.json and plans.zip> uses those files instead of downloading
// the release (for trying a release before it is published).
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { editions as offered } from '../src/lib/catalog.js';
import { drafts } from './drafts.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'static', 'data');
const REPO = 'bcv-commons/bible-song-builder';

// part-alignments manifest source.provider -> the catalog's edition id prefix. A PKF edition (provider cdn.bibel.wiki) is
// keyed by its collection (p:aau_C01), the catalog's books.json `collection`, since its catalog id
// (p:AAUPKF) is not in the manifest.
const PREFIX = {
	'cdn.bibel.wiki': 'p',
	'bible.helloao.org': 'h',
	'4.dbt.io (Digital Bible Platform / Bible Brain)': 'd',
	'cdn.bibel.wiki/openbible': 'o',
	'cdn.bibel.wiki/ebible': 'e',
	'eBible.org': 'e',
	'cdn.bibel.wiki/crosswire': 'c'
};
// the providers whose text the site reads: helloAO, the CDN's own USJ, and DBT (through the site's
// key proxy, netlify/functions/dbt.mjs)
const READABLE = new Set(['h', 'o', 'e', 'c', 'd']);

async function release() {
	const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
	const spec = (pkg.dependencies || {})['bible-song-builder'] || '';
	const tag = spec.split('#')[1];
	if (!tag) throw new Error(`package.json: bible-song-builder must be pinned to a tag (github:${REPO}#vX.Y.Z), not "${spec}"`);
	return tag;
}

/** A URL's bytes; a failed connection or a server error is tried again (3 tries), as Hugging Face's
 *  CDN at times does not answer */
async function get(url) {
	for (let attempt = 1; ; attempt++) {
		try {
			const r = await fetch(url);
			if (!r.ok && (r.status < 500 || attempt === 3)) throw Object.assign(new Error(`${url}: HTTP ${r.status}`), { final: true });
			if (r.ok) return new Uint8Array(await r.arrayBuffer());
		} catch (e) {
			if (e.final || attempt === 3) throw e;
		}
		await new Promise((r) => setTimeout(r, 3000 * attempt));
	}
}

async function main() {
	const tag = process.env.SONG_DATA_DIR ? 'local' : await release();
	const stamp = join(OUT, 'version.json');
	if (tag !== 'local' && existsSync(stamp) && JSON.parse(await readFile(stamp, 'utf8')).release === tag) {
		console.log(`static/data: release ${tag} already in place`);
		await drafts(ROOT, OUT);
		return;
	}
	let config, plans;
	if (process.env.SONG_DATA_DIR) {
		config = await readFile(join(process.env.SONG_DATA_DIR, 'config.json'));
		plans = await readFile(join(process.env.SONG_DATA_DIR, 'plans.zip'));
	} else {
		const base = `https://github.com/${REPO}/releases/download/${tag}`;
		config = await get(`${base}/config.json`);
		plans = await get(`${base}/plans.zip`);
	}
	const draftList = join(OUT, 'drafts.json');
	const keptDrafts = existsSync(draftList) ? await readFile(draftList) : null; // drafts.mjs falls back on it
	await rm(OUT, { recursive: true, force: true });
	await mkdir(OUT, { recursive: true });
	if (keptDrafts) await writeFile(draftList, keptDrafts);
	await writeFile(join(OUT, 'config.json'), config);
	let n = 0;
	for (const [path, bytes] of Object.entries(unzipSync(new Uint8Array(plans)))) {
		if (!path.startsWith('plan/') || path.endsWith('/')) continue;
		await mkdir(dirname(join(OUT, path)), { recursive: true });
		await writeFile(join(OUT, path), bytes);
		n++;
	}

	const cfg = JSON.parse(new TextDecoder().decode(config));
	const pin = cfg.pins.huggingface['part-alignments'];
	if (!pin) throw new Error(`release ${tag}: no part-alignments pin in config.json (bible-song-builder 0.5.0 or later is needed)`);
	const manifest = JSON.parse(new TextDecoder().decode(
		await get(`https://huggingface.co/datasets/${pin.repo}/resolve/${pin.revision}/manifest.json`)));
	// full alignment layers bible-song-builder pins (the BSB's), by compact edition
	const full = {};
	for (const e of Object.values(cfg.pins.editions)) if (e.full_layer && e.compact_edition) full[e.compact_edition] = e.full_layer;

	await mkdir(join(OUT, 'alignments'), { recursive: true });
	const languages = [];
	const index = {};
	let editions = 0;
	for (const [iso, lang] of Object.entries(manifest.languages)) {
		const out = {};
		for (const [ed, e] of Object.entries(lang.editions)) {
			const p = PREFIX[e.source?.provider];
			if (!p || !e.source.edition) continue;
			// aligned to other source words than the song plans (a New Testament aligned to a Hebrew NT,
			// index other than _index): the library cannot use it, so it is not offered as aligned
			if (e.index && e.index !== '_index') continue;
			out[`${p}:${e.source.edition}`] = {
				compact_edition: ed, verse_map: e.verse_map,
				books: Array.isArray(e.books) ? e.books : Object.keys(e.books || {}), // {BOOK: file}, or a list (grain "word")
				...(e.index ? { index: e.index } : {}),
				...(full[ed] ? { full_layer: full[ed] } : {})
			};
		}
		if (!Object.keys(out).length) continue;
		await writeFile(join(OUT, 'alignments', `${iso}.json`), JSON.stringify(out));
		editions += Object.keys(out).length;
		index[iso] = out;
		if (Object.keys(out).some((id) => READABLE.has(id[0]))) languages.push(iso);
	}
	const kept = await withEditions(languages, index);
	await writeFile(join(OUT, 'languages.json'), JSON.stringify(kept.sort()));
	await drafts(ROOT, OUT);
	await writeFile(stamp, JSON.stringify({ release: tag, 'part-alignments': pin.revision }, null, 1));
	console.log(`static/data: release ${tag}, ${n} plan files, ${editions} aligned editions, ${kept.length} languages`
		+ ` (${languages.length - kept.length} left out: no edition whose licence allows songs)`);
}

/** The languages for which the page would offer an edition (catalog.editions, the same code the page
 *  runs). A language the catalog could not be read for is kept, so a network hiccup does not drop it. */
async function withEditions(isos, index) {
	const keep = new Set();
	const failed = [];
	let i = 0;
	async function worker() {
		while (i < isos.length) {
			const iso = isos[i++];
			for (let attempt = 1; ; attempt++) {
				try {
					if ((await offered(iso, index[iso])).length) keep.add(iso);
					break;
				} catch (e) {
					if (attempt < 3) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; } // a failed fetch is not cached
					failed.push(`${iso}: ${e.cause?.code || e.message}`);
					keep.add(iso);
					break;
				}
			}
		}
	}
	await Promise.all(Array.from({ length: 8 }, worker));
	if (failed.length) {
		console.warn(`static/data: the catalog could not be read for ${failed.length} languages; they are kept (${failed.slice(0, 3).join('; ')})`);
	}
	return isos.filter((iso) => keep.has(iso));
}

await main();
