import { test } from 'node:test';
import assert from 'node:assert/strict';
import { median, quantile, maxDrawdown, despike, sumSeries, rebase, share } from '../src/lib/stats.ts';
import { pct, oneIn } from '../src/lib/nlg.ts';

const D = 86400000;
const series = (vals: number[]): [number, number][] => vals.map((v, i) => [i * D, v]);

test('median and quantile', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(quantile([0, 10], 0.5), 5);
});

test('share handles empty denominators', () => {
  assert.equal(share(1, 4), 25);
  assert.ok(!Number.isFinite(share(1, 0)) || share(1, 0) === 0);
});

test('maxDrawdown finds peak and trough', () => {
  const dd = maxDrawdown(series([100, 150, 60, 90]))!;
  assert.equal(dd.peak[1], 150);
  assert.equal(dd.trough[1], 60);
  assert.equal(Math.round(dd.dd), -60);
});

test('despike removes a one-day glitch but keeps real trends', () => {
  const glitch = despike(series([10, 10, 11, 80, 11, 10, 10]));
  assert.equal(glitch[3][1], 10);
  const trend = despike(series([10, 12, 14, 16, 18, 20, 22]));
  assert.deepEqual(trend, series([10, 12, 14, 16, 18, 20, 22]));
});

test('sumSeries only sums shared days, then rebases to 100', () => {
  const s = sumSeries([series([1, 2, 3]), series([1, 1])]);
  assert.deepEqual(s.map((p) => p[1]), [2, 3]);
  assert.deepEqual(rebase(s).map((p) => p[1]), [100, 150]);
});

test('pct never prints a misleading 0.0%', () => {
  assert.equal(pct(0), '0%');
  assert.equal(pct(0.03), '<0.1%');
  assert.equal(pct(12.345), '12.3%');
  assert.equal(pct(-5, true), '−5.0%');
});

test('oneIn phrases rare shares plainly', () => {
  assert.match(oneIn(0.4), /fewer than one in a hundred/);
});
