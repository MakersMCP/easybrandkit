"use strict";

// card.png's words on computers with other fonts: each accent comes over its letter also where
// the computer's first font is one made for Japanese, and a bold name in another script is bold.

const assert = require("node:assert/strict");
const os = require("node:os");
const test = require("node:test");
const { launch } = require("../skills/easybrandkit/scripts/lib/chrome");
const { cardHtml } = require("../skills/easybrandkit/scripts/lib/card");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { JAPANESE, computerWith, lacking, onComputer, roomFor } = require("./computers");

const noBrowser = noBrowserHere();
const kitOf = (name, more = {}) => ({ url: "https://www.acme.example/", name, logos: [], colors: [], fonts: {}, screenshots: [], ...more });

// The names of the fonts a computer draws each of these places of a kit's card with.
async function fontsOf(conf, kit, ...selectors) {
  return onComputer(conf, async () => {
    setTimeLimit(120_000);
    const browser = await launch({ width: 800, height: 600 });
    try {
      const tab = await browser.attach(await browser.newTab(30_000), 30_000);
      const { frameTree } = await tab.send("Page.getFrameTree");
      await tab.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: cardHtml(kit, os.tmpdir()) });
      await tab.send("DOM.enable");
      await tab.send("CSS.enable");
      const { root } = await tab.send("DOM.getDocument", { depth: 0 });
      const names = [];
      for (const selector of selectors) {
        const { nodeId } = await tab.send("DOM.querySelector", { nodeId: root.nodeId, selector });
        const { fonts } = await tab.send("CSS.getPlatformFontsForNode", { nodeId });
        names.push(fonts.map((font) => font.postScriptName).sort());
      }
      return names;
    } finally {
      await browser.close();
    }
  });
}

test("a name, a host and the names of fonts come whole out of one font that has their accents, also where the computer's first font is one made for Japanese", { skip: noBrowser || lacking(JAPANESE, "DejaVu Sans"), timeout: 240_000 }, async (t) => {
  const conf = computerWith(roomFor(t), JAPANESE, "DejaVu Sans");
  const kit = kitOf("İnci Doğuş Żółć Řeka", { url: "https://xn--ekerleme-mwb.example/", fonts: { heading: "Źródło Sans", body: "Işık" } });
  assert.deepEqual(await fontsOf(conf, kit, "h1", ".host", ".fonts"), [["DejaVuSans-Bold"], ["DejaVuSans"], ["DejaVuSans"]]);
  // A name without them stays in the computer's first font.
  assert.deepEqual(await fontsOf(conf, kitOf("Acme"), "h1"), [["NotoSansCJKjp-Bold"]]);
});

test("a name in another script comes in the bold face", { skip: noBrowser || lacking("DejaVu Sans", "Noto Sans Arabic", "Noto Sans Thai", JAPANESE), timeout: 240_000 }, async (t) => {
  const conf = computerWith(roomFor(t), "DejaVu Sans", "Noto Sans Arabic", "Noto Sans Thai", JAPANESE);
  for (const [name, font] of [["Luma مخبز", "NotoSansArabic-Bold"], ["Luma ทอง", "NotoSansThai-Bold"], ["Luma 山のパン", "NotoSansCJKjp-Bold"]]) {
    assert.deepEqual(await fontsOf(conf, kitOf(name), "h1"), [["DejaVuSans-Bold", font]]);
  }
});

test("the card draws a name in signs alone as the page's language does", () => {
  const first = (lang) => cardHtml(kitOf("三菱電機", { lang }), os.tmpdir()).match(/"Noto Sans CJK (\w+)"/)[1];
  assert.deepEqual(["ja", "zh-TW", undefined].map(first), ["JP", "TC", "TC"]);
});

test("the card names no family for a name that needs none", () => {
  assert.match(cardHtml(kitOf("Acme"), os.tmpdir()), /font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}/);
});

test("the card shows a host as a browser does, and keeps one coded that mixes Latin letters with Cyrillic ones", () => {
  const host = (url) => cardHtml(kitOf("Acme", { url }), os.tmpdir()).match(/<div class="host">(.*?)<\/div>/)[1];
  assert.equal(host("https://www.şekerleme.com/a"), "şekerleme.com");
  assert.equal(host("https://пример.рф/"), "пример.рф");
  // The first letter is Cyrillic, the others are Latin.
  assert.equal(host("https://\u0430pple.com/"), "xn--pple-43d.com");
  // Browsers leave these coded too: a sign like a slash, a small capital, an emoji, Latin letters with
  // one of Cherokee, and only Cyrillic letters that look like Latin ones.
  for (const name of ["acme.com\u2044login.example", "\u0280esmi.com", "\u{1f4a9}.la", "\uab8bello.com", "\u0430\u0440\u0440\u04cf\u0435.com"]) assert.equal(host(`https://${name}/`), new URL(`https://${name}/`).hostname, name);
  for (const name of ["сухо.ru", "дом.com", "ひだ・まり.jp", "東京shop.jp", "col·legi.cat"]) assert.equal(host(`https://${name}/`), name);
});

// What Chrome 159 shows of these names, told by its own page for a host that is not found.
test("the card shows a host in one script or in scripts that Chrome lets stand together, and keeps a name coded in any other mix", () => {
  const host = (url) => cardHtml(kitOf("Acme", { url }), os.tmpdir()).match(/<div class="host">(.*?)<\/div>/)[1];
  // One script, then Chinese signs with kana and with Hangul, each with the letters a to z too.
  for (const name of [
    "şekerleme", "đường-phố", "ελλάδα", "хлеб", "ջուր", "წყალი", "ውሃ", "חנות12", "خبز", "ދިވެހި", "जल", "জল", "ਪਾਣੀ", "પાણી", "ପାଣି", "நீர்", "నీరు", "ನೀರು", "വെള്ളം", "ජලය", "ทอง12", "བོད", "ရေ", "ទឹក",
    "金色茶", "人々", "パン", "カフェー", "금빛", "山のパン", "ひカ", "大山한글", "acme金色", "acmeパン山", "acme한글",
  ]) assert.equal(host(`https://${name}.com/`), `${name}.com`, name);
  for (const name of [
    "αб", "金б", "金α", "山のб", "한글б", "पानीтест", "ทองтест", "वारьα", "acmeб", "acmeα", "acmeทอง", "カフェ한글", "ㄅ金色", "café金色", "şekerパン", "naïve한글",
    // Scripts that few write today.
    "ㄅㄆ", "ᏣᎳᎩ", "ܫܠܡܐ", "ⴰⵣⵓⵍ",
  ]) assert.equal(host(`https://${name}.com/`), new URL(`https://${name}.com/`).hostname, name);
});
