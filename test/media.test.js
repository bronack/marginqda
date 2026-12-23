// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const M = require('../media.js');

test('supported audio and video names are recognized without reading their contents', () => {
  assert.equal(M.kind('interview.MP3', ''), 'audio');
  assert.equal(M.kind('conversation.webm', 'audio/webm'), 'audio');
  assert.equal(M.kind('conversation.webm', 'video/webm'), 'video');
  assert.equal(M.kind('clip.mp4', ''), 'video');
  assert.equal(M.kind('notes.txt', 'text/plain'), null);
  assert.match(M.checkFile('notes.txt', 10, 'text/plain'), /not a supported recording/);
  assert.match(M.checkFile('empty.wav', 0, ''), /is empty/);
  assert.equal(M.checkFile('sound.wav', 10, ''), null);
});

test('time ranges are finite, ordered, inside the recording, and rounded to milliseconds', () => {
  assert.deepEqual(M.normalizeRange(10.0004, 40.0004, 60), { start: 10, end: 40 });
  assert.deepEqual(M.normalizeRange(10, 60.0005, 60), { start: 10, end: 60 });
  for (const range of [[0, 0, 60], [10, 9, 60], [-1, 10, 60], [60, 61, 60], [0, 61, 60], [0, NaN, 60], [0, 10, Infinity]]) {
    assert.equal(M.normalizeRange(...range), null);
  }
});

test('researchers can enter seconds or hours, minutes and seconds', () => {
  assert.equal(M.parseTime('30'), 30);
  assert.equal(M.parseTime('1:02'), 62);
  assert.equal(M.parseTime('1:02:03.5'), 3723.5);
  for (const bad of ['', 'abc', '1:60', '1:2:3:4', '-1', '1:.5']) assert.equal(M.parseTime(bad), null, bad);
  assert.equal(M.formatTime(3723.5), '1:02:03.5');
  assert.equal(M.rangeLabel(10, 40), '0:10 to 0:40');
  assert.equal(M.durationLabel(10, 40), '30 seconds');
});

test('media Blobs become project-file data and come back as the same bytes and type', async () => {
  const blob = new Blob([new Uint8Array([0, 1, 2, 127, 128, 255])], { type: 'audio/wav' });
  const data = { files: [{ id: 'f1', kind: 'audio', mime: 'audio/wav', bytes: 6, blob }] };
  const encoded = await M.encodeProject(data);
  assert.equal(encoded.files[0].blob, undefined);
  assert.equal(typeof encoded.files[0].data, 'string');
  assert.ok(data.files[0].blob, 'encoding does not change the stored project');
  const decoded = await M.decodeProject(encoded);
  assert.equal(decoded.files[0].data, undefined);
  assert.equal(decoded.files[0].blob.type, 'audio/wav');
  assert.deepEqual(new Uint8Array(await decoded.files[0].blob.arrayBuffer()), new Uint8Array([0, 1, 2, 127, 128, 255]));
  const wrong = JSON.parse(JSON.stringify(encoded));
  wrong.files[0].bytes = 7;
  await assert.rejects(M.decodeProject(wrong), /byte count/);
});

test('a time that could be read two ways is refused, and long stretches read as minutes', () => {
  for (const bad of ['1.30', '1,30', '30 seconds', '0.5']) assert.equal(M.parseTime(bad), null, bad);
  assert.equal(M.parseTime('0:10.5'), 10.5);
  assert.equal(M.durationLabel(0, 754.25), '12 minutes 34.3 seconds');
  assert.equal(M.durationLabel(0, 3600), '1 hour');
  assert.equal(M.durationLabel(0, 61), '1 minute 1 second');
  assert.equal(M.lengthLabel(56.427), '0:57');
  assert.deepEqual(M.normalizeRange(10, 57, 56.427), { start: 10, end: 56.427 });   // the length as shown means the end
  assert.equal(M.normalizeRange(10, 58, 56.427), null);
  assert.equal(M.lastSecond(60.0003), 60);   // one length for the label, the check and the message
});

test('only real recording types are allowed, and playlists are recognized by content', () => {
  assert.ok(M.mimeAllowed('audio/webm;codecs=opus', 'audio'));
  for (const t of ['audio/mpegurl', 'audio/x-mpegurl', 'video/mp4', 'audio/', '', null]) assert.equal(M.mimeAllowed(t, 'audio'), false, String(t));
  assert.equal(M.mimeFor('a.mp3', 'audio/mpegurl', 'audio'), 'audio/mpeg');
  assert.equal(M.mimeFor('a.webm', 'audio/webm; codecs=opus', 'audio'), 'audio/webm');
  // Whatever type the computer reports, the type kept is one that can be saved and opened again.
  for (const name of ['a.mp3', 'a.wav', 'a.m4a', 'a.aac', 'a.flac', 'a.oga', 'a.ogg', 'a.webm', 'a.mp4', 'a.m4v', 'a.mov', 'a.ogv']) {
    for (const type of ['', 'video/x-theora+ogg', 'audio/x-webm', 'audio/x-mp4', 'text/plain']) {
      const kind = M.kind(name, type);
      assert.ok(M.mimeAllowed(M.mimeFor(name, type, kind), kind), name + ' ' + type);
    }
  }
  assert.ok(M.isPlaylist('#EXTM3U\n#EXT-X-VERSION:3'));
  assert.ok(M.isPlaylist('\uFEFF \n#EXTM3U'));
  assert.equal(M.isPlaylist('RIFF....WAVE'), false);
});
