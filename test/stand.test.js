"use strict";

// The kit's stand.js: the fonts behind the first ones of a picture, for words that come from
// outside. The file is the same in every kit that has it, as stand.js is.

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const STAND = path.join(__dirname, "..", "skills", require("../package.json").name, "scripts", "lib", "stand.js");
const { standFor, monoFor } = require(STAND);

const LATIN = '"Noto Sans","DejaVu Sans","Liberation Sans"';
const LATIN_MONO = '"DejaVu Sans Mono","Noto Sans Mono","Liberation Mono","Consolas","Courier New"';

test("letters with accents, Greek and Cyrillic have the families with every accent before the computer's own font", () => {
  for (const words of ["İnci Doğuş", "Żółta", "Černý", "Πώς", "Щёлк", "Z\u0307uk", "ı"]) {
    assert.equal(standFor(words), `${LATIN},sans-serif`, words);
    assert.equal(monoFor(words), `${LATIN_MONO},${LATIN},monospace`, words);
  }
});

test("an address with letters of two accents does not name the font that sets the second one beside the letter", () => {
  for (const words of ["/Ph\u1ed1-Hu\u1ebf", "/Phố-Huế".normalize("NFD")]) {
    assert.equal(monoFor(words), `${LATIN_MONO.replace('"DejaVu Sans Mono",', "")},${LATIN},monospace`, words);
    // An emoji in it, which gets its color another way, changes nothing.
    assert.equal(monoFor(`${words}-\u2615`), monoFor(words), words);
  }
  assert.equal(monoFor("/パン-\u26bd"), monoFor("/パン"));
});

test("words that need no family are left to the computer's own font, as they were", () => {
  for (const words of ["", "Acme", "/pricing/plans-2", "Acme \u2605 \u{1f600}", "\u2318 K", "Acme\u2019s \u2013 \u201cBest\u201d \u00a9"]) {
    assert.deepEqual([standFor(words), monoFor(words)], ["sans-serif", "monospace"], words);
  }
});

test("the families of a script are named where the words hold it, behind those of Latin", () => {
  const first = { Devanagari: "चाय", Bengali: "জল", Gurmukhi: "ਪਾਣੀ", Gujarati: "પાણી", Oriya: "ପାଣି", Tamil: "நீர்", Telugu: "నీరు", Kannada: "ನೀರು", Malayalam: "വെള്ളം", Sinhala: "ජලය", Thai: "ทอง", Lao: "ນ້ຳ", Khmer: "ទឹក", Myanmar: "ရေ", Armenian: "Ջուր", Georgian: "წყალი", Ethiopic: "ውሃ", Hebrew: "כוכב" };
  for (const [script, words] of Object.entries(first)) {
    assert.ok(standFor(`Luma ${words}`).startsWith(`${LATIN},"Noto Sans ${script}",`), script);
    assert.ok(monoFor(`/${words}`).startsWith(`${LATIN_MONO},${LATIN},"Noto Sans ${script}",`), script);
  }
  // DejaVu Sans has only some letters of Urdu.
  assert.match(standFor("Luma مخبز"), /^"Noto Sans","Noto Sans Arabic",.*,"DejaVu Sans","Liberation Sans",sans-serif$/);
});

test("kana gives the Japanese families, Hangul the Korean ones, and other signs the Chinese ones, which come last", () => {
  const named = (words) => [...standFor(words).slice(LATIN.length).matchAll(/"Noto Sans CJK (\w+)"/g)].map(([, one]) => one);
  assert.deepEqual(["山のパン", "パン", "금빛", "山の 금빛"].map(named), [["JP"], ["JP"], ["KR"], ["JP", "KR"]]);
  const all = standFor("Işık ทอง 金色");
  assert.ok(all.startsWith(LATIN) && all.indexOf("Thai") < all.indexOf("CJK") && all.endsWith(",sans-serif"));
});

test("Chinese in Traditional signs has the Traditional families first, other Chinese the Simplified ones", () => {
  const first = (words) => standFor(words).slice(LATIN.length).match(/"Noto Sans CJK (\w+)"/)[1];
  for (const words of ["蘭亭茶業", "晨光麵包店", "雲海餐廳", "龍鳳樓", "綠園藝術", "陽光診所", "興華電機", "寶島銀樓", "圓山飯店", "東門書店"]) assert.equal(first(words), "TC", words);
  // 昇 is a Traditional sign that names in Simplified Chinese have too, and 大山 is the same in both.
  for (const words of ["金色茶叶", "晨光面包店", "龙凤楼", "昇腾科技", "大山"]) assert.equal(first(words), "SC", words);
});

test("signs that Japanese, Korean and Chinese share are drawn as the page's language draws them", () => {
  const first = (words, lang) => standFor(words, lang).slice(LATIN.length).match(/"Noto Sans CJK (\w+)"/)[1];
  for (const [words, lang, family] of [
    ["三菱電機", "ja", "JP"], ["大山", "ja-JP", "JP"], ["大山", "JA_jp", "JP"], ["大山", "ko", "KR"],
    ["大山", "zh-TW", "TC"], ["大山", "zh-Hant-HK", "TC"], ["大山", "zh-CN", "SC"], ["蘭亭茶業", "zh", "TC"],
    // A page in another language, and one that says nothing of its own.
    ["大山", "en", "SC"], ["蘭亭茶業", "tr", "TC"], ["大山", "", "SC"], ["大山", "jam", "SC"], ["大山", "constructor", "SC"],
    // Kana and Hangul say more than the page does.
    ["山のパン", "zh-TW", "JP"], ["大山 금빛", "ja", "KR"],
  ]) {
    assert.equal(first(words, lang), family, `${words} ${lang}`);
    assert.equal(monoFor(words, lang).match(/"Noto Sans CJK (\w+)"/)[1], family, `${words} ${lang}`);
  }
  // No other words ask for the language.
  for (const words of ["Acme", "İnci", "מים"]) assert.equal(standFor(words, "ja"), standFor(words), words);
});

test("a Node.js without the tables of Chinese encodings names both families", (t) => {
  const file = require.resolve(STAND);
  const loaded = require.cache[file];
  delete require.cache[file];
  t.after(() => (require.cache[file] = loaded));
  t.mock.method(globalThis, "TextDecoder", function () {
    throw new RangeError("not supported");
  });
  assert.match(require(STAND).standFor("晨光麵包店"), /"Noto Sans CJK SC",.*"Noto Sans CJK TC"/);
});

test("each family is named once, and one that would draw an emoji of the words without its colors is not named", () => {
  const families = standFor("مخبز כוכב চা चाय").split(",");
  assert.deepEqual(families, [...new Set(families)]);
  // Each run of them in the two fonts by its first and its last one, and what stands alone.
  for (const emoji of "\u25fd\u25fe\u2614\u2615\u2648\u2653\u267f\u2693\u26a1\u26aa\u26ab\u{1f0cf}\u{1f311}\u{1f318}\u{1f42d}\u{1f42e}\u{1f431}\u{1f435}\u{1f600}\u{1f640}\u{1f643}") {
    assert.equal(standFor(`Şeker ${emoji}`), '"Noto Sans","Liberation Sans",sans-serif', emoji);
  }
  for (const emoji of "\u26bd\u26be\u{1f18e}\u{1f191}\u{1f19a}\u{1f201}\u{1f21a}\u{1f22f}\u{1f232}\u{1f236}\u{1f238}\u{1f23a}\u{1f250}\u{1f251}") {
    assert.equal(standFor(`パン ${emoji}`), "sans-serif", emoji);
    assert.equal(standFor(`Şeker ${emoji}`), `${LATIN},sans-serif`, emoji);
  }
  assert.equal(standFor("Şeker \u{1f680}"), `${LATIN},sans-serif`);
});
