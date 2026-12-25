import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { ref } from 'vue';
import { runSetup, startLoader } from './helpers.js';

const WIDTH = 300;
let loader;
let lanes;
let moves;
let seeks;
let zooms;

before(async () => {
    loader = await startLoader();
    globalThis.WheelEvent = { DOM_DELTA_PIXEL: 0 };
    globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
    };
});
after(() => loader.close());

beforeEach(async () => {
    moves = [];
    seeks = [];
    zooms = [];
    const { default: component } = await loader.load('/resources/js/components/WaveformLanes.vue');
    const player = {
        durations: { mix: 30, reference: 30 },
        starts: { mix: 0, reference: 0 },
        active: ref('mix'),
        playhead: ref(0),
        position: ref(0),
        ready: ref(true),
        error: ref(null),
        gain: () => 1,
        seek() {},
        seekPlayhead: (seconds) => seeks.push(seconds),
        move: (type, start) => moves.push([type, start]),
        waveform: () => undefined,
    };
    const timeline = {
        view: ref({ start: 0, length: 30 }),
        isWhole: ref(true),
        zoom: (factor) => zooms.push(factor),
        pan() {},
        reveal() {},
        hold() {},
        release() {},
    };
    lanes = runSetup(component, { tracks: {}, player, timeline, clock: String });
    lanes.surface.value = lane;
});

const lane = { setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, width: WIDTH }) };

function finger(pointerId, clientX) {
    return { pointerId, clientX, clientY: 0, isPrimary: pointerId === 1, pointerType: 'touch', button: 0, currentTarget: lane };
}

test('2本目の指では、曲も再生位置も動かない', () => {
    lanes.onPointerDown(finger(1, 100), 'mix');
    lanes.onPointerDown(finger(2, 250), 'mix');
    lanes.onPointerMove(finger(2, 280));
    lanes.onPointerUp(finger(2, 280));

    assert.deepEqual(moves, []);
    assert.deepEqual(seeks, []);
});

test('2本目の指を離しても、1本目の指で動かせる', () => {
    lanes.onPointerDown(finger(1, 100), 'mix');
    lanes.onPointerMove(finger(2, 280));
    lanes.cancelPress(finger(2, 280));
    lanes.onPointerMove(finger(1, 150));
    lanes.onPointerUp(finger(1, 150));

    assert.deepEqual(moves, [['mix', 5]]);
    assert.deepEqual(seeks, []);
});

test('動かさずに離すと、その位置へ移る', () => {
    lanes.onPointerDown(finger(1, 100), 'mix');
    lanes.onPointerUp(finger(1, 100));

    assert.deepEqual(seeks, [10]);
});

test('CtrlかCmdを押しながらのホイールだけで拡大する', () => {
    const wheel = (keys) =>
        lanes.onWheel({ deltaMode: 0, deltaX: 0, deltaY: -100, clientX: 0, preventDefault() {}, ...keys });
    wheel({});
    assert.equal(zooms.length, 0);

    wheel({ ctrlKey: true });
    wheel({ metaKey: true });
    assert.equal(zooms.length, 2);
    assert.ok(zooms.every((factor) => factor > 1));
});
