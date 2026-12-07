'use strict';
/* Loads site/kids.js outside a browser, for the tests: only its word-effect functions are used. */
const fs = require('fs'), path = require('path'), vm = require('vm');
function loadKids(file = path.join(__dirname, '..', 'site', 'kids.js')) {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8') + ';globalThis.kids = kids;', ctx);
  return ctx.kids;
}
module.exports = { loadKids };
