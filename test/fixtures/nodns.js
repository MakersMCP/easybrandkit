"use strict";

// Loaded with --require before the kit: every name the kit looks up is not
// found, at once, so a test that gives many names asks no DNS server and
// waits for none.

const dns = require("node:dns");

const notFound = (host) => Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND", hostname: host });
dns.promises.lookup = async (host) => {
  throw notFound(host);
};
dns.lookup = (host, options, callback) => {
  const done = typeof options === "function" ? options : callback;
  process.nextTick(() => done(notFound(host)));
};
