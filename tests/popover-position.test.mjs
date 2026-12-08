import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

const { placePopover } = sourceLoader()('src/lib/popover-position.ts');

// A 40px-tall field, 200px wide, at the given top edge.
const field = (top, left = 100) => ({ top, bottom: top + 40, left, right: left + 200 });
// Spread into a plain object of this realm: the loader runs the module in its own vm context.
const place = (overrides) => ({
  ...placePopover({ viewportWidth: 1440, viewportHeight: 900, panelWidth: 328, panelHeight: 445, align: 'start', ...overrides }),
});

const assertOnScreen = (spot, height, viewportHeight) => {
  const shown = spot.maxHeight === null ? height : Math.min(height, spot.maxHeight);
  assert.ok(spot.top >= 8, `top ${spot.top} is above the 8px edge`);
  assert.ok(spot.top + shown <= viewportHeight - 8, `bottom ${spot.top + shown} is below the edge of ${viewportHeight}`);
};

test('opens below, 6px under the button, when it fits there', () => {
  const spot = place({ anchor: field(200) });
  assert.deepEqual(spot, { top: 246, left: 100, maxHeight: null, side: 'below' });
});

test('opens below when it fits exactly down to the 8px edge', () => {
  // 900 - 8 - (bottom + 6) = 445 → bottom = 441
  const spot = place({ anchor: field(401) });
  assert.deepEqual(spot, { top: 447, left: 100, maxHeight: null, side: 'below' });
});

test('flips above when below is short and above fits', () => {
  const spot = place({ anchor: field(700) });
  assert.deepEqual(spot, { top: 700 - 6 - 445, left: 100, maxHeight: null, side: 'above' });
});

test('a panel shorter than both sides keeps its own height below', () => {
  const spot = place({ anchor: field(300), panelHeight: 120 });
  assert.equal(spot.maxHeight, null);
  assert.equal(spot.top, 346);
});

test('fits neither side, more room above: opens above limited to that room, clear of the button', () => {
  // 700×900, TASK-0391 I1: a 445px calendar from a field in the middle of the screen.
  const anchor = { top: 448, bottom: 482, left: 100, right: 300 };
  const spot = place({ anchor });
  assert.equal(spot.side, 'above');
  assert.equal(spot.maxHeight, 448 - 6 - 8);
  assert.equal(spot.top, 8);
  assert.ok(spot.top + spot.maxHeight <= anchor.top - 6, 'covers the button');
  assertOnScreen(spot, 445, 900);
});

test('fits neither side, more room below: opens below limited to that room', () => {
  // 1366×768, TASK-0391 F6: a 401px calendar from a field whose top edge is at 350.
  const anchor = { top: 350, bottom: 390, left: 100, right: 300 };
  const spot = place({ viewportWidth: 1366, viewportHeight: 768, panelHeight: 401, anchor });
  assert.deepEqual(spot, { top: 396, left: 100, maxHeight: 768 - 8 - 396, side: 'below' });
  assertOnScreen(spot, 401, 768);
});

test('fits neither side, equal room: opens below', () => {
  // above = top - 14, below = 900 - 8 - (top + 40 + 6) → equal at top = 430
  const spot = place({ anchor: field(430), panelHeight: 600 });
  assert.equal(spot.side, 'below');
  assert.equal(spot.maxHeight, 416);
  assertOnScreen(spot, 600, 900);
});

test('a button at the bottom edge of the screen opens above, on screen', () => {
  const spot = place({ viewportHeight: 768, anchor: { top: 728, bottom: 768, left: 100, right: 300 }, panelHeight: 401 });
  assert.equal(spot.side, 'above');
  assert.equal(spot.maxHeight, null);
  assertOnScreen(spot, 401, 768);
});

test('a button at the bottom edge of a short screen opens above, limited and on screen', () => {
  const spot = place({ viewportHeight: 400, anchor: { top: 360, bottom: 400, left: 100, right: 300 }, panelHeight: 401 });
  assert.equal(spot.side, 'above');
  assert.equal(spot.maxHeight, 360 - 14);
  assertOnScreen(spot, 401, 400);
});

test('a button at the top edge of a short screen opens below, limited and on screen', () => {
  const spot = place({ viewportHeight: 400, anchor: { top: 0, bottom: 40, left: 100, right: 300 }, panelHeight: 401 });
  assert.equal(spot.side, 'below');
  assert.equal(spot.maxHeight, 400 - 8 - 46);
  assertOnScreen(spot, 401, 400);
});

test('the limit is never negative', () => {
  const spot = place({ viewportHeight: 30, anchor: { top: 0, bottom: 30, left: 100, right: 300 }, panelHeight: 200 });
  assert.equal(spot.maxHeight, 0);
});

test('horizontal placement: start, end and both window edges', () => {
  assert.equal(place({ anchor: field(200, 100) }).left, 100);
  assert.equal(place({ anchor: field(200, 1000), align: 'end' }).left, 1200 - 328);
  assert.equal(place({ anchor: field(200, 1300) }).left, 1440 - 328 - 8);
  assert.equal(place({ anchor: field(200, -150), align: 'end' }).left, 8);
});
