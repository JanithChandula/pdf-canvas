const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('video/clipboard.js', 'utf8');

test('a promised PNG clipboard write resolves after the frame is ready', async () => {
  let received;
  class ClipboardItem { constructor(items) { this.items = items; } }
  const context = {
    ClipboardItem,
    Blob,
    fetch: async () => ({ blob: async () => new Blob(['png-frame'], {type:'image/png'}) }),
    navigator: { clipboard: { async write(items) { received = await items[0].items['image/png']; } } },
  };
  vm.runInNewContext(source, context);
  const session = context.sidePDFClipboard.begin();
  const result = await session.complete('data:image/png;base64,cG5n');
  assert.equal(result.ok, true);
  assert.equal(received.type, 'image/png');
  assert.equal(received.size, 9);
});

test('an unavailable clipboard reports failure without throwing or blocking capture', async () => {
  const context = {
    Blob,
    fetch: async () => ({ blob: async () => new Blob(['png'], {type:'image/png'}) }),
    navigator: {},
  };
  vm.runInNewContext(source, context);
  const result = await context.sidePDFClipboard.begin().complete('data:image/png;base64,cG5n');
  assert.equal(result.ok, false);
  assert.match(result.error, /unavailable/i);
});
