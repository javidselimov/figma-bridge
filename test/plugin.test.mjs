// The Figma half, run in node:vm against a stub document (helpers/figma-stub.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { COMMANDS } from '../bridge/lib/commands.mjs';
import { loadPlugin } from './helpers/figma-stub.mjs';
import { sampleDoc } from './helpers/sample-doc.mjs';

const fresh = () => loadPlugin(sampleDoc());

test('ping reports file, page and protocol', async () => {
  const answer = await fresh().run('ping');
  assert.equal(answer.file, 'Sample file');
  assert.equal(answer.page.name, 'Screens');
  assert.equal(answer.protocol, 1);
});

test('screens: frames on the page and inside sections, nothing else', async () => {
  const { screens, count } = await fresh().run('screens', {});
  assert.equal(count, 3);
  assert.deepEqual(screens, [
    { id: '1:1', name: 'Home', type: 'FRAME', page: 'Screens', width: 1440, height: 3200 },
    { id: '1:11', name: 'Login', type: 'FRAME', page: 'Screens', section: 'Flows', width: 375, height: 812 },
    { id: '1:12', name: 'Card', type: 'INSTANCE', page: 'Screens', section: 'Flows', width: 320, height: 200 },
  ]);
});

test('screens across the whole document includes component sets', async () => {
  const { screens } = await fresh().run('screens', { page: '*' });
  assert.deepEqual(
    screens.map((s) => `${s.page}/${s.name}`),
    ['Screens/Home', 'Screens/Login', 'Screens/Card', 'Settings page/Settings', 'Settings page/Button']
  );
});

test('png with maxEdge shrinks the scale to fit the longest edge', async () => {
  const plugin = fresh();
  const answer = await plugin.run('png', { id: '1:1', scale: 2, maxEdge: 1568 });
  assert.ok(Math.abs(answer.scale - 0.49) < 0.001, String(answer.scale));
  assert.equal(answer.requestedScale, 2);
  assert.equal(answer.maxEdge, 1568);
  assert.equal(answer.height, 1568);
  assert.equal(answer.width, 706);
  assert.equal(answer.sourceWidth, 1440);
  assert.equal(answer.sourceHeight, 3200);
  assert.deepEqual(answer.children, [
    { id: '1:2', name: 'Title', type: 'TEXT' },
    { id: '1:3', name: 'Mixed copy', type: 'TEXT' },
  ]);
  assert.equal(typeof answer.base64, 'string');
  assert.deepEqual(plugin.exports.at(-1).opts.constraint, { type: 'SCALE', value: answer.scale });
});

test('png without maxEdge keeps the requested scale; small nodes are never upscaled past it', async () => {
  assert.equal((await fresh().run('png', { id: '1:1', scale: 2 })).scale, 2);
  assert.equal((await fresh().run('png', { id: '1:12', scale: 2, maxEdge: 1568 })).scale, 2);
});

test('serializer output matches the snapshot taken before this feature (FR-013)', async () => {
  const expected = JSON.parse(await readFile(new URL('./fixtures/node-snapshot.json', import.meta.url), 'utf8'));
  assert.deepEqual(await fresh().run('node', { id: '1:1', depth: 3 }), expected);
});

test('a mixed fontSize is omitted rather than guessed', async () => {
  const { nodes } = await fresh().run('node', { id: '1:3', depth: 1 });
  assert.equal('fontSize' in nodes['1:3'].document.style, false);
});

function photoDoc() {
  const photo = (id, hash, visible) => ({
    id,
    name: `Photo ${id}`,
    type: 'RECTANGLE',
    absoluteBoundingBox: { x: 0, y: 0, width: 200, height: 100 },
    fills: [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL', visible }],
  });
  return {
    pages: [
      {
        id: '5:0',
        name: 'About',
        children: [
          {
            id: '5:1',
            name: 'Team',
            type: 'FRAME',
            absoluteBoundingBox: { x: 0, y: 0, width: 800, height: 600 },
            fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }],
            children: [photo('5:2', 'h1'), photo('5:3', 'h1'), photo('5:4', 'h2', false)],
          },
        ],
      },
    ],
    images: {
      h1: { bytes: [0x89, 0x50, 0x4e, 0x47, 0, 0], width: 1200, height: 600 },
      h2: { bytes: [0xff, 0xd8, 0xff, 0xe0], width: 400, height: 400 },
    },
  };
}

test('images: one entry per hash with original size and the layers that use it', async () => {
  const answer = await loadPlugin(photoDoc()).run('images', { id: '5:0' });
  assert.equal(answer.count, 2);
  const [h1, h2] = answer.images;
  assert.equal(h1.hash, 'h1');
  assert.deepEqual(h1.size, { width: 1200, height: 600 });
  assert.equal(h1.layerCount, 2);
  assert.deepEqual(h1.layers.map((l) => l.id), ['5:2', '5:3']);
  assert.equal(h2.layers[0].hidden, true);
});

test('image: original bytes by hash or by layer, with the real file type', async () => {
  const plugin = loadPlugin(photoDoc());
  const byHash = await plugin.run('image', { hash: 'h2' });
  assert.equal(byHash.ext, 'jpg');
  assert.equal(byHash.mime, 'image/jpeg');
  assert.equal(Buffer.from(byHash.base64, 'base64').length, 4);

  const byLayer = await plugin.run('image', { id: '5:2' });
  assert.equal(byLayer.hash, 'h1');
  assert.equal(byLayer.ext, 'png');
  assert.deepEqual(byLayer.layer, { id: '5:2', name: 'Photo 5:2', type: 'RECTANGLE' });

  await assert.rejects(plugin.run('image', { id: '5:1' }), /has no image fill/);
  await assert.rejects(plugin.run('image', { hash: 'nope' }), /No image with hash nope/);
  await assert.rejects(plugin.run('image', {}), /needs a hash/);
});

test('unknown nodes and commands fail with a message', async () => {
  await assert.rejects(fresh().run('node', { id: '9:9' }), /Node 9:9 not found/);
  await assert.rejects(fresh().run('nope'), /Unknown command `nope`/);
});

test('read-only: no plugin command except select writes anything (FR-018)', async () => {
  const args = {
    find: { query: 'o', page: '*' },
    node: { id: '1:1', depth: 4 },
    css: { id: '1:1' },
    text: { id: '1:1' },
    flows: { page: 'Screens' },
    svg: { id: '1:1' },
    png: { id: '1:1', maxEdge: 500 },
    images: { id: '1:1' },
    image: { hash: 'abc' },
    index: {},
    screens: { page: '*' },
    sets: { page: '*' },
    components: { page: '*' },
  };
  const plugin = loadPlugin({ ...sampleDoc(), images: { abc: { bytes: [0xff, 0xd8, 0xff], width: 1, height: 1 } } });
  plugin.figma.currentPage.selection = []; // seed through the allowed setter
  const before = plugin.writes.length;

  for (const cmd of COMMANDS.filter((c) => c.where === 'plugin' && c.name !== 'select')) {
    if (cmd.name === 'selection') continue; // needs a selection; covered below
    await assert.doesNotReject(plugin.run(cmd.name, args[cmd.name] || {}), cmd.name);
  }
  assert.equal(plugin.writes.length, before, JSON.stringify(plugin.writes.slice(before)));
});

test('select only moves the page, selection and viewport', async () => {
  const plugin = fresh();
  const answer = await plugin.run('select', { id: '2:1' });
  assert.equal(answer.page, 'Settings page');
  assert.deepEqual(plugin.calls.setCurrentPage, ['2:0']);
  assert.deepEqual(plugin.calls.scrollAndZoom, [['2:1']]);
  assert.deepEqual(plugin.writes, [{ member: 'selection', id: '2:0' }]);

  const selected = await plugin.run('selection', { depth: 1 });
  assert.deepEqual(Object.keys(selected.nodes), ['2:1']);
});

test('the stub really does throw on mutation (guards the guard)', () => {
  const plugin = fresh();
  assert.throws(() => plugin.figma.createFrame(), /mutation: createFrame/);
  assert.throws(() => (plugin.figma.root.children[0].children[0].name = 'x'), /mutation: name/);
  assert.throws(() => plugin.figma.root.children[0].children[0].remove(), /mutation: remove/);
});

test('flows: trigger, action, named destination, transition and starting points', async () => {
  const doc = sampleDoc();
  const screens = doc.pages[0];
  const section = screens.children.find((n) => n.id === '1:10');
  const login = section.children.find((n) => n.id === '1:11');
  login.reactions = [
    {
      trigger: { type: 'ON_CLICK' },
      actions: [
        {
          type: 'NODE',
          destinationId: '2:1',
          navigation: 'NAVIGATE',
          transition: { type: 'SMART_ANIMATE', duration: 0.3, easing: { type: 'EASE_OUT' } },
        },
      ],
    },
  ];
  const card = section.children.find((n) => n.id === '1:12');
  // Older files: a single `action`, and a destination that is not in the file.
  card.reactions = [{ trigger: { type: 'AFTER_TIMEOUT', timeout: 1.5 }, action: { type: 'NODE', destinationId: '9:9' } }];
  screens.flowStartingPoints = [{ nodeId: '1:11', name: 'Sign in' }];

  const plugin = loadPlugin(doc);
  const answer = JSON.parse(JSON.stringify(await plugin.run('flows', {})));
  assert.equal(answer.page.name, 'Screens');
  assert.equal(answer.count, 2);
  assert.equal(answer.truncated, false);
  assert.deepEqual(answer.flowStartingPoints.map((s) => [s.name, s.start.name]), [['Sign in', 'Login']]);

  const [first, second] = answer.interactions;
  assert.equal(first.id, '1:11');
  const action = first.reactions[0].actions[0];
  assert.equal(first.reactions[0].trigger.type, 'ON_CLICK');
  assert.equal(action.destination.name, 'Settings');
  assert.deepEqual(action.transition, {
    type: 'SMART_ANIMATE',
    durationMs: 300,
    easing: { type: 'EASE_OUT', css: 'ease-out' },
  });
  assert.equal(second.reactions[0].trigger.timeoutMs, 1500);
  assert.match(second.reactions[0].actions[0].destination.name, /library node/);

  const one = JSON.parse(JSON.stringify(await plugin.run('flows', { id: '1:11' })));
  assert.equal(one.count, 1);
  await assert.rejects(plugin.run('flows', { page: '*' }), /one page at a time/);
});
