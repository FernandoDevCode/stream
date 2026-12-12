import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { beforeEach, test } from 'node:test';
import {
    getExternalSource,
    readExternalCatalog,
    readExternalProgress,
    saveExternalCatalog,
    saveExternalProgress,
    setExternalSource,
} from '../../utils/externalPlaybackStorage.ts';
import { trackExternalPlayback } from './trackExternalPlayback.ts';

let storage;
let interval;
let windowEvents;
let documentEvents;

beforeEach(() => {
    storage = new Map();
    windowEvents = new EventTarget();
    documentEvents = new EventTarget();
    Object.defineProperties(globalThis, {
        localStorage: {
            configurable: true,
            value: {
                getItem: (key) => storage.get(key) ?? null,
                setItem: (key, value) => storage.set(key, value),
            },
        },
        window: {
            configurable: true,
            value: Object.assign(windowEvents, {
                setInterval: (callback, delay) => {
                    assert.equal(delay, 5000);
                    interval = callback;
                    return 1;
                },
                clearInterval: () => {
                    interval = undefined;
                },
            }),
        },
        document: { configurable: true, value: documentEvents },
    });
});

function simulatedPlayer() {
    const player = new EventEmitter();
    player.position = 0;
    player.length = 100;
    player.currentTime = () => player.position;
    player.duration = () => player.length;
    player.one = player.once.bind(player);
    return player;
}

test('catalog preserves IDs and order while keeping source URLs and credentials out of storage', () => {
    const signed = 'https://media.example/signed-path/playlist.m3u8?token=fixture';
    setExternalSource('first', signed);
    saveExternalCatalog([
        {
            id: 'series',
            title: 'Series',
            episodes: [
                { id: 'second', title: 'Second' },
                { id: 'first', title: 'First', source: signed, token: 'fixture' },
            ],
        },
    ]);
    assert.equal(getExternalSource('first'), signed);
    assert.deepEqual(readExternalCatalog()[0].episodes, [
        { id: 'second', title: 'Second' },
        { id: 'first', title: 'First' },
    ]);
    assert.doesNotMatch([...storage.values()].join(' '), /signed-path|fixture|https/);
    assert.throws(() => setExternalSource('first', 'file:///playlist.m3u8'));
    assert.throws(() =>
        setExternalSource('first', 'https://user:password@media.example/playlist.m3u8')
    );
    assert.equal(getExternalSource('first'), signed);
});

test('independent progress validates numeric data without overwriting another episode', () => {
    saveExternalProgress('first', 14, 100, false);
    saveExternalProgress('second', 30, 25, true);
    saveExternalProgress('first', NaN, 100, false);
    assert.equal(readExternalProgress('first').positionSeconds, 14);
    assert.equal(readExternalProgress('second').positionSeconds, 25);
    assert.equal(readExternalProgress('second').completed, true);
    storage.set('pelagica.external.progress.v1.second', '{"positionSeconds":-1}');
    assert.equal(readExternalProgress('second'), undefined);
    assert.equal(readExternalProgress('first').positionSeconds, 14);
});

test('checkpoints come from the playback session and survive media errors and disposal', () => {
    saveExternalProgress('episode', 8, 100, false);
    const player = simulatedPlayer();
    const tracker = trackExternalPlayback(player, 'episode', assert.fail);
    tracker.checkpoint();
    assert.equal(readExternalProgress('episode').positionSeconds, 8);
    player.emit('playing');
    player.position = 15;
    interval();
    assert.equal(readExternalProgress('episode').positionSeconds, 15);
    player.position = 38;
    player.emit('seeked');
    assert.equal(readExternalProgress('episode').positionSeconds, 38);
    player.position = 39;
    player.emit('pause');
    assert.equal(readExternalProgress('episode').positionSeconds, 39);
    player.position = 41;
    windowEvents.dispatchEvent(new Event('pagehide'));
    assert.equal(readExternalProgress('episode').positionSeconds, 41);
    player.position = 42;
    player.emit('timeupdate');
    player.position = 0;
    player.length = NaN;
    player.emit('error');
    player.emit('dispose');
    assert.equal(readExternalProgress('episode').positionSeconds, 42);
    assert.equal(interval, undefined);
});

test('the completed episode cannot be overwritten by later events from the same session', () => {
    const player = simulatedPlayer();
    const tracker = trackExternalPlayback(player, 'episode', assert.fail);
    player.emit('playing');
    player.position = 99.9;
    tracker.complete();
    player.position = 0;
    player.emit('pause');
    tracker.checkpoint();
    player.emit('dispose');
    assert.equal(readExternalProgress('episode').positionSeconds, 100);
    assert.equal(readExternalProgress('episode').completed, true);
});
