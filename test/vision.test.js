import assert from 'node:assert/strict';
import test from 'node:test';
import { absDiff, averageGray, gridMeans, poseMatches, stepEnergy } from '../public/js/vision-math.js';

test('stillness does not fill the censor meter', () => {
  let energy = 0;
  let progress = 0;
  for (let i = 0; i < 40; i += 1) {
    ({ energy, progress } = stepEnergy(energy, 0, { goal: 10 }));
  }
  assert.equal(progress, 0);

  energy = 0;
  for (let i = 0; i < 20; i += 1) {
    ({ energy, progress } = stepEnergy(energy, 2, { goal: 10 }));
  }
  assert.equal(progress, 0);
});

test('real motion fills the censor meter', () => {
  let energy = 0;
  let progress = 0;
  for (let i = 0; i < 12; i += 1) {
    ({ energy, progress } = stepEnergy(energy, 40, { goal: 10, decay: 0.15, gain: 1.15 }));
  }
  assert.equal(progress, 1);
  assert.ok(energy >= 10);
});

test('grid means stay inside their cells', () => {
  const diff = new Uint8Array(81);
  for (let y = 0; y < 3; y += 1) {
    for (let x = 0; x < 3; x += 1) diff[y * 9 + x] = 30;
  }
  const means = gridMeans(diff, 9, 9);
  assert.equal(means[0], 30);
  assert.equal(means[1], 0);
  assert.equal(means[8], 0);
});

test('hands-up needs both top corners, peekaboo needs the face', () => {
  assert.equal(poseMatches([40, 0, 40, 0, 0, 0, 0, 4, 0], 'hands-up'), true);
  assert.equal(poseMatches([40, 0, 5, 0, 0, 0, 0, 0, 0], 'hands-up'), false);
  assert.equal(poseMatches([20, 0, 20, 0, 0, 0, 0, 40, 0], 'hands-up'), false);
  assert.equal(poseMatches([0, 30, 0, 0, 20, 0, 2, 0, 2], 'peekaboo'), true);
  assert.equal(poseMatches([0, 30, 0, 0, 5, 0, 0, 0, 0], 'peekaboo'), false);
  assert.equal(poseMatches([40, 40, 40, 0, 0, 0, 0, 0, 0], 'unknown'), false);
});

test('average gray and absolute difference stay numeric', () => {
  const averaged = averageGray([
    Uint8Array.of(0, 10),
    Uint8Array.of(10, 20),
  ]);
  assert.deepEqual([...averaged], [5, 15]);
  assert.deepEqual([...absDiff(Uint8Array.of(1, 8), Uint8Array.of(4, 3))], [3, 5]);
});
