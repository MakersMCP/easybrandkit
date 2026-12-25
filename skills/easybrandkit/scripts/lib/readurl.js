"use strict";

// How the kit reads an address, in one place for each file that does: the
// one given and each one a run opens (address.js), and each one it tells of
// (signed.js). It opens nothing and looks no name up.

const { domainToASCII, domainToUnicode } = require("url");

// Whether a host has a label of broken punycode: one that starts with xn--
// and does not decode to a name that is written back as that label, as
// xn--a, xn--, xn--zz, or xn--a-, which decodes to a. The URL parser of
// Node.js 22.22 refuses such a host, that of Node.js 22.23 reads xn--a- as
// a host, and that of Node.js 24 keeps each as it is written, and the
// browser reads them all the same: the kit reads each as no address, so its
// rule is the same whatever Node.js it runs on. A label that decodes, as
// xn--bcher-kva, is the name it stands for.
const brokenPunycode = (host) =>
  String(host)
    .split(".")
    .some((label) => {
      if (!/^xn--/i.test(label)) return false;
      const name = domainToUnicode(label);
      return !name || /^xn--/i.test(name) || domainToASCII(name) !== label.toLowerCase();
    });

// A web address as the URL parser here reads it, or null for one it cannot
// read: one whose host has a label of broken punycode is not read either.
function readUrl(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    return null;
  }
  return brokenPunycode(url.hostname) ? null : url;
}

module.exports = { brokenPunycode, readUrl };
