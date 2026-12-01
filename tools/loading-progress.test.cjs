const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function setup() {
  const attributes = {};
  const bar = { hidden: true, firstElementChild: { style: {} },
    classList: { toggle(name, value) { bar[name] = value; } },
    setAttribute(k, v) { attributes[k] = v; }, removeAttribute(k) { delete attributes[k]; } };
  const code = fs.readFileSync('viewer/viewer.js', 'utf8');
  const context = vm.createContext({ $: () => bar, Uint8Array });
  vm.runInContext(code.slice(code.indexOf('let activePdfLoads ='), code.indexOf('// Every openPdf()')), context);
  return { context, bar, attributes };
}
test('nested/stale loads cannot hide an active progress bar; completion is idempotent', () => {
  const { context: c, bar } = setup();
  const a = c.startPdfLoading(), b = c.startPdfLoading();
  assert.equal(bar.hidden, false);
  assert.equal(bar.indeterminate, true);
  a(); a();
  assert.equal(bar.hidden, false);
  b();
  assert.equal(bar.hidden, true);
});
test('streamed bytes preserved and known length updates accessible progress', async () => {
  const { context: c, attributes } = setup();
  c.startPdfLoading();
  const response = new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Length': '4' } });
  const bytes = await c.readPdfResponse(response);
  assert.deepEqual([...new Uint8Array(bytes)], [1, 2, 3, 4]);
  assert.equal(attributes['aria-valuenow'], 100);
  c.showPdfProgress();
  assert.equal(attributes['aria-valuenow'], undefined);
});
