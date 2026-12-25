import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { reactive, ref } from 'vue';
import { runSetup, startLoader } from './helpers.js';

let loader;
let component;

before(async () => {
    loader = await startLoader();
    ({ default: component } = await loader.load('/resources/js/components/AlignControls.vue'));
});
after(() => loader.close());

function setup(alignment, shift = 0) {
    const shifts = [];
    const player = {
        starts: reactive({ mix: 0, reference: 0 }),
        shift: ref(shift),
        ready: ref(true),
        move() {},
        setShift: (seconds) => shifts.push(seconds),
    };

    return { controls: runSetup(component, { alignment, player }), shifts };
}

test('始まりがずれた同じ曲では案内を出す', () => {
    assert.equal(setup({ offset: 0.35, confidence: 17.7 }).controls.needsAlign.value, true);
});

test('別の曲どうしの信頼度では案内を出さない', () => {
    assert.equal(setup({ offset: 7.76, confidence: 9.4 }).controls.needsAlign.value, false);
});

test('案内の基準は12より大きいとき', () => {
    assert.equal(setup({ offset: 1, confidence: 12 }).controls.needsAlign.value, false);
    assert.equal(setup({ offset: 1, confidence: 12.1 }).controls.needsAlign.value, true);
});

test('信頼度が7を超えると、自動でそろえる', () => {
    const above = setup({ offset: 1.5, confidence: 7.1 });
    above.controls.alignAutomatically();
    assert.deepEqual(above.shifts, [-1.5]);
    assert.equal(above.controls.message.value, null);

    const below = setup({ offset: 1.5, confidence: 7 });
    below.controls.alignAutomatically();
    assert.deepEqual(below.shifts, []);
    assert.equal(below.controls.message.value, '一致する位置が見つかりませんでした。');
});

test('もうそろっているときは、動かさずに知らせる', () => {
    const aligned = setup({ offset: 1.5, confidence: 17 }, -1.5);
    aligned.controls.alignAutomatically();
    assert.deepEqual(aligned.shifts, []);
    assert.equal(aligned.controls.message.value, 'もうそろっています。');

    const nudged = setup({ offset: 1.5, confidence: 17 }, -1.499);
    nudged.controls.alignAutomatically();
    assert.deepEqual(nudged.shifts, [-1.5]);
});

test('文を出したら、見える所まで動かす', async () => {
    const { controls } = setup(null);
    const scrolls = [];
    controls.messageBox.value = { scrollIntoView: (options) => scrolls.push(options) };
    await controls.alignAutomatically();

    assert.deepEqual(scrolls, [{ block: 'nearest' }]);
});
