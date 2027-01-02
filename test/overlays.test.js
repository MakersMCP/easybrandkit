"use strict";

// What lies over a page and what the page pins of its own, in a real headless
// browser (skipped when none is installed): which boxes are hidden for the
// first screen, on which pages the walk down is let go, and what a kit of a page
// under a dialog says of the page and of the dialog.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { findLogos } = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics, walk, waitForContent, hideOverlays, overlaysOf, freeScroll } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { serve, svg, readPng } = require("./kit-helpers");

const noBrowser = noBrowserHere();
test.beforeEach(() => setTimeLimit(120_000));

const page = (body, style = "") => `<!doctype html><html><head><title>Acme</title><style>
  body{margin:0;background:#fff}
  a{display:inline-block}
  .pin{position:fixed}
  .all{position:fixed;inset:0}
  ${style}
</style></head><body>${body}</body></html>`;
// A header of a logo and two links, a heading and a button on the first screen,
// and more below it.
const LOGO = `<a href="/">${svg("rgb(10,60,160)", 120, 30)}</a>`;
const HEAD = `<header id="head" class="pin" style="left:0;right:0;top:0;height:60px;background:#fff">${LOGO}<a href="/a">Pricing</a></header>`;
const TOP = '<section style="height:1400px;padding-top:200px"><h1>Acme for teams</h1><a href="/start">Start now</a></section>';
const MORE = '<section style="height:900px"><h2>Plans that grow</h2><p>One</p><p>Two</p></section><footer style="height:200px">The end</footer>';
const PAGE = HEAD + TOP + MORE;
const DIALOG = '<div role="dialog" style="width:400px;height:300px;background:#fff">We use cookies <button>OK</button></div>';

// Runs work with a tab, on pages this process serves.
async function withTab(t, work) {
  let shown = "";
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown) : res.writeHead(404).end()));
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const cdp = await openPage(chrome, { width: 1600, height: 900 });
  const ask = async (expression) => (await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  await work({ cdp, ask, show: async (html) => ((shown = html), navigate(cdp, `${origin}/`)) });
}

// The ids of the elements hidden, those in an open shadow root too.
const HIDDEN = `(() => {
  const all = (root) => [...root.querySelectorAll("*")].flatMap((el) => [el, ...(el.shadowRoot ? all(el.shadowRoot) : [])]);
  return all(document).filter((el) => el.id && getComputedStyle(el).display === "none").map((el) => el.id).join(", ");
})()`;

// Text at the left of the page from its top on, a picture of a size, what a <footer> and the like
// at the foot says, and boxes in a component.
const lines = (words) => `<main style="padding:0 40px"><h1>${words}</h1>${`<p>${`${words}, `.repeat(4)}</p>`.repeat(20)}</main>`;
const picture = (width, height) => `<svg width="${width}" height="${height}" style="display:block"><rect width="100%" height="100%" fill="#888"/></svg>`;
const foot = (tag, names, inner) => `${lines("Some words that stand on the page")}<${tag} id="bar" class="pin ${names}" style="left:0;right:0;bottom:0;height:100px;background:#111;color:#fff">${inner}</${tag}>`;
const component = (inner) => `<x-box></x-box><script>document.querySelector("x-box").attachShadow({ mode: "open" }).innerHTML = ${JSON.stringify(inner)}</script>`;
const LINES = lines("Some words that stand on the page");
const BLUR = '<div id="wall" style="position:fixed;inset:0;backdrop-filter:blur(8px)"></div>';
// Two drawn shapes, each far smaller than the screen.
const SHAPES = `<div style="position:absolute;left:160px;top:90px">${picture(480, 390)}</div><div style="position:absolute;left:960px;top:390px">${picture(480, 390)}</div>`;
// A map of the whole screen drawn in two layers, with pins on it, lines one sees it through, and what its app pins over it.
const MAP = `<div id="map" style="position:fixed;inset:0"><canvas width="1600" height="900" style="position:absolute;background:#dfe8d8"></canvas><canvas width="1600" height="900" style="position:absolute"></canvas>${[60, 200, 800, 1400].map((x) => `<div style="position:absolute;left:${x}px;top:${x / 2}px">${picture(24, 24)}</div>`).join("")}</div>`;
const ROADS = '<svg width="1600" height="900" style="position:absolute;left:0;top:0"><path d="M0 450 L1600 500" stroke="#c33" fill="none"/></svg>';
// The same laid out of pictures, as a map's library does, and a page of one screen over a ground drawn under it.
const TILES = `<div id="tiles" class="leaflet-container" style="position:relative;width:1600px;height:900px;overflow:hidden">${Array.from({ length: 28 }, (_, i) => `<img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" style="position:absolute;left:${(i % 7) * 256}px;top:${Math.floor(i / 7) * 256}px;width:256px;height:256px;background:#dde">`).join("")}</div>`;
const HERO = '<main style="position:relative;height:900px;text-align:center"><h1 style="margin:0">Acme for teams</h1><p>Less work</p><a href="/start">Start</a></main>';
const WAVES = '<svg width="1600" height="900" style="position:absolute;left:0;top:0;z-index:-1"><path d="M0 700 Q400 600 800 700 T1600 700 V900 H0 Z" fill="#cde"/></svg>';
const DOTS = '<canvas width="1600" height="900" style="position:absolute;left:0;top:0"></canvas>';
const PANEL = '<div id="panel" class="pin" style="left:20px;top:200px;width:300px;height:500px;background:#fff"><h2>Roads</h2><button>Mix</button></div>';
const DIAL = '<div id="dial" class="pin" style="right:24px;bottom:20px;width:218px;height:90px">0 km/h</div>';
const popup = (place, inner = "Join our newsletter <button>x</button>") => `<div id="popup" style="position:fixed;background:#c00;${place}">${inner}</div>`;
const NEAR_TOP = "left:50%;margin-left:-220px;top:60px;width:440px;height:360px";
const GLASS = "background:rgba(255,255,255,.6);backdrop-filter:blur(9px)";
const CALL = '<a id="call" class="pin" href="/start" style="right:24px;top:24px;width:160px;height:40px;background:#f50">Start a project</a>';

// A bar at the screen's foot, and round buttons each pinned by itself near it.
const footBar = (inner) => `<div id="bar" class="pin" style="left:0;right:0;bottom:0;height:80px;background:#111">${inner}</div>`;
const corner = (id, inner, tag = "div") => `<${tag} id="${id}" class="pin" style="right:20px;bottom:20px;width:300px;height:150px;background:#fc0">${inner}</${tag}>`;
const keys = (names) => names.map((name, i) => `<button id="${name}" class="pin" style="left:${1100 + i * 90}px;bottom:20px;width:74px;height:74px;background:#222;color:#fff">${name}</button>`).join("");

// A drawing of the whole screen and nothing on it, and the layer an app pins over all of one.
const BARE = '<canvas width="1600" height="900" style="display:block;background:#dfe8d8"></canvas>';
const WALL = '<div id="wall" style="position:fixed;inset:0;background:rgba(0,0,0,.5)"></div>';
const TOOLS = '<div id="tools" style="position:absolute;left:16px;top:16px;width:380px;height:300px;background:#fff">Roads <button>Mix</button></div>';
const ASKS = '<div id="asks" style="position:absolute;right:16px;bottom:16px;width:400px;height:120px;background:#fff">We use cookies <button>OK</button></div>';
const LAYER = (inner) => `<div id="layer" style="position:fixed;inset:0;pointer-events:none">${inner}</div>`;
const SCALE = '<div id="scale" class="pin" style="left:520px;bottom:30px;width:160px;height:24px">0 200 m</div>';

// An app drawn in the frame of a phone, whose menu and tabs are pinned to it where its style moves or scales it.
const phone = (style, more = "") => `<div id="phone" style="width:360px;height:600px;border:10px solid #111;border-radius:30px;overflow:hidden;background:#fff;${style}"><div id="menu" style="position:fixed;left:0;right:0;top:0;height:56px;background:#7c3aed;color:#fff">Inbox</div><p style="margin-top:80px">Two letters came in today.</p><div id="tabs" style="position:fixed;left:0;right:0;bottom:0;height:60px;background:#111;color:#fff">Home Search Me</div>${more}</div>`;

// What a page draws over all of itself and lets through: a grain, and a frame on a canvas.
const GRAIN = (style) => `<div id="grain" style="position:fixed;inset:0;z-index:9;pointer-events:none;background-image:url(data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7);${style}"></div>`;
const FRAME = (inner = "") => `<div id="frame" style="position:fixed;inset:0;z-index:9;pointer-events:none"><canvas width="1600" height="900" style="position:absolute;inset:0"></canvas>${inner}</div>`;

// Each row: what is pinned, the page, and the ids of what is hidden for the
// first screen. All else that has an id stays.
const PINNED = {
  "what lies over the page": [
    ["a wall over a header the page pins, a heading and one button", `${PAGE}<div id="wall" class="all" style="background:rgba(0,0,0,.5)"></div>`, "wall"],
    ["nothing of a grain over all of the page", `${PAGE}${GRAIN("opacity:.12")}`, ""],
    ["nothing of a frame drawn over all of the page", `${PAGE}${FRAME()}`, ""],
    ["nothing of confetti on a canvas pinned itself", `${PAGE}<canvas id="confetti" width="1600" height="900" style="position:fixed;inset:0;z-index:9;pointer-events:none"></canvas>`, ""],
    ["a dimming that lets the pointer through", `${PAGE}<div id="wall" class="all" style="pointer-events:none;background:rgba(0,0,0,.4)"></div>`, "wall"],
    ["a frame with a notice in it", `${PAGE}${FRAME('<div style="position:absolute;left:300px;top:200px;width:800px;height:500px;background:#fff">We use cookies <button>OK</button></div>')}`, "frame"],
    ["a drawing over all of the page that takes the pointer", `${PAGE}<canvas id="intro" width="1600" height="900" style="position:fixed;inset:0;z-index:9"></canvas>`, "intro"],
    ["a wall one can see through over a heading alone", `<h1>Acme</h1><div id="wall" class="all" style="background:rgba(0,0,0,.5)"><p>Hello</p></div>`, "wall"],
    ["a solid one over a heading and a line", `<h1>Acme</h1><p>For teams</p><div id="wall" class="all" style="background:#fff"><p>Hello</p></div>`, "wall"],
    ["a solid one over a header and a heading", `${PAGE}<div id="wall" class="all" style="background:#fff"><p>Choose your country</p></div>`, "wall"],
    ["a dialog of the whole screen over a page of two words", `<h1>Acme</h1><div id="wall" class="all" role="dialog"><p>Choose</p></div>`, "wall"],
    ["a dialog of one color over a heading alone", `<h1>Acme</h1><div id="wall" class="all" role="dialog" style="background:#fff"></div>`, "wall"],
    ["a box around a dialog", `<h1>Acme</h1><div id="holder" class="all">${DIALOG}</div>`, "holder"],
    ["a modal box by aria-modal", `<h1>Acme</h1><div id="wall" class="all" aria-modal="true"><p>Choose</p></div>`, "wall"],
    ["a <dialog> the page pins", `<h1>Acme</h1><dialog id="wall" class="all" open>Choose</dialog>`, "wall"],
    ["a cookie bar in a <footer>", `${PAGE}<footer id="bar" class="pin cookie-consent" style="left:0;right:0;bottom:0;height:120px;background:#111">We use cookies</footer>`, "bar"],
    ["a cookie bar at the top", `${TOP}${MORE}<div id="bar" class="pin cookie-bar" style="left:0;right:0;top:0;height:60px;background:#111">We use cookies</div>`, "bar"],
    ["a first screen of a drawing and a button, over the page", `${PAGE}<div id="splash" class="all"><canvas width="1600" height="900"></canvas><a href="#in" style="position:absolute;left:760px;top:430px">Enter</a></div>`, "splash"],
    ["a welcome over a map, its card in a box of its own, and not the map's panels", `${MAP}${PANEL}${DIAL}<div id="wall" style="position:fixed;inset:0;background:rgba(0,0,0,.4)"></div><div id="card" style="position:fixed;inset:0;display:grid;place-items:center"><div style="width:500px;height:500px;background:#fff"><h2>Welcome</h2><p>Move the pin</p><button>Go</button></div></div><div id="close" class="pin" style="left:1100px;top:600px;width:200px;height:200px">Later</div>`, "wall, card, close"],
    ["a welcome in a component, with its wall, over a map laid out of pictures, and not the map's dial", `${TILES}${DIAL}${component('<div id="wall" style="position:fixed;inset:0;background:rgba(0,0,0,.4)"></div><div id="card" style="position:fixed;left:550px;top:200px;width:500px;height:500px;background:#fff"><h2>Welcome</h2><button>Start</button></div>')}`, "wall, card"],
    ["a loading screen over a game with a dial", `${MAP}${DIAL}<div id="load" style="position:fixed;inset:0;background:#9bd">Planning roads</div>`, "load"],
    ["a bar that asks about cookies, low over a map", `${MAP}${DIAL}<div id="bar" class="pin" style="left:20px;bottom:20px;width:400px;height:120px;background:#fff">We use cookies. <button>OK</button></div>`, "bar"],
    ["a promo low on a page with a small drawing in it", `<h1>Acme</h1>${picture(900, 500)}<div id="promo" class="pin" style="right:20px;bottom:20px;width:300px;height:120px;background:#fc0">20% off</div>`, "promo"],
    ["the same on a page that scrolls behind a drawing", `<canvas width="1600" height="900" style="position:absolute;left:0;top:0"></canvas>${MORE}${MORE}<div id="promo" class="pin" style="right:20px;bottom:20px;width:300px;height:120px;background:#fc0">20% off</div>`, "promo"],
    ["an offer and a bubble on a page of one screen over drawn waves", `${WAVES}${HERO}${corner("offer", "20% off")}<div id="bubble" class="pin" style="left:20px;bottom:20px;width:60px;height:60px;background:#0a0"></div>`, "offer, bubble"],
    ["the same over a canvas", `${DOTS}${HERO}${corner("offer", "20% off")}`, "offer"],
    ["an offer with a cross, low over a map, and not the map's dial", `${MAP}<div id="dial" class="pin" style="left:24px;bottom:20px;width:218px;height:90px">0 km/h</div>${corner("offer", 'Get our app <button aria-label="Close">×</button>')}`, "offer"],
    ["a newsletter whose cross is no button, low over a map", `${MAP}${corner("list", "<h3>Join our list</h3><input type=email><span>✕</span>")}`, "list"],
    ["a question about privacy, low over a map", `${MAP}${corner("ask", "We value your privacy. <button>Accept</button><button>Reject</button>")}`, "ask"],
    ["a chat's button over a map, by its label", `${MAP}<button id="chat" class="pin" aria-label="Open chat" style="right:20px;bottom:20px;width:60px;height:60px">${picture(20, 20)}</button>`, "chat"],
    ["the menu and the tabs of an app drawn in a scaled phone", `${PAGE}${phone("position:absolute;left:900px;top:200px;transform:scale(.9)")}`, ""],
    ["the same in a component that is scaled, with a toast of the app's", `${PAGE}<x-phone style="display:block;position:absolute;left:900px;top:200px;scale:.9"></x-phone><script>document.querySelector("x-phone").attachShadow({ mode: "open" }).innerHTML = ${JSON.stringify(phone("position:relative", '<div id="said" class="pin" style="position:fixed;left:20px;right:20px;bottom:80px;height:50px;background:#333;color:#fff">Saved</div>'))}</script>`, ""],
    ["a bar on cookies in the shell of an app that came in moving", `<div style="transform:translateY(0);height:860px;margin-top:40px"><h1>Acme for teams</h1><p>Inbox</p><div id="bar" class="pin" style="left:0;right:0;bottom:0;height:80px;background:#111;color:#fff">We use cookies <button>OK</button></div></div>`, "bar"],
    ["a cookie bar by its name in a small box that is moved", `${PAGE}<div style="position:absolute;left:600px;top:500px;width:500px;height:300px;transform:translateY(0)"><div id="bar" class="pin cookie-banner" style="left:0;right:0;bottom:0;height:80px;background:#111;color:#fff">We use cookies <button>OK</button></div></div>`, "bar"],
    ["an offer in a bar of glass the page pins", `<header style="position:fixed;left:0;right:0;top:0;height:70px;backdrop-filter:blur(8px);background:#fffc">Acme <a href="/a">Product</a><div id="offer" class="pin" style="left:600px;top:300px;width:420px;height:260px;background:#c00;color:#fff">20% off your first order</div></header>${TOP}${MORE}`, "offer"],
    ["a chat bubble", `${PAGE}<div id="chat" class="pin" style="right:20px;bottom:20px;width:60px;height:60px;background:#0a0">Chat</div>`, "chat"],
    ["a box at the top, over the heading", `${HEAD}<h1 style="margin:90px 40px">Acme for teams</h1>${MORE}<div id="offer" class="pin" style="left:20px;top:70px;width:500px;height:200px;background:#fc0">20% off</div>`, "offer"],
    ["a menu of the whole screen moved off the page", `${PAGE}<div id="menu" class="all" style="background:#73e;transform:translateX(100%)"><a href="/a">Pricing</a></div>`, "menu"],
    ["one kept ready unseen", `${PAGE}<div id="ready" class="all" style="opacity:0"><p>Join our list</p></div>`, "ready"],
    ["a wall over slides, called as they are", `<div class="all slide" style="background:#a00"><h2>One</h2></div><div class="all slide" style="background:#0a0"><h2>Two</h2><p>Two</p></div><div id="wall" class="all" style="background:rgba(0,0,0,.5)"></div>`, "wall"],
    ["a bar at the foot with words beside its button", `${PAGE}${footBar('20% off your first order <button>Shop now</button>')}`, "bar"],
    ["one that offers the app, with a cross", `${PAGE}${footBar('<a href="/app">Open in the app</a><button aria-label="Close">×</button>')}`, "bar"],
    ["one whose way out is a word", `${PAGE}${footBar('<a href="/list">Join our list</a><button>No thanks</button>')}`, "bar"],
    ["one of buttons alone that asks about cookies", `${PAGE}${footBar("<button>Accept cookies</button><button>Settings</button>")}`, "bar"],
    ["one whose button says a whole sentence", `${PAGE}${footBar("<button>Get 20% off your first order when you join our list today</button>")}`, "bar"],
    ["one of consent buttons alone, in German", `${PAGE}${footBar("<button>Alle akzeptieren</button><button>Nur notwendige</button><button>Einstellungen</button>")}`, "bar"],
    ["one of two answers alone, in French", `${PAGE}${footBar("<button>Tout accepter</button><button>Continuer sans accepter</button>")}`, "bar"],
    ["one of them in Turkish, with its settings", `${PAGE}${footBar("<button>Tümünü kabul et</button><button>Ayarlar</button>")}`, "bar"],
    ["a sign-in box beside a wall over a bare map", `${BARE}${WALL}<div id="sign" class="pin" style="left:600px;top:200px;width:400px;height:420px;background:#fff"><h2>Sign in</h2><input><button>Go</button></div>`, "wall, sign"],
    ["a shade over a bare map that lets the pointer through, and not the map's panel", `${BARE}<div id="shade" class="all" style="pointer-events:none;background:rgba(0,0,0,.2)"></div>${PANEL}`, "shade"],
    ["a notice in a frame, low over a map", `${MAP}${corner("ask", '<iframe srcdoc="We use cookies &lt;button&gt;OK&lt;/button&gt;" style="border:0;width:300px;height:140px"></iframe>')}`, "ask"],
    ["a notice on cookies whose button is a <div>", `${MAP}${corner("ask", "<p>This map sets cookies.</p><div>Got it</div>")}`, "ask"],
    ["an ad in a frame, low over a map", `${MAP}<div id="ad" class="pin" style="left:436px;bottom:0;width:728px;height:90px"><div><iframe srcdoc="Buy this" style="border:0;width:728px;height:90px"></iframe></div></div>`, "ad"],
    ["a toast over a map, by its class, and the sheet others stand in, by its id", `${MAP}<div id="saved" class="pin MuiSnackbar-root" style="left:600px;bottom:20px;width:400px;height:60px;background:#222">Saved</div><div id="_rht_toaster" style="position:fixed;inset:16px;z-index:99;pointer-events:none"><div style="position:absolute;right:0;bottom:0;width:300px;height:50px">Saved too</div></div>`, "saved, _rht_toaster"],
    ["a notice on cookies in the layer an app pins over its map, and not the app's tools", `${MAP}${LAYER(TOOLS + ASKS)}`, "asks"],
    ["an offer that closes in the layer an app pins over its map, and not the app's tools", `${MAP}${LAYER(`${TOOLS}<div id="offer" style="position:absolute;right:16px;bottom:16px;width:400px;height:120px;background:#fff">Get our app <button>×</button></div>`)}`, "offer"],
    ["the bar of an app whose search is shut, in such a layer", `${MAP}${LAYER(`<header id="top" style="position:absolute;left:16px;top:16px;width:380px;height:100px;background:#fff">Trams <button>Search</button><div style="visibility:hidden"><input><button aria-label="Close search">${picture(16, 16)}</button></div></header>`)}`, ""],
    ["a panel of many buttons with a notice in it that closes, in such a layer", `${MAP}${LAYER(`<section id="panel" style="position:absolute;left:16px;top:16px;width:380px;height:300px;background:#fff">${["Trams", "Trains", "Buses", "Planes", "Ferries", "Share"].map((name) => `<button>${name}</button>`).join("")}<p>No live trains now <button aria-label="Close">×</button></p></section>`)}`, ""],
    ["the same where a box of the whole screen holds both", `${BARE}${LAYER(`<div style="height:100%">${TOOLS}${ASKS}</div>`)}`, "asks"],
    ["three round buttons at two corners of a page that ends with the screen", `<h1>Acme</h1><p>For teams</p>${[["talk", "right:20px;bottom:20px"], ["up", "right:20px;bottom:100px"], ["larger", "left:20px;bottom:20px"]].map(([id, place]) => `<button id="${id}" class="pin" style="${place};width:60px;height:60px">${picture(20, 20)}</button>`).join("")}`, "talk, up, larger"],
    ["a bar at the foot with one link, to an offer", `${PAGE}${footBar('<a href="/sale">Black Friday: 50% off today</a>')}`, "bar"],
    ["one with one button, to an app", `${PAGE}${footBar("<button>Open in the app</button>")}`, "bar"],
    ["a dock of links to other sites, icons alone", `${PAGE}${footBar(["x.com", "github.com", "youtube.com"].map((host) => `<a href="https://${host}/acme">${picture(24, 24)}</a>`).join(" "))}`, "bar"],
    ["one with one button, to an app, in Turkish", `${PAGE}${footBar("<button>Uygulamada aç</button>")}`, "bar"],
    ["one to an app, in Swedish", `${PAGE}${footBar("<button>Öppna i appen</button>")}`, "bar"],
    ["one that asks for a mail address, in Turkish, by a field that does not say so", `${PAGE}${footBar('Yeni lambaları ilk sen gör <input placeholder="E-posta adresin"> <button>Kaydol</button>')}`, "bar"],
    ["one to an app with a second button, in French", `${PAGE}${footBar("<button>Ouvrir dans l'appli</button><button>Plus tard</button>")}`, "bar"],
    ["one with two links, one of them to a price cut", `${PAGE}${footBar('<a href="/sale">20% off this week</a> <a href="/shop">See the lamps</a>')}`, "bar"],
    ["one with one link, to an offer without a figure", `${PAGE}${footBar('<a href="/winter">Our winter collection is here</a>')}`, "bar"],
    ["one of consent buttons alone, in Chinese", `${PAGE}${footBar("<button>全部拒绝</button><button>全部接受</button>")}`, "bar"],
    ["one of them in Japanese", `${PAGE}${footBar("<button>すべて許可</button><button>必須のみ</button>")}`, "bar"],
    ["one of them in German, with a choice", `${PAGE}${footBar("<button>Alle annehmen</button><button>Ablehnen</button><button>Auswahl ändern</button>")}`, "bar"],
    ["a bar on cookies in the column of an app that came in moving, and not its tabs", `<header style="height:60px">${LOGO}</header><div style="position:relative;width:430px;height:840px;margin:0 auto;overflow:hidden;transform:translateY(0)"><h1>Orders</h1><p>Two on their way</p><div id="bar" class="pin" style="left:0;right:0;bottom:80px;height:120px;background:#fff">Sitemizde çerez kullanıyoruz. <button>Kabul et</button><button>Reddet</button></div><div id="tabs" class="pin" style="left:0;right:0;bottom:0;height:70px;background:#111"><a href="/">Home</a> <a href="/b">Orders</a> <a href="/c">You</a></div></div>`, "bar"],
    ["a chat's button in the page's own wrapper, narrower than the screen, under a header", `<header style="height:60px">${LOGO}</header><div style="width:1200px;margin:0 auto;transform:translateY(0)">${TOP}${MORE}<div id="chat" class="pin" style="right:20px;bottom:20px;width:60px;height:60px;background:#0a0">Chat</div></div>`, "chat"],
    ["an offer that hangs out of a header of glass that sticks", `<header style="position:sticky;top:0;height:64px;backdrop-filter:blur(8px);background:#fffc">Acme <a href="/a">Product</a><div id="offer" class="pin" style="left:20px;top:80px;width:500px;height:90px;background:#fc0">15% off your first lamp</div></header><h1 style="margin:30px 40px">Acme for teams</h1>${MORE}`, "offer"],
    ["an offer on a page of one screen that is a wall of square photos", `<header style="height:60px">${LOGO}</header><div style="display:grid;grid-template-columns:repeat(5,320px)">${`<img alt="" width="320" height="320" style="background:#789" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">`.repeat(10)}</div>${corner("offer", "Prints, 20% off this week")}`, "offer"],
    ["an offer with a × over a map, and not the shop finder that runs down its side and folds away", `${MAP}<div id="shops" class="pin" style="left:16px;top:16px;bottom:16px;width:340px;background:#fff"><h2>Shops</h2><button aria-label="Close">×</button>${["Old Town", "Harbor", "Station", "Park"].map((name) => `<p><a href="/shop">${name}</a></p>`).join("")}</div>${corner("offer", "Our new lamps <button>×</button>")}`, "offer"],
    ["three round buttons at the corner of a page that scrolls", `${PAGE}${keys(["one", "two", "three"])}`, "one, two, three"],
    ["two buttons alone on a page that ends with the screen", `<h1>Acme</h1><p>For teams</p>${keys(["one", "two"])}`, "one, two"],
    ["a note over an app's own box", `<div id="app" class="all" style="overflow:auto">${TOP}${MORE}</div><div id="note" class="pin" style="right:20px;bottom:20px;width:300px;height:80px;background:#c00">We use cookies</div>`, "note"],
    ["a popup near the top, whose middle is over no line's middle, and a wall behind it that only blurs", `${LINES}${BLUR}${popup(NEAR_TOP)}`, "wall, popup"],
    ["the same in a component, over German", `${lines("Wir bauen Häuser für Familien")}${component(BLUR + popup("left:300px;top:60px;width:440px;height:360px", "Newsletter abonnieren <button>OK</button>"))}`, "wall, popup"],
    ["a wall that only blurs over a heading alone", `<h1>Acme</h1>${BLUR}`, "wall"],
    ["a wall that only blurs over a picture of the whole screen with a heading on it", `${picture(1600, 900)}<h1 style="position:absolute;left:40px;top:500px">Acme</h1>${BLUR}`, "wall"],
    ["the same over small pictures alone, with a popup and with the page's own header over it", `<header id="head" class="pin" style="z-index:9;left:0;right:0;top:0;height:60px;background:#fff">${LOGO}<a href="/a">Pricing</a></header>${SHAPES}${BLUR}${popup(NEAR_TOP)}`, "wall, popup"],
    ["a popup half off the screen at its top", `${LINES}${popup("left:400px;top:-80px;width:440px;height:360px")}`, "popup"],
    ["a popup over a corner of a picture", `<div style="padding:60px 40px">${picture(500, 400)}</div>${popup("left:380px;top:110px;width:440px;height:360px")}`, "popup"],
    ["a popup of glass over text", `${LINES}<div id="popup" class="pin" style="${NEAR_TOP};backdrop-filter:blur(20px)">Join us</div>`, "popup"],
    ["a popup before a wall, where the page is blank", `<h1>Acme</h1><div id="wall" class="all" style="background:rgba(0,0,0,.5)"></div>${popup("left:900px;top:60px;width:440px;height:360px")}`, "wall, popup"],
    ["an offer as low as a header, over the first lines", `${LINES}${popup("left:200px;top:100px;width:600px;height:60px", '20% off <button style="backdrop-filter:blur(2px)">x</button>')}`, "popup"],
    ["words with no ground of their own, over the heading", `${LINES}<div id="offer" class="pin" style="left:40px;top:30px">20% off everything today</div>`, "offer"],
    ["a strip of glass at the top that asks about cookies, over text", `${LINES}<div id="bar" class="pin" style="left:100px;right:100px;top:24px;height:64px;${GLASS}">We use cookies to improve the site. <button>OK</button></div>`, "bar"],
    ["a cookie bar in a <footer>, its class one word", foot("footer", "cookiebanner", "Tracking <button>OK</button>"), "bar"],
    ["one in a <nav> called consentbar", foot("nav", "consentbar", "Tracking <button>OK</button>"), "bar"],
    ["one called privacy-notice", foot("footer", "privacy-notice", "We value your privacy <button>OK</button>"), "bar"],
    ["one called siteCookieBar", foot("footer", "siteCookieBar", "Tracking <button>OK</button>"), "bar"],
    ["one by its words", foot("footer", "", "<p><span>This site uses </span><strong>cookies</strong></p><button><span>Accept</span></button>"), "bar"],
    ["one by its words in German, cookies in a link of the sentence", foot("footer", "", 'Wir verwenden <a href="/c">Cookies</a>, um die Seite zu verbessern. <button>Einverstanden</button>'), "bar"],
    ["one by its words in Turkish", foot("footer", "", '<p>ÇEREZLER KULLANIYORUZ. <a href="/c">Çerez politikası</a></p><button>Kabul et</button>'), "bar"],
    ["one by its words in Japanese, a link for its button", foot("footer", "", '当サイトはクッキーを使用しています。<a href="#">同意する</a>'), "bar"],
    ["one by its words in a <header> of a component", `${LINES}${component('<header id="bar" style="position:fixed;left:0;right:0;bottom:0;height:100px">We use cookies <button>OK</button></header>')}`, "bar"],
  ],
  "what the page pins of its own": [
    ["a side of a split screen", `<div id="side" class="pin" style="left:0;top:0;bottom:0;width:40%;background:#0b3d91"><h1>We build houses</h1><a href="/call">Call us</a></div><main style="margin-left:40%"><h2>Our work</h2>${MORE}</main>`, ""],
    ["a button beside the menu", `<div id="logo" class="pin" style="left:24px;top:24px">${LOGO}</div><div id="menu" class="pin" style="left:700px;top:24px;height:40px"><a href="/a">Work</a></div><a id="call" class="pin" href="/start" style="right:24px;top:24px;width:160px;height:40px;background:#f50">Start a project</a>${TOP}${MORE}`, ""],
    ["a header in a see-through layer over the page", `${TOP.replace("</h1>", "</h1><p>Trusted by</p><p>12,000 shops</p>")}${MORE}<div id="layer" class="all" style="pointer-events:none"><div style="height:60px;background:#fd0">${LOGO}<a href="/a">Pricing</a></div></div>`, ""],
    ["a tab bar in a <nav> at the foot", `${PAGE}<nav id="tabs" class="pin" style="left:200px;right:200px;bottom:20px;height:60px;background:#fd0"><a href="/a">Home</a><a href="/b">Cart</a></nav>`, ""],
    ["a header called has-cookie-bar", `<header id="head" class="pin has-cookie-bar" style="left:0;right:0;top:0;height:60px;background:#fff">${LOGO}</header>${TOP}${MORE}`, ""],
    ["an app's own box, three links to skip before it", `${'<a href="#main" style="position:absolute;width:1px;height:1px;overflow:hidden">Skip</a>'.repeat(3)}<div id="app" class="all" style="overflow:auto;background:#fff">${TOP}${MORE}</div>`, ""],
    ["an app's own box, a loader left under it", `<p style="margin-top:300px">Loading</p><div id="app" class="all" style="overflow:auto;background:#fff">${TOP}${MORE}</div>`, ""],
    ["an app's bar at the left and its page beside it", `<div id="bar" class="pin" style="left:0;top:0;bottom:0;width:240px;background:#0b3d91"><a href="/a">Home</a></div><div id="app" class="pin" style="left:240px;top:0;right:0;bottom:0;overflow:auto">${TOP}${MORE}</div>`, ""],
    ["slides one on the other", '<main>'.concat(...["#a00", "#0a0", "#00a"].map((color, i) => `<section id="slide-${i + 1}" class="all slide" style="z-index:${3 - i};background:${color}"><h2>Slide ${i + 1}</h2><p>More</p><a href="/go">Go</a></section>`), "</main>"), ""],
    ["a first screen the rest slides over", `<section id="first" class="all" style="background:#0b3d91"><h1>Acme moves</h1><p>One</p><p>Two</p></section><main style="position:relative;margin-top:900px;background:#fff">${TOP}${MORE}</main>`, ""],
    ["a film behind the page, by its place", `<div id="film" class="all" style="background:#0b3d91"><p>One</p><p>Two</p></div><main style="position:relative">${TOP}${MORE}</main>`, ""],
    ["a film behind the page, by its z-index", `${TOP}${MORE}<div id="film" class="all" style="z-index:-1;background:#0b3d91"><p>One</p><p>Two</p></div>`, ""],
    ["a page pinned in place under a dialog", `<div id="wall" class="all" style="background:rgba(0,0,0,.5)">${DIALOG}</div>${TOP}${MORE}`, "wall", "body{position:fixed;inset:0;overflow:hidden}"],
    ["an app's box beside a bar whose long labels are cut off", `<div style="position:absolute;left:0;top:0;width:240px;height:900px;overflow:hidden;white-space:nowrap">${"<p>A very long label that goes on under the pane of the app</p>".repeat(9)}</div><div id="app" class="pin" style="left:240px;top:0;right:0;bottom:0;overflow:auto;background:#fff">${LINES}</div>`, ""],
    ["a sheet of glass over drawn shapes, a background with the page's words over it", `${SHAPES}${BLUR}<div style="position:relative">${LINES}</div>`, ""],
    ["the same, the shapes pinned too", `<div id="shapes" class="all">${SHAPES}</div>${BLUR}<div style="position:relative">${LINES}</div>`, ""],
    ["an app's box of glass over a wallpaper", `${picture(1600, 900)}<div id="app" class="all" style="overflow:auto;backdrop-filter:blur(20px)">${LINES}</div>`, ""],
    ["a side of a split screen beside pictures that are cut off", `<div id="side" class="pin" style="left:0;top:0;bottom:0;width:38%;background:#0b3d91"><h1>We build houses</h1></div><main style="margin-left:38%;overflow:hidden"><div style="width:3000px;transform:translateX(-900px);display:flex">${picture(500, 400).repeat(6)}</div></main>`, ""],
    ["a panel over a map of the whole screen", `${picture(1600, 900)}<div id="panel" class="pin" style="left:16px;top:16px;width:380px;height:600px;background:#fff">Search a place</div>`, ""],
    ["a dial and a panel low over a game", `${MAP}${PANEL}${DIAL}`, ""],
    ["a map's own notes and a scale at its foot, the map no box of its own", `<canvas width="1600" height="900" style="display:block"></canvas><div id="notes" class="pin" style="right:0;bottom:0;width:300px;height:30px">© The map's makers</div><div id="scale" class="pin" style="left:20px;bottom:30px;width:160px;height:24px">0 200 m</div>`, ""],
    ["a panel beside a drawing with words on it", `<h1>Nets</h1>${picture(1600, 760)}<p style="position:absolute;left:800px;top:400px">14</p><div id="side" class="pin" style="left:12px;bottom:60px;width:170px;height:240px"><button>Mix</button><p>Faces: 14</p></div>`, ""],
    ["panels in one layer over a map drawn in two, lines drawn over all of it, and pins on it", `${MAP}<div id="layer" style="position:fixed;inset:0;pointer-events:none">${ROADS}<div style="position:absolute;left:16px;top:16px;width:380px;height:300px;background:#fff"><h1>Trams now</h1></div><div style="position:absolute;right:16px;bottom:16px;width:300px;height:120px;background:#fff">234 on the road</div></div>`, ""],
    ["a button beside the menu, over a banner", `${picture(1600, 400)}${CALL}${MORE}`, ""],
    ["a button beside the menu, over the blank upper edge of large letters", `<h1 style="margin:44px 0 0;font:300px/1 sans-serif;white-space:nowrap">ACMEACME</h1>${CALL}${MORE}`, ""],
    ["a button beside the menu, over a search kept hidden", `<div style="position:absolute;left:0;top:20px;width:1600px;visibility:hidden">${"What are you looking for ".repeat(9)}</div>${CALL}${TOP}${MORE}`, ""],
    ["a see-through bar under a line of news, over a banner", `<div style="height:40px">Free shipping</div>${picture(1600, 400)}<div id="menu" class="pin" style="left:0;right:0;top:40px;height:70px;background:rgba(0,0,0,.3)">${LOGO}</div>${MORE}`, ""],
    ["a header of glass, text under it", `${LINES}<header id="bar" class="pin" style="left:0;right:0;top:0;height:70px;${GLASS}">${LOGO}</header>`, ""],
    ["a header of glass that floats and is no <header>, a menu kept hidden in it", `${LINES}<div id="bar" class="pin" style="left:20px;right:20px;top:24px;height:64px;${GLASS}">${LOGO}<div style="position:absolute;top:64px;left:0;right:0;height:400px;background:#fff;visibility:hidden"><p>Shoes</p></div></div>`, ""],
    ["one whose glass is drawn before it", `${LINES}<div id="bar" class="pin glass" style="left:100px;right:100px;top:24px;height:64px">${LOGO}<a href="/a">Work</a></div>`, "", `.glass::before{content:"";position:absolute;inset:0;z-index:-1;${GLASS}}`],
    ["one of three pieces of glass", `${LINES}<div id="bar" class="pin" style="left:20px;right:20px;top:24px;display:flex;justify-content:space-between">${["Acme", "Shop", "Start"].map((word) => `<div style="padding:14px;${GLASS}"><a href="/x">${word}</a></div>`).join("")}</div>`, ""],
    ["a layer over the page that blurs by 0 px", `${LINES}<div id="layer" class="all" style="backdrop-filter:blur(0px)"></div>`, ""],
    ["a plain <footer> at the foot, a link Cookies and a button in it", foot("footer", "", '© 2026 Acme <a href="/p">Privacy</a> <a href="/c">Cookies</a> <button>English</button>'), ""],
    ["one of Privacy and Cookies", foot("footer", "", '<a href="/p">Privacy</a> and <a href="/c">Cookies</a> <button>Top</button>'), ""],
    ["one with a button Cookie settings", foot("footer", "", '<a href="/p">Privacy</a> <button>Cookie settings</button>'), ""],
    ["one in Turkish", foot("footer", "", '<ul><li><a href="/g">Gizlilik</a></li><li><a href="/c">Çerezler</a></li></ul><button>Yukarı</button>'), ""],
    ["one in Japanese", foot("footer", "", '<a href="/p">プライバシー</a>・<a href="/c">Cookieの設定</a>・<a href="/t">利用規約</a> <button>上へ</button>'), ""],
    ["one that sets no cookies and has no button", foot("footer", "", 'We set no cookies. <a href="/a">Shop</a>'), ""],
    ["one of many links that speaks of cookies", foot("footer", "", `${["Shop", "Work", "Team", "Terms", "Help"].map((word) => `<a href="/x">${word}</a>`).join(" ")} We set no cookies. <button>Subscribe</button>`), ""],
    ["the keys of a game, each pinned by itself", `<h1>The last page</h1><p>Jump from line to line</p>${keys(["left", "right", "jump", "run"])}`, ""],
    ["the same keys in a component", `<h1>The last page</h1><p>Jump from line to line</p>${component(keys(["left", "right", "jump", "run"]))}`, ""],
    ["the keys of a game in one box", `<h1>The last page</h1><p>Jump from line to line</p>${corner("pad", "<button>left</button><button>right</button><button>jump</button>")}`, ""],
    ["the keys of a game spread along the foot of the screen", `<h1>The last page</h1>${["left", "jump", "right"].map((name, i) => `<button id="${name}" class="pin" style="left:${60 + i * 500}px;bottom:20px;width:74px;height:74px;background:#222;color:#fff">${name}</button>`).join("")}`, ""],
    ["the keyboard of a game of words", `<h1>Five letters</h1><p>Guess the word</p><div id="keyboard" class="pin" style="left:400px;right:400px;bottom:0;height:200px;background:#eee">${[..."QWERTYUIOPASDFGHJKLZXCVBNM"].map((letter) => `<button>${letter}</button>`).join("")}</div>`, ""],
    ["the keys of a calculator", `<h1>Calculator</h1><p>It answers as you type</p>${corner("pad", [..."789÷456×123−0.=+"].map((key) => `<button>${key}</button>`).join(""))}`, ""],
    ["four keys of one letter each, X among them", `<h1>The last page</h1><p>Jump from line to line</p>${corner("pad", [..."ABXY"].map((key) => `<button>${key}</button>`).join(""))}`, ""],
    ["a panel over a map with a search and two filters that each close", `${MAP}<div id="panel" class="pin" style="left:60px;top:200px;width:300px;height:500px;background:#fff"><input placeholder="Search a place"><p>Open now <button>×</button></p><p>Bikes <button>×</button></p></div>`, ""],
    ["cards in a clear layer over a map, a tip among them that closes", `${MAP}${LAYER(`<div id="cards" style="position:absolute;left:0;top:0;bottom:0;width:360px">${["Roads", "Trams"].map((name) => `<div style="margin:16px;height:200px;background:#fff">${name} <button>Mix</button></div>`).join("")}<div style="margin:16px;height:80px;background:#fff">Scroll to zoom <button>×</button></div></div>`)}`, ""],
    ["the field of a chat at the foot, a little above the edge", `${PAGE}<div id="ask" class="pin" style="left:400px;right:400px;bottom:32px;height:56px;background:#eee"><input placeholder="Ask anything"></div>`, ""],
    ["one beside a menu, its button a picture, with a line on what it is", `<div id="menu" class="pin" style="left:0;top:0;bottom:0;width:260px;background:#eee"><a href="/">New chat</a></div><main style="margin-left:260px">${TOP}${MORE}</main><div id="ask" class="pin" style="left:260px;right:0;bottom:0;height:110px;background:#fff"><textarea placeholder="Ask anything"></textarea><button aria-label="Send">${picture(20, 20)}</button><p>It can make mistakes, so look at what it says.</p></div>`, ""],
    ["one whose field is no form's, as an editor's is", `${PAGE}${footBar('<div contenteditable="true">Write a message</div>')}`, ""],
    ["a bar at the foot with the page's main button that speaks of an application", `${PAGE}${footBar("<button>Start your application</button>")}`, ""],
    ["an app's tabs in Turkish, one of them what is approved and one its settings", `${PAGE}${footBar(["Ana sayfa", "Talepler", "Onaylar", "Ayarlar"].map((name) => `<a href="/x">${name}</a>`).join(" "))}`, ""],
    ["buttons for an app's tabs in German, two of them answers by their words", `${PAGE}${footBar(["Neu", "Akzeptiert", "Abgelehnt", "Einstellungen"].map((name) => `<button>${name}</button>`).join(""))}`, ""],
    ["the same in Chinese", `${PAGE}${footBar(["已接受", "待处理", "设置"].map((name) => `<button>${name}</button>`).join(""))}`, ""],
    ["a panel and a dial over a map laid out of pictures", `${TILES}${PANEL}${DIAL}`, ""],
    ["a tab bar of icons alone", `${PAGE}${footBar(["/", "/find", "/me"].map((href) => `<a href="${href}">${picture(24, 24)}</a>`).join(" "))}`, ""],
    ["a rounded one in the middle, a little above the edge", `${PAGE}<div id="dock" class="pin" style="left:600px;right:600px;bottom:16px;height:64px;border-radius:32px;background:#111">${["Home", "Search", "You"].map((word) => `<button>${word}</button>`).join("")}</div>`, ""],
    ["a bar at the foot with the page's main button", `${PAGE}${footBar("<button>Cast off</button>")}`, ""],
    ["one with the tabs of an app in a <div>, each a picture and a word", `${PAGE}${footBar(["Home", "Search", "You"].map((word) => `<a href="/x">${picture(20, 20)}${word}</a>`).join(" "))}`, ""],
    ["a tab bar in a <nav> called has-cookiebar", foot("nav", "has-cookiebar", '<a href="/a">Home</a> <button>Search</button>'), ""],
    ["a bar at the foot with the page's main button, a form's", `${PAGE}${footBar('<form action="/go"><input type="submit" value="Start the quiz"></form>')}`, ""],
    ["one with a price beside its button", `${PAGE}${footBar("<span>€12.90</span> <button>Add to cart</button>")}`, ""],
    ["one with the price before and the price now", `${PAGE}${footBar("<s>249,00 TL</s> <b>199,00 TL</b> <button>Sepete ekle</button>")}`, ""],
    ["an app's tabs, one of them its settings and one what is accepted", `${PAGE}${footBar("<button>Accepted</button><button>Waiting</button><button>Settings</button>")}`, ""],
    ["a scale over a map in a page whose margin makes it a little taller than the screen", `${BARE}${SCALE}`, "", "body{margin:8px}"],
    ["a scale over a map beside a list", `<div style="display:flex"><aside style="width:480px;height:900px">${"<p>A place</p>".repeat(9)}</aside><canvas width="1120" height="900" style="background:#dfe8d8"></canvas></div>${SCALE}`, ""],
    ["a dial over a map laid out of pictures by no library known", `${TILES.replace("leaflet-container", "map")}${DIAL}`, ""],
    ["a scale over a map one cannot scroll, its sheet begun below the screen", `${BARE}<div style="position:absolute;left:400px;top:860px;width:800px;height:700px;background:#fff">Stops</div>${SCALE}`, "", "html,body{height:100%;overflow:hidden}"],
    ["two rows of two keys of a game", `<h1>The last page</h1><p>Jump from line to line</p>${[["up", 1400, 110], ["down", 1400, 20], ["a", 1490, 110], ["b", 1490, 20]].map(([id, left, bottom]) => `<button id="${id}" class="pin" style="left:${left}px;bottom:${bottom}px;width:74px;height:74px">${id}</button>`).join("")}`, ""],
  ],
};

test("a page's first screen is without what lies over it, a consent wall on a page of few words too, and with what the page pins of its own: a side of a split screen, a button beside the menu, a header in a layer over the page, one of glass, slides and an app's own box", { skip: noBrowser }, async (t) => {
  setTimeLimit(240_000);
  await withTab(t, async ({ cdp, ask, show }) => {
    const wrong = [];
    for (const [kind, rows] of Object.entries(PINNED)) {
      for (const [what, body, wanted, style] of rows) {
        await show(page(body, style));
        const { width, viewportHeight } = await metrics(cdp);
        await hideOverlays(cdp, width, viewportHeight);
        const hidden = await ask(HIDDEN);
        if (hidden !== wanted) wrong.push(`${kind}, ${what}: ${hidden || "nothing"} hidden instead of ${wanted || "nothing"}`);
      }
    }
    assert.deepEqual(wrong, []);
  });
});

// Each row: what holds the page, its body, whether it is let go, and its style.
const HOLD = "html,body{overflow:hidden;height:100%}";
const HELD = [
  ["a wall", `${PAGE}<div class="all" style="background:rgba(0,0,0,.5)"></div>`, true],
  ["a wall, the page pinned in place", `${PAGE}<div class="all" style="background:rgba(0,0,0,.5)"></div>`, true, "body{position:fixed;inset:0;overflow:hidden}"],
  ["a <dialog> of the browser's own", `${PAGE}<dialog>Cookies</dialog><script>document.querySelector("dialog").showModal()</script>`, true],
  ["one of them at the top edge", `${PAGE}<dialog style="margin-top:0;height:60px">Cookies</dialog><script>document.querySelector("dialog").showModal()</script>`, true],
  ["a small dialog without a backdrop", `${PAGE}<div class="pin" style="left:600px;top:300px;width:400px;height:300px;background:#fff">Cookies</div>`, true],
  ["a bar at the foot", `${PAGE}<div class="pin" style="left:0;right:0;bottom:0;height:120px;background:#111">Cookies</div>`, true],
  ["a small box in the corner", `${PAGE}<div class="pin" style="right:24px;bottom:24px;width:420px;height:200px;background:#111">Cookies</div>`, true],
  ["a wall in a component", `${PAGE}<x-wall></x-wall><script>document.querySelector("x-wall").attachShadow({ mode: "open" }).innerHTML = '<div style="position:fixed;inset:0;background:rgba(0,0,0,.5)"></div>'</script>`, true],
  ["nothing over it", PAGE, false],
  ["a header and a side bar alone", `${PAGE}<div class="pin" style="left:0;top:0;bottom:0;width:240px;background:#eee">Menu</div>`, false],
  ["a pane of its own that scrolls, a chat bubble beside it", `${HEAD}<main style="height:100%;overflow:auto">${TOP}${MORE}</main><div class="pin" style="right:24px;bottom:24px;width:300px;height:200px;background:#0a0">Chat</div>`, false],
  ["a page that is not held, a wall over it", `${PAGE}<div class="all" style="background:rgba(0,0,0,.5)"></div>`, false, ""],
];

// What a pinned box says is read while nothing else of the run is heard: a bar of 999
// long texts took 29 s, and 20,000 bars, each in the other, 10. Each text is read to its
// first 2,000 characters, and 50 bars at the screen's foot.
test("what the boxes a page pins say is read to its bounds: one of a thousand long texts, and thousands at the screen's foot", () => {
  const styles = [["fixed", "auto", "1", "rgb(0, 0, 0)", "none", "none"], ["static", "auto", "1", "rgb(0, 0, 0)", "none", "none"]];
  for (const [what, bars, texts, length] of [["one bar of 999 texts", 1, 999, 30_000], ["20,000 bars", 20_000, 1, 12]]) {
    const strings = ["DIV", "#text", ...Array.from({ length: 50 }, (_, i) => `${String.fromCharCode(97 + (i % 26))}${i} `.repeat(length / 4))];
    const nodes = { nodeName: [], parentIndex: [], nodeValue: [], attributes: [] };
    const layout = { nodeIndex: [], styles: [], bounds: [], paintOrders: [] };
    const add = (name, parent, value, top) => {
      const at = nodes.nodeName.push(name) - 1;
      for (const [list, one] of [[nodes.parentIndex, parent], [nodes.nodeValue, value], [nodes.attributes, []], [layout.nodeIndex, at], [layout.styles, styles[name]], [layout.bounds, [0, top, 1200, 800 - top]], [layout.paintOrders, at]]) list.push(one);
      return at;
    };
    for (let bar = 0, at = -1; bar < bars; bar++) {
      at = add(0, at, -1, 700);
      for (let i = 0; i < texts; i++) add(1, at, 2 + (i % 50), 720);
    }
    const started = Date.now();
    overlaysOf({ nodes, layout }, strings, (i, k) => layout.styles[i][k] || "", 1200, 800, { open: 1, ends: true, tiles: 1 });
    assert.ok(Date.now() - started < 5_000, `${what}: ${Date.now() - started} ms`);
  }
});

test("a page kept from scrolling is let go under a wall, a dialog of the browser's own, a small one and a bar at the foot, and stays as it is where nothing lies over it or it scrolls in a pane of its own", { skip: noBrowser }, async (t) => {
  await withTab(t, async ({ cdp, ask, show }) => {
    const wrong = [];
    for (const [what, body, wanted, style = HOLD] of HELD) {
      await show(page(body, style));
      const freed = await freeScroll(cdp);
      const down = await ask("scrollTo(0, 700), new Promise((r) => requestAnimationFrame(() => r(scrollY > 600)))");
      if (freed !== wanted || down !== (wanted || !style)) wrong.push(`${what}: ${freed ? "let go" : "left"}, and it ${down ? "scrolls" : "does not scroll"}`);
    }
    assert.deepEqual(wrong, []);
  });
});

// A turn of the wheel goes to what stands under the pointer: on a page that is a
// map it zooms, in a scene it moves along, and over a table in a box of its own it
// scrolls that table, which the first screen then shows from its middle. On a Mac a
// page that had gone to its top by the turn heard of it there, over what stands
// there across its whole width, so a script takes it over such a thing. up: whether
// the wheel was turned up.
test("the walk turns the wheel over no drawing, frame or list, and not at all on a page that ends with the screen, and still goes down a page they fill", { skip: noBrowser }, async (t) => {
  const count = '<script>window.turns = 0; window.ups = 0; window.deepest = 0; for (const el of document.querySelectorAll("canvas, #map, #list")) el.addEventListener("wheel", () => turns++); addEventListener("wheel", (event) => { if (event.deltaY < 0) ups++; }, { passive: true }); addEventListener("scroll", () => { deepest = Math.max(deepest, scrollY); });</script>';
  const table = (width) => `<div id="list" style="margin:0 auto;width:${width}px;height:800px;overflow:auto;background:#eee">${"<p>Row</p>".repeat(200)}</div>`;
  await withTab(t, async ({ cdp, ask, show }) => {
    for (const [what, body, goesTo, up] of [
      ["a map that is the whole page", '<canvas style="display:block;width:100vw;height:100vh"></canvas>', 0, false],
      ["a map that fills each screen of a long page", '<canvas style="display:block;width:100%;height:4000px"></canvas>', 3100, false],
      ["one drawn in an svg", '<svg id="map" style="display:block;width:100%;height:4000px"></svg>', 3100, false],
      ["a table in the middle of a long page", `${table(900)}${TOP}${MORE}`, 2500, true],
      ["one as wide as the page", `${table(1600)}${TOP}${MORE}`, 2500, false],
      // It goes one section a turn of the wheel, up too, and stands then.
      ["a table in the last section but one of a page that goes by sections", `${"<section></section>".repeat(2)}<section>${table(900)}</section><section></section><style>section { height: 900px }</style><script>addEventListener("wheel", (event) => { event.preventDefault(); scrollBy({ top: Math.sign(event.deltaY) * 900, behavior: "instant" }); }, { passive: false });</script>`, 2700, true],
      // Its own scrolling takes some seconds to come to rest, its last pixel three.
      ["a page that eases its own scrolling", `${TOP}${MORE}<script>
        let to = 0, at = 0;
        addEventListener("wheel", (event) => { event.preventDefault(); to = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, to + event.deltaY)); }, { passive: false });
        (function step() {
          if (Math.abs(to - at) <= 1 && to !== at) { at = to + 1; scrollTo(0, at); return setTimeout(() => { at = to; scrollTo(0, at); step(); }, to ? 0 : 3000); }
          if (to !== at) { at += (to - at) * 0.1; scrollTo(0, at); }
          requestAnimationFrame(step);
        })();
      </script>`, 900, true],
    ]) {
      await show(page(`${body}${count}`));
      await walk(cdp);
      const { scrollY, height } = await metrics(cdp);
      assert.deepEqual([await ask("turns"), await ask('(document.querySelector("#list") || {}).scrollTop || 0'), scrollY, await ask("ups > 0")], [0, 0, 0, up], what);
      assert.ok((await ask("deepest")) >= Math.min(goesTo, height - 900) - 2, `${what}: down to ${await ask("deepest")} of ${height}`);
    }
  });
});

// A map or a figure in 3D comes last of all, for seconds where the machine has no
// graphics chip: its words and its data are there, and the screen is still empty.
test("the first screen of a page that is a scene has it once it is drawn, with the panels its app pins over it", { skip: noBrowser }, async (t) => {
  const html = page(`<canvas id="scene" width="1600" height="900" style="display:block;width:100vw;height:100vh;background:#dfe8d8"></canvas><header style="position:absolute;left:0;top:0">${LOGO}</header>
    <div id="panel" class="pin" style="left:20px;top:200px;width:300px;height:500px;background:rgb(124,58,237);color:#fff"><h2>Roads</h2><button>Mix</button></div>
    <script>setTimeout(() => { const on = document.querySelector("#scene").getContext("2d"); for (let i = 0; i < 16; i++) { on.fillStyle = i % 2 ? "rgb(200,0,0)" : "rgb(0,0,200)"; on.fillRect(i * 100, 0, 100, 900); } }, 12000)</script>`);
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html) : res.writeHead(404).end()));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(parent, "kit"), stores: false });
  const screen = readPng(path.join(parent, "kit", "screen-01.png"));
  // At 2x: two strips of the scene, and the panel over it.
  assert.deepEqual([[1700, 1200], [1900, 1200], [100, 1200]].map(([x, y]) => screen.pixel(x, y).join()), ["0,0,200", "200,0,0", "124,58,237"]);
  assert.ok(kit.text.headings.some((heading) => heading.text === "Roads"), JSON.stringify(kit.text.headings));
});

test("a page that is a map with no link on it is read, one not drawn by the time of its first screen is told, and what is over it for a visit alone gives the brand no color and no word", { skip: noBrowser }, async (t) => {
  const button = '<button style="position:absolute;left:40px;top:40px;width:160px;height:44px;border:0;background:rgb(234,88,12);color:#fff">Plan a trip</button>';
  const html = page(`<canvas width="1600" height="900" style="display:block;width:100vw;height:100vh;background:#dfe8d8"></canvas>${button}
    <div class="pin" style="right:20px;bottom:20px;width:300px;height:150px;background:rgb(0,170,255)"><h2>Ride free in May</h2><button style="width:160px;height:44px;border:0;background:rgb(255,0,170);color:#fff">Get the app</button><button aria-label="Close">×</button></div>
    <script>const on = document.querySelector("canvas").getContext("2d"); const draw = (color) => { on.fillStyle = color; on.fillRect(0, 0, 1600, 900); }; draw("red"); on.fillStyle = "blue"; on.fillRect(0, 0, 800, 900); const sky = on.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, "rgb(223,232,216)"); sky.addColorStop(1, "rgb(120,150,190)"); setTimeout(() => draw(sky), 6000)</script>`);
  // The same as the first screen of a page that goes on is a ground, and no app.
  let home = html.replace("</body>", '<section style="height:2000px"><h2>Rides for teams</h2></section></body>');
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(home) : res.writeHead(404).end()));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const long = await makeKit(`${origin}/`, { dir: path.join(parent, "long"), stores: false });
  assert.ok(long.kit.text.headings.some((heading) => heading.text === "Rides for teams"), JSON.stringify(long.kit.text.headings));
  assert.deepEqual(long.kit.notes.filter((note) => note.includes("still next to empty")), []);
  // Nor is one still to be drawn where soft colors flow beside the words of a page that
  // ends with the screen.
  home = page(`<canvas id="ground" width="800" height="450" style="position:fixed;inset:0;width:100%;height:100%"></canvas>
    <main style="position:relative;width:600px;margin:0 auto;padding-top:300px;text-align:center"><h2>Rides for teams</h2><a href="/">Join the waitlist</a></main>
    <script>const pen = ground.getContext("2d"); (function next() { const sky = pen.createLinearGradient(0, 0, 800 * (1 + Math.sin(performance.now() / 1000)), 450); sky.addColorStop(0, "rgb(255, 217, 194)"); sky.addColorStop(1, "rgb(191, 227, 255)"); pen.fillStyle = sky; pen.fillRect(0, 0, 800, 450); requestAnimationFrame(next); })();</script>`);
  const flows = await makeKit(`${origin}/`, { dir: path.join(parent, "flows"), stores: false });
  assert.ok(flows.kit.text.headings.some((heading) => heading.text === "Rides for teams"), JSON.stringify(flows.kit.text.headings));
  assert.deepEqual(flows.kit.notes.filter((note) => note.includes("still next to empty")), []);
  home = html;
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(parent, "kit"), stores: false });
  const colors = kit.colors.map(({ hex }) => hex);
  assert.ok(colors.includes("#ea580c"), `the page's own: ${colors}`);
  for (const other of ["#ff00aa", "#00aaff"]) assert.ok(!colors.includes(other), `${other} of the offer: ${colors}`);
  assert.ok(!JSON.stringify(kit.text).includes("Ride free"), JSON.stringify(kit.text));
  assert.equal(kit.notes.filter((note) => note.startsWith("The map, game or scene that the first screen is was still next to empty when screen-01.png was taken")).length, 1, JSON.stringify(kit.notes));
});

test("a page of one screen without a link or a picture is read once it has something to use or some words to read, the same at three looks; not while it says it is loading, under a cookie bar, or while what it says goes on changing", { skip: noBrowser }, async (t) => {
  const maker = '<h1>Password maker</h1><output>k3-Xw9</output><input type="range"><button>Copy</button>';
  await withTab(t, async ({ cdp, show }) => {
    for (const [what, body, answer] of [
      ["a tool of words, a slider and a button", maker, "content"],
      ["the same in an element of its own kind", component(maker), "content"],
      ["some words alone", "<h1>The last page</h1><p>Jump from line to line until the book ends.</p>", "content"],
      ["some words in Japanese", "<p>毎日の練習をここに書き留めましょう。忘れないうちに。</p>", "content"],
      ["one word", "<h1>Acme</h1>", "no time"],
      ["a button beside a line that it is loading", "<p>Loading…</p><button>Cancel</button>", "no time"],
      ["a cookie bar over nothing", '<div style="position:fixed;left:0;right:0;bottom:0;height:120px">This site sets cookies to remember what you chose. <button>OK</button></div>', "no time"],
      ["a button before the rest of an app", '<button>Theme</button><p id="rest"></p><script>let n = 0; setInterval(() => { rest.textContent = `Step ${++n}`; }, 300)</script>', "no time"],
      ["words nobody sees", '<p style="opacity:0">Jump from line to line until the book ends, and then begin again.</p>', "no time"],
    ]) {
      await show(`<!doctype html><title>A page</title>${body}`);
      // The wait ends where a run has 50 s left: six seconds from here.
      setTimeLimit(56_000);
      assert.equal(await waitForContent(cdp), answer, what);
    }
  });
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>Keys</title><style>button{background:#7c3aed;color:#fff;border:0;padding:12px 30px}</style>${maker}`) : res.writeHead(404).end()));
  t.after(() => server.close());
  setTimeLimit(120_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "easybrandkit-tool-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(dir, "kit"), stores: false });
  assert.equal(kit.text.headings[0].text, "Password maker");
  assert.ok(kit.colors.some((color) => color.hex === "#7c3aed"), JSON.stringify(kit.colors));
});

// What an app shows while it starts: what it says, beside a sign that moves, and the grey
// bars that stand in for what is to come. A page that says few words all its life, or never
// the same twice, looks much like it.
test("the screen an app starts on is no content, whatever it says beside a sign that turns, and nor are the grey bars under its first buttons; a page of a few words is after ten looks, and one whose words never stand still after eight", { skip: noBrowser }, async (t) => {
  const MOVES = "<style>@keyframes turn { to { transform: rotate(360deg) } } @keyframes fade { 50% { opacity: .4 } }</style>";
  const STARTS = "<h1>Setting up your workspace</h1><p>This usually takes less than a minute. Please keep this tab open.</p>";
  const fades = "animation:fade 1.5s infinite";
  const bars = (attributes) => `<button>Menu</button>${`<div ${attributes}></div>`.repeat(3)}`;
  const wrong = [];
  await withTab(t, async ({ cdp, show }) => {
    for (const [what, body, answer] of [
      ["words beside a ring that turns", `${MOVES}<div style="width:40px;height:40px;border:4px solid #ccc;border-top-color:#06c;border-radius:50%;animation:turn 1s linear infinite"></div>${STARTS}`, "no time"],
      ["beside one its svg turns", `<svg width="40" height="40" viewBox="0 0 40 40"><path d="M20 4a16 16 0 0 1 16 16" stroke="#06c" fill="none"><animateTransform attributeName="transform" type="rotate" from="0 20 20" to="360 20 20" dur="1s" repeatCount="indefinite"/></path></svg>${STARTS}`, "no time"],
      ["beside three dots that fade", `${MOVES}<p>${`<i style="display:inline-block;width:8px;height:8px;background:#06c;${fades}"></i> `.repeat(3)}</p>${STARTS}`, "no time"],
      ["beside a thin bar that does", `${MOVES}<div style="width:240px;height:4px;background:#06c;${fades}"></div>${STARTS}`, "no time"],
      ["grey bars that fade under an app's first button", `${MOVES}${bars(`style="height:60px;margin:16px;background:#eee;${fades}"`)}`, "no time"],
      ["the same that stand still, by their name", bars('class="card-skeleton" style="height:60px;margin:16px;background:#eee"'), "no time"],
      ["a button that fades beside some words", `${MOVES}<p>Jump from line to line until the book ends.</p><button style="${fades}">Start</button>`, "content"],
      ["a name, and when it opens by a clock", '<h1>Driftwood</h1><p>Opens in <b id="clock"></b></p><script>setInterval(() => { clock.textContent = new Date().toISOString().slice(11, 19); }, 250)</script>', "content"],
      ["a headline that types itself beside a button", '<h1 id="line"></h1><button>Start</button><script>let n = 0; setInterval(() => { line.textContent = "Lamps for every room of the house".slice(0, n++ % 33); }, 200)</script>', "content"],
    ]) {
      await show(`<!doctype html><title>A page</title>${body}`);
      // The wait ends where a run has 50 s left: some seconds from here.
      setTimeLimit(answer === "content" ? 66_000 : 54_000);
      const said = await waitForContent(cdp);
      if (said !== answer) wrong.push(`${what}: ${said}`);
    }
  });
  assert.deepEqual(wrong, []);
});

test("a small figure on a flat ground is in the first screen, and the note on a scene next to empty is true of it", { skip: noBrowser }, async (t) => {
  const CUBE = '[["230, 120, 60", "0,-50 43,-25 0,0 -43,-25"], ["180, 80, 40", "-43,-25 0,0 0,50 -43,25"], ["250, 170, 90", "43,-25 0,0 0,50 43,25"]].forEach(([color, side]) => { pen.fillStyle = "rgb(" + color + ")"; pen.beginPath(); for (const at of side.split(" ")) pen.lineTo(...at.split(",").map((n, k) => 1 * n + [800, 450][k])); pen.fill(); });';
  const html = page(`<canvas id="scene" width="1600" height="900" style="display:block;width:100vw;height:100vh;background:#101828"></canvas><h1 style="position:absolute;left:40px;top:40px;color:#fff">Cubes at rest</h1><script>const pen = scene.getContext("2d"); ${CUBE}</script>`);
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html) : res.writeHead(404).end()));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.equal(readPng(path.join(parent, "kit", "screen-01.png")).pixel(1570, 930).join(), "180,80,40");
  assert.deepEqual(kit.notes.filter((note) => note.includes("next to empty")), ["The map, game or scene that the first screen is was still next to empty when screen-01.png was taken: where that picture lacks it, it was not drawn yet, and a computer with a graphics chip draws it sooner."]);
});

test("a page of one screen under a wall of another color has its own ground and colors", { skip: noBrowser }, async (t) => {
  await withTab(t, async ({ cdp, show }) => {
    await show(page(`${HEAD}<h1 style="margin-top:200px">Acme for teams</h1><div class="all" style="background:rgb(124,58,237)"><p>Choose your country</p></div>`));
    const { width, height, viewportHeight } = await metrics(cdp);
    const { brand } = await findLogos(cdp, "https://acme.test/", width, height, "Acme", viewportHeight);
    assert.equal(brand.background, "#ffffff");
    assert.ok(!brand.colors.some(({ hex }) => hex === "#7c3aed"), JSON.stringify(brand.colors));
  });
});

test("a popup near the top and a cookie bar in a <footer>, neither told as one, give the brand no color and no font", { skip: noBrowser }, async (t) => {
  const button = (color) => `<button style="width:160px;height:44px;border:0;background:${color};color:#fff">OK</button>`;
  const bar = foot("footer", "", `<p>This site uses cookies</p>${button("rgb(0,170,255)")}`);
  const offer = popup(NEAR_TOP, `<h2 style="font-family:Georgia">Join our newsletter</h2>${button("rgb(255,0,170)")}`);
  await withTab(t, async ({ cdp, show }) => {
    await show(page(`${bar}<a href="/start" style="width:160px;height:44px;background:rgb(234,88,12);color:#fff">Start now</a>${BLUR}${offer}`, "h1{font-family:Verdana}"));
    const { width, height, viewportHeight } = await metrics(cdp);
    const { brand } = await findLogos(cdp, "https://acme.test/", width, height, "Acme", viewportHeight);
    const colors = brand.colors.map(({ hex }) => hex);
    assert.ok(colors.includes("#ea580c"), `the page's own: ${colors}`);
    for (const other of ["#ff00aa", "#00aaff", "#cc0000", "#111111"]) assert.ok(!colors.includes(other), `${other} of what lies over it: ${colors}`);
    assert.ok(!JSON.stringify(brand.fonts).includes("Georgia"), JSON.stringify(brand.fonts));
  });
});

test("a kit of a page under a dialog that dims it by its shadow has the page's own colors and logo, nothing of the dialog, and on its first screen what the cut of the logo had hidden", { skip: noBrowser }, async (t) => {
  // The header floats over a line of the page, and only the logo in it tells it
  // from a box of somebody else's. A yellow box stands 2 px beside the logo, so
  // the cut hides it. The dialog is purple.
  const html = page(
    `<p style="position:absolute;left:800px;top:60px;margin:0">Save the date</p><div class="bar"><a class="brand" href="/">${svg("rgb(10,60,160)", 120, 30)}</a><nav class="by">Products</nav><a class="book" href="/book">Book a demo</a></div>${TOP}${MORE}<div class="box" role="dialog"><h2>Get 20% off</h2><a href="/claim">Claim</a></div>`,
    `.bar{position:fixed;left:200px;right:200px;top:40px;height:80px;background:rgb(0,190,190)}
    .brand{position:absolute;left:20px;top:20px;height:30px}
    .by{position:absolute;left:142px;top:20px;width:200px;height:30px;background:rgb(255,220,0)}
    .book{position:absolute;left:900px;top:18px;width:180px;height:44px;background:rgb(234,88,12);color:#fff}
    .box{position:fixed;left:350px;top:200px;width:900px;height:500px;background:rgb(124,58,237);box-shadow:0 0 0 100vmax rgba(0,0,0,.6);z-index:9}
    .box a{width:180px;height:44px;background:rgb(255,0,170);color:#fff}`,
  );
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html) : res.writeHead(404).end()));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => [logo.where, logo.background, logo.color]), [["header", "#00bebe", "#0a3ca0"]]);
  const colors = kit.colors.map((color) => color.hex);
  for (const own of ["#00bebe", "#ea580c"]) assert.ok(colors.includes(own), `the bar's own: ${colors}`);
  assert.deepEqual(kit.text.ctas, ["Book a demo"]);
  for (const own of ["#7c3aed", "#ff00aa"]) assert.ok(!colors.includes(own), `the dialog's: ${colors}`);
  assert.deepEqual(kit.text.headings.map((heading) => heading.text), ["Acme for teams", "Plans that grow"]);
  const screen = readPng(path.join(parent, "kit", "screen-01.png"));
  // At 2x: the box beside the logo, the bar, and the page where the dialog was.
  assert.deepEqual([[900, 135], [1400, 100], [1600, 900], [100, 1700]].map(([x, y]) => screen.pixel(x, y).join()), ["255,220,0", "0,190,190", "255,255,255", "255,255,255"]);
});
