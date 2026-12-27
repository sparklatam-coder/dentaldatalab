import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../src/analytics.mjs', import.meta.url), 'utf8');
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.listeners = {}; this.dataset = {}; this.status = { textContent: '' }; }
  append(...items) { this.children.push(...items); }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  click() { this.listeners.click?.(); }
  setAttribute() {}
  focus() { this.focused = true; }
  set innerHTML(value) { this.markup = value; this.buttons = ['denied', 'granted'].map(choice => { const b = new Element('button'); b.dataset.choice = choice; return b; }); }
  querySelectorAll() { return this.buttons || []; }
  querySelector() { return this.status; }
}
function view(choice, opts = {}) {
  const state = { choice, reloads: 0 };
  const footer = new Element('footer'), body = new Element('body'), head = new Element('head');
  const document = { readyState: 'complete', referrer: 'https://search.example/private?q=secret', body, head, createElement: tag => new Element(tag), querySelector: () => footer, getElementById: id => body.children.find(x => x.id === id) };
  const location = { hostname: opts.host || 'dentaldatalab.com', origin: 'https://dentaldatalab.com', pathname: '/clinics/private-detail/', reload: () => state.reloads++ };
  const localStorage = { getItem: () => state.choice, setItem: (_key, value) => { if (opts.failSave) throw new Error('blocked'); state.choice = value; } };
  const window = {};
  vm.runInNewContext(source, { document, location, localStorage, window, URL, encodeURIComponent });
  return { state, footer, body, head, window };
}
test('no Google tag before choice or after refusal; choice can be changed', () => {
  const first = view(null);
  assert.equal(first.head.children.length, 0);
  assert.equal(first.body.children.length, 1);
  first.body.children[0].buttons[0].click();
  assert.equal(first.state.choice, 'denied');
  assert.equal(first.state.reloads, 1);
  const denied = view('denied');
  assert.equal(denied.head.children.length, 0);
  assert.equal(denied.body.children.length, 0);
  denied.footer.children[0].click();
  denied.body.children[0].buttons[1].click();
  assert.equal(denied.state.choice, 'granted');
  assert.equal(denied.state.reloads, 1);
});
test('granted payload uses category and referrer origin, and withdrawal stops next load', () => {
  const granted = view('granted');
  assert.equal(granted.head.children.length, 1);
  assert.equal(new URL(granted.head.children[0].src).hostname, 'www.googletagmanager.com');
  const calls = granted.window.dataLayer.map(args => Array.from(args));
  assert.equal(calls[0][0], 'set');
  assert.equal(calls[1][0], 'js');
  const defaults = calls[0][1];
  assert.equal(defaults.page_location, 'https://dentaldatalab.com/clinics/');
  assert.equal(defaults.page_referrer, 'https://search.example/');
  assert.equal(defaults.page_title, 'Dental Data Lab');
  assert.equal(defaults.send_page_view, false);
  const config = calls.find(args => args[0] === 'config')[2];
  const page = calls.find(args => args[0] === 'event' && args[1] === 'page_view')[2];
  assert.equal(config.send_page_view, false);
  assert.equal(page.page_location, 'https://dentaldatalab.com/clinics/');
  assert.equal(page.page_referrer, 'https://search.example/');
  assert.equal(page.page_title, 'Dental Data Lab');
  assert.doesNotMatch(JSON.stringify(calls), /private|secret/);
  granted.footer.children[0].click();
  granted.body.children[0].buttons[0].click();
  assert.equal(granted.state.choice, 'denied');
  assert.equal(granted.state.reloads, 1);
  assert.equal(view('denied').head.children.length, 0);
});
test('blocked storage and non-production host do not load the tag', () => {
  const blocked = view(null, { failSave: true });
  blocked.body.children[0].buttons[1].click();
  assert.ok(blocked.body.children[0].status.textContent);
  assert.equal(blocked.state.reloads, 0);
  assert.equal(blocked.head.children.length, 0);
  assert.equal(view('granted', { host: 'localhost' }).head.children.length, 0);
});
