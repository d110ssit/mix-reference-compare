import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { runSetup, startLoader } from './helpers.js';

let loader;
let form;
let requests;
let respond;

class FakeXhr {
    upload = {};
    aborted = false;
    open() {}
    setRequestHeader() {}
    send() {
        requests.push(this);
    }
    abort() {
        this.aborted = true;
        this.onabort();
    }
}

before(async () => {
    loader = await startLoader();
    globalThis.XMLHttpRequest = FakeXhr;
    globalThis.fetch = () => new Promise((resolve) => (respond = () => resolve(Response.json({ id: 'a' }))));
});
after(() => loader.close());

beforeEach(async () => {
    requests = [];
    const { default: component } = await loader.load('/resources/js/components/UploadForm.vue');
    form = runSetup(component, {});
    form.tracks.value.forEach((track) => (track.file = new File(['a'], 'a.wav')));
});

test('送信中に画面を離れると、送信をやめ、次の曲も送らない', async () => {
    const sending = form.send();
    respond();
    await new Promise(setImmediate);
    assert.equal(requests.length, 1);

    form.aborter.abort();
    await sending;

    assert.equal(requests[0].aborted, true);
    assert.equal(requests.length, 1);
});

test('受付の返事を待つ間に画面を離れると、送り始めない', async () => {
    const sending = form.send();
    form.aborter.abort();
    respond();
    await sending;

    assert.equal(requests.length, 0);
});
