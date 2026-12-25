import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { runSetup, startLoader } from './helpers.js';

let loader;
let component;

before(async () => {
    loader = await startLoader();
    globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
    };
    ({ default: component } = await loader.load('/resources/js/components/FrequencyChart.vue'));
});
after(() => loader.close());

function setup(width) {
    const analysis = { curve: Array(101).fill(-40) };
    const chart = runSetup(component, { mix: analysis, reference: analysis, player: {} });
    chart.size.width = width;

    return chart;
}

test('スマホの幅だけ、左に目盛りの場所を空ける', () => {
    const phone = setup(390);
    assert.equal(phone.xOfIndex(0), 44);
    assert.equal(phone.xOfIndex(100), 390);

    const pc = setup(1280);
    assert.equal(pc.xOfIndex(0), 0);
    assert.equal(pc.xOfIndex(100), 1280);
});

test('スマホの幅でも、触った所の値を読む', () => {
    const phone = setup(390);
    const currentTarget = { getBoundingClientRect: () => ({ left: 0 }) };
    phone.onMove({ clientX: phone.xOfIndex(50), currentTarget });
    assert.equal(phone.hover.value, 50);

    phone.onMove({ clientX: 0, currentTarget });
    assert.equal(phone.hover.value, 0);
});
