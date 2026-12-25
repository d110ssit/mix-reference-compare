import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { reactive, ref } from 'vue';
import { runSetup, startLoader } from './helpers.js';

let loader;
let controls;
let toggles;

before(async () => {
    loader = await startLoader();
});
after(() => loader.close());

beforeEach(async () => {
    toggles = 0;
    const { default: component } = await loader.load('/resources/js/components/ComparePlayer.vue');
    const player = {
        durations: reactive({ mix: 30, reference: 30 }),
        starts: reactive({ mix: 0, reference: 0 }),
        active: ref('mix'),
        playing: ref(false),
        playhead: ref(0),
        ready: ref(true),
        toggle: () => toggles++,
    };
    controls = runSetup(component, { tracks: {}, alignment: null, player });
});

function press(code, shiftKey = false) {
    let prevented = false;
    controls.onKeydown({ code, shiftKey, target: { closest: () => null }, preventDefault: () => (prevented = true) });

    return prevented;
}

test('スペースで再生し、Shift+スペースでは何も起きない', () => {
    press('Space');
    assert.equal(toggles, 1);

    // 選択中の再生ボタンが、ブラウザの動きで押されるのも防ぐ
    assert.equal(press('Space', true), true);
    assert.equal(toggles, 1);
});

test('Fで全体を表示し、Shift+Fでは動かない', () => {
    controls.zoom(2);
    press('KeyF', true);
    assert.equal(controls.isWhole.value, false);

    press('KeyF');
    assert.equal(controls.isWhole.value, true);
});
