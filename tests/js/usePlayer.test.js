import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createSSRApp } from 'vue';
import { startLoader } from './helpers.js';

const DURATION = 30;
let loader;
let player;
let context;
let started;
let sources;

class FakeParam {
    value = 1;
    setValueAtTime() {}
    setTargetAtTime() {}
}

class FakeNode {
    gain = new FakeParam();
    connect(next) {
        return next;
    }
    disconnect() {}
    start(time, offset) {
        started.push({ time, offset });
    }
    stop() {}
}

class FakeAudioContext {
    currentTime = 0;
    state = 'running';
    destination = new FakeNode();
    constructor() {
        context = this;
    }
    createGain() {
        return new FakeNode();
    }
    createChannelSplitter() {
        return new FakeNode();
    }
    createAnalyser() {
        return new FakeNode();
    }
    createBufferSource() {
        const source = new FakeNode();
        sources.push(source);

        return source;
    }
    async resume() {}
}

before(async () => {
    loader = await startLoader();
    globalThis.AudioContext = FakeAudioContext;
    globalThis.requestAnimationFrame = () => 0;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.window = globalThis;
});
after(() => loader.close());

beforeEach(async () => {
    started = [];
    sources = [];
    const { usePlayer } = await loader.load('/resources/js/audio/usePlayer.ts');
    const track = { original_name: 'a.wav', analysis: { lufs: -14 } };
    createSSRApp({}).runWithContext(() => {
        player = usePlayer(async () => new Blob(), { mix: track, reference: track });
    });
    Object.assign(player.durations, { mix: DURATION, reference: DURATION });
});

test('2曲とも後ろへ動かしても、再生するとすぐに鳴る', () => {
    player.move('mix', 5);
    player.move('reference', 8);
    player.toggle();

    assert.equal(player.playhead.value, 5);
    assert.equal(started[0].time, 0.03);
    assert.equal(started[0].offset, 0);
});

test('曲が始まる前の無音で元に戻すと、先頭から鳴る', () => {
    player.toggle();
    context.currentTime = 2.03;
    player.move('mix', 10);
    started = [];
    player.setShift(0);

    assert.equal(player.playhead.value, 0);
    assert.deepEqual(started.map(({ offset }) => offset), [0, 0]);
    assert.ok(started.every(({ time }) => time < 2.1));
});

test('そろえても、聴いている曲の中の位置は変わらない', () => {
    player.switchTo('reference');
    player.seek(12);
    player.setShift(-1.5);

    assert.equal(player.shift.value, -1.5);
    assert.equal(player.position.value, 12);
});

test('終わりで止まったあとは、長いほうの曲に切り替えても頭から鳴る', () => {
    player.durations.reference = DURATION + 0.5;
    player.toggle();
    context.currentTime = DURATION + 0.03;
    sources[0].onended();
    assert.equal(player.playing.value, false);

    player.switchTo('reference');
    started = [];
    player.toggle();

    assert.equal(player.playhead.value, 0);
    assert.deepEqual(started.map(({ offset }) => offset), [0, 0]);
});

test('終わりで止まったあとに位置を選ぶと、そこから鳴る', () => {
    player.seek(DURATION);
    player.seek(12);
    player.toggle();

    assert.equal(player.playhead.value, 12);
});

test('途中で止めたときは、切り替えても続きから鳴る', () => {
    player.toggle();
    context.currentTime = 5.03;
    player.toggle();
    player.switchTo('reference');
    player.toggle();

    assert.equal(player.playhead.value, 5);
});

// 自分のMIXはサビだけで、お手本の60秒から90秒までに当たる
function useChorusAndFullSong() {
    Object.assign(player.durations, { mix: 30, reference: 200 });
    player.setShift(-60);
}

// 予約の0.03秒のあとから鳴り始める
function playUntil(seconds, from) {
    context.currentTime += 0.03 + seconds - from;
}

test('再生中に、もう終わった曲へ切り替えても、無音のまま進む', () => {
    useChorusAndFullSong();
    player.switchTo('reference');
    player.seekPlayhead(0);
    player.toggle();
    const [mix, reference] = sources;
    playUntil(30, 0);
    mix.onended();
    playUntil(50, 30.03);
    player.switchTo('mix');

    assert.equal(player.playing.value, true);
    assert.equal(Math.round(player.playhead.value), 50);

    // 鳴らし直さず、流れている続きが聞こえる
    started = [];
    player.switchTo('reference');
    assert.equal(player.playing.value, true);
    assert.deepEqual(started, []);

    player.switchTo('mix');
    context.currentTime += 90;
    reference.onended();
    assert.equal(player.playing.value, false);
    assert.equal(player.playhead.value, 140);
});

test('終わった曲を聴いている無音の間に位置をずらしても、止まらない', () => {
    useChorusAndFullSong();
    player.switchTo('reference');
    player.seekPlayhead(50);
    player.toggle();
    player.switchTo('mix');
    player.move('mix', 0.01);

    assert.equal(player.playing.value, true);
});

test('無音の間に、もう一方の曲も終わる位置までずらすと止まる', () => {
    useChorusAndFullSong();
    player.switchTo('reference');
    player.seekPlayhead(50);
    player.toggle();
    player.switchTo('mix');
    player.move('reference', -160);

    assert.equal(player.playing.value, false);
});

test('聴いている曲が最後まで鳴ったら、もう一方が残っていても止まる', () => {
    useChorusAndFullSong();
    player.seekPlayhead(0);
    player.toggle();
    playUntil(30, 0);
    sources[0].onended();

    assert.equal(player.playing.value, false);
    assert.equal(player.playhead.value, 30);
});

test('同時に終わるときは、聴いている曲が止まった曲になる', () => {
    Object.assign(player.durations, { mix: 90, reference: 30 });
    player.move('reference', 60);
    player.toggle();
    playUntil(90, 0);
    const [mix, reference] = sources;
    reference.onended();
    mix.onended();
    player.toggle();

    assert.equal(player.playhead.value, 0);
});

test('最後まで鳴ったあとは、切り替えても、止まった曲の頭の位置から鳴る', () => {
    useChorusAndFullSong();
    player.seekPlayhead(0);
    player.toggle();
    playUntil(30, 0);
    sources[0].onended();
    player.switchTo('reference');
    started = [];
    player.toggle();

    assert.equal(player.playhead.value, 0);
    assert.deepEqual(started.map(({ offset }) => offset), [0, 60]);
});

test('止まった曲の頭で、切り替えた曲が始まっていなければ、その曲の頭から鳴る', () => {
    useChorusAndFullSong();
    player.switchTo('reference');
    player.toggle();
    sources[0].onended();
    sources[1].onended();
    assert.equal(player.playing.value, false);

    player.switchTo('mix');
    started = [];
    player.toggle();

    assert.equal(player.playhead.value, 0);
    assert.deepEqual(started.map(({ offset }) => offset), [0, 60]);
});

test('長さがほぼ同じ2曲では、終わりぎわに切り替えても、次は頭から鳴る', () => {
    player.durations.reference = DURATION + 0.5;
    player.switchTo('reference');
    player.toggle();
    const [mix, reference] = sources;
    playUntil(DURATION + 0.2, 0);
    mix.onended();
    player.switchTo('mix');
    context.currentTime += 0.3;
    reference.onended();
    assert.equal(player.playing.value, false);

    player.switchTo('reference');
    started = [];
    player.toggle();

    assert.deepEqual(started.map(({ offset }) => offset), [0, 0]);
});
