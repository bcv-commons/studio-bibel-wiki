// The studio's own genres for the Style line, and the lead voice: the user picks a genre (or types their own),
// and it takes the place of the book's genre between "sung in <language>" and the chapter's mood words, which stay
// the library's. Each is plain text for Suno (in English, which Suno reads best), editable once picked. The
// choices, and the last chapter opened, are kept in the browser (localStorage), not in the address. A "<n> BPM"
// is changed by the chapter's tempo, as the library changes the book's (song.js atTempo). No words that make
// Suno whisper (soft, intimate, sparse, storytelling: bible-song-builder 0.5.6).

/** [label, genre text], for every language */
export const GENRES = [
	['Folk ballad', 'acoustic folk ballad, 90 BPM, fingerpicked guitar, strings'],
	['Hymn', 'hymn, 72 BPM, piano and warm choir pads'],
	['Choir', 'choral, 76 BPM, mixed choir, rich harmonies, organ'],
	["Children's choir", "children's choir, 100 BPM, bright piano, simple joyful melody"],
	['Choir of angels', 'angelic choir, 64 BPM, soaring sopranos, harp, strings, cathedral reverb'],
	['Gregorian chant', 'gregorian chant, monophonic male choir, free rhythm, cathedral reverb'],
	['Praise', 'contemporary worship, 72 BPM, piano, ambient pads, building drums, congregational'],
	['Gospel', 'gospel, 84 BPM, Hammond organ, piano, hand claps'],
	['Soul / R&B', 'soul, 84 BPM, Rhodes piano, warm bass, backing vocals'],
	['Pop', 'modern pop, 104 BPM, synths, punchy drums'],
	['Country', 'country, 92 BPM, acoustic guitar, pedal steel, fiddle'],
	['Jazz ballad', 'smooth jazz ballad, 76 BPM, piano trio, upright bass, brushed drums'],
	['Lullaby', 'gentle lullaby, 66 BPM, music box, soft strings'],
	['Opera', 'dramatic operatic, 80 BPM, full orchestra, soaring vocals'],
	['Barbershop', 'barbershop quartet, close four-part harmony, a cappella'],
	['Hard rock', 'hard rock, 128 BPM, distorted guitars, driving drums'],
	['Hip-hop', 'hip-hop, 90 BPM, boom bap drums, spoken flow'],
	['Reggae', 'reggae, 76 BPM, offbeat guitar, deep bass, one drop drums'],
	['Latin', 'latin pop, 100 BPM, nylon guitar, congas, warm brass'],
	['African dance', 'afrobeat, 112 BPM, talking drums, shakers, call and response'],
	['Sea shanty', 'sea shanty, 104 BPM, accordion, stomps, group vocals']
];

/** [label, genre text] of a language's own music, shown first for that language (ISO 639-3) */
const ARABIC = [
	['تقليدي (Traditional)', 'traditional Arabic, 80 BPM, maqam, oud, qanun, darbuka'],
	['معاصر (Contemporary)', 'contemporary Arabic pop, 96 BPM, oud, strings, modern drums']
];
export const LOCAL = {
	spa: [
		['Alabanza', 'latin worship, 76 BPM, acoustic guitar, piano, congregational'],
		['Balada pop latina', 'latin pop ballad, 80 BPM, nylon guitar, piano, strings']
	],
	arb: ARABIC,
	ara: ARABIC
};

/** [label, lead] of the narrator's voice: passed to the library (projectChapter's lead, bible-song-builder
 *  0.5.7+), which tags the narrator's lines with it in the lyrics; never in the Style, so a speaker's own tag
 *  ([Deep Male Vocal] …) is not overridden. '' = as the book has it ([Lead Vocal]). */
export const VOICES = [
	['Voice as the book has it', ''],
	['Male lead', 'male'],
	['Female lead', 'female']
];

const KEY = 'studio.genre'; // the genre text in use ('' = the book's own)
const LEAD = 'studio.lead'; // the narrator's voice: 'male', 'female' or '' (as the book has it)
const PLACE = 'studio.place'; // the last chapter's address (lang=…&ed=…&book=…&ch=…)
const OWN = 'studio.genres'; // genres the user typed, newest first
const MAX_OWN = 8;

const read = (k, d) => {
	try {
		return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d;
	} catch {
		return d;
	}
};

export const savedGenre = () => read(KEY, '');
export const ownGenres = () => read(OWN, []);

/** Keep the genre in use; one the user typed (not a preset) joins their own list. Returns that list. */
export function saveGenre(text, iso = '') {
	text = text.trim();
	localStorage.setItem(KEY, JSON.stringify(text));
	const preset = [...GENRES, ...(LOCAL[iso] || [])].some(([, t]) => t === text);
	const own = ownGenres().filter((t) => t !== text);
	if (text && !preset) own.unshift(text);
	localStorage.setItem(OWN, JSON.stringify(own.slice(0, MAX_OWN)));
	return own.slice(0, MAX_OWN);
}

export const savedLead = () => (['male', 'female'].includes(read(LEAD, '')) ? read(LEAD, '') : '');
export const saveLead = (lead) => localStorage.setItem(LEAD, JSON.stringify(lead));

/** The last place's address, opened when the studio is opened with none of its own */
export const lastPlace = () => read(PLACE, '');
export function savePlace(query) {
	try {
		localStorage.setItem(PLACE, JSON.stringify(query));
	} catch {
		// storage full or off: the address still works
	}
}
