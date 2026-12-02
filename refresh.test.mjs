// Synthetic unit fixtures only. These are not source video records.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeXML, median, parseFeed, validateDataset, buildUpdatedDataset } from './refresh.mjs';
const channel = { id: 'test', name: 'Test fixture', handle: '@test', youtubeChannelId: 'UC' + 'A'.repeat(22), rssUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC' + 'A'.repeat(22) };
const timestamp = '2026-12-02T10:00:00Z';
function record(id = 'aaaaaaaaaaa') {
  return { id, title: 'Original fixture', channelId: 'test', youtubeUrl: 'https://www.youtube.com/watch?v=' + id, thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', publishedAt: '2026-11-30T01:00:00Z', format: 'long', durationSeconds: 600, isLiveContent: false, youtubeViewCountAtCheck: 19, youtubeMetadataCheckedAt: '2026-12-01T00:00:00Z', providerMultiplier: 8.7, providerViewsDisplay: '19', scoreSource: 'historical test fixture', scoreAsOf: '2026-12-01T00:00:00Z', formulaVerified: false };
}
function original() {
  return { schemaVersion: 1, datasetId: 'unit-fixture', revision: 'unit-fixture', capturedAt: '2026-12-01T00:00:00Z', source: { multiplierFormulaVerified: false }, channels: [structuredClone(channel)], folders: [{ id: 'test', name: 'Test', channelIds: ['test'] }], videos: [record(), record('zzzzzzzzzzz')], taxonomy: {}, capabilities: { providerFormulaReimplemented: false } };
}
function xmlEntry(id, views = 20, title = 'Fixture &amp; title') {
  return '<entry><yt:videoId>' + id + '</yt:videoId><yt:channelId>' + channel.youtubeChannelId.slice(2) + '</yt:channelId><title>' + title + '</title><published>2026-11-30T01:00:00+00:00</published><media:group><media:statistics views="' + views + '"/></media:group></entry>';
}
function feed(entries = xmlEntry('aaaaaaaaaaa')) {
  return '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/"><yt:channelId>' + channel.youtubeChannelId.slice(2) + '</yt:channelId><author><uri>https://www.youtube.com/channel/' + channel.youtubeChannelId + '</uri></author>' + entries + '</feed>';
}
const entries = [0, 10, 20, 40, 100].map((views, index) => ({ id: String.fromCharCode(97 + index).repeat(11), views, title: 'Synthetic ' + index, publishedAt: '2026-11-30T01:00:00Z' }));

test('XML escapes decode without executing markup', () => assert.equal(decodeXML('&lt;script&gt;&amp;&#xD6A8;&#65;&quot;&apos;'), '<script>&효A"\''));
test('median does not mutate source arrays', () => { const values = [5, 1, 4, 2]; assert.equal(median(values), 3); assert.deepEqual(values, [5, 1, 4, 2]); assert.equal(median([]), null); });
test('official Atom channel ID without UC is accepted with matching canonical author', () => { const parsed = parseFeed(feed(), channel); assert.equal(parsed.length, 1); assert.equal(parsed[0].views, 20); assert.equal(parsed[0].title, 'Fixture & title'); assert.equal(parsed[0].publishedAt, '2026-11-30T01:00:00+00:00'); });
test('real zero views stay zero, not missing', () => assert.equal(parseFeed(feed(xmlEntry('aaaaaaaaaaa', 0)), channel)[0].views, 0));
test('HTML/CAPTCHA error content is not a successful feed', () => assert.throws(() => parseFeed('<html>Access unavailable</html>', channel)));
test('DTD or entity expansion is rejected', () => assert.throws(() => parseFeed(feed().replace('<author>', '<!DOCTYPE feed [<!ENTITY a "x">]><author>'), channel)));
test('missing counts never become fabricated zero', () => assert.throws(() => parseFeed(feed().replace('views="20"', ''), channel)));
test('duplicate video entries fail closed', () => assert.throws(() => parseFeed(feed(xmlEntry('aaaaaaaaaaa') + xmlEntry('aaaaaaaaaaa')), channel)));
test('mismatched official author fails closed', () => assert.throws(() => parseFeed(feed().replace('/channel/UC' + 'A'.repeat(22), '/channel/UC' + 'B'.repeat(22)), channel)));
test('private/unreviewed fields cannot be published', () => { assert.throws(() => validateDataset({ ...original(), localNotes: 'private' })); const data = original(); data.videos[0].notes = 'private'; assert.throws(() => validateDataset(data)); });
test('collection keeps provider scores and original metadata check dates untouched', () => {
  const before = original();
  const after = buildUpdatedDataset(before, [{ id: 'test', status: 'success', entries }], timestamp);
  const updated = after.videos.find(video => video.id === 'aaaaaaaaaaa');
  assert.equal(updated.providerMultiplier, 8.7);
  assert.equal(updated.scoreAsOf, before.videos[0].scoreAsOf);
  assert.equal(updated.youtubeMetadataCheckedAt, before.videos[0].youtubeMetadataCheckedAt);
  assert.equal(updated.youtubeViewCountAtCheck, 19);
  assert.equal(updated.rssViewCount, 0);
  assert.equal(updated.rssCheckedAt, timestamp);
  assert.equal(updated.researchMultiplier, 0);
  assert.equal(updated.researchBaselineViewCount, 20);
  assert.equal(updated.researchSampleSize, 5);
  assert.equal(after.autoRefresh.lastSuccessfulAt, timestamp);
  assert.equal(after.source.snapshotCapturedAt, before.capturedAt);
  assert.equal(before.videos.length, 2);
  assert.equal(after.videos.length, 6);
});
test('new videos are unclassified and unscored by the original service', () => {
  const after = buildUpdatedDataset(original(), [{ id: 'test', status: 'success', entries }], timestamp);
  const added = after.videos.find(video => video.id === 'bbbbbbbbbbb');
  assert.equal(added.format, 'unknown'); assert.equal(added.durationSeconds, null); assert.equal(added.isLiveContent, null); assert.equal(added.providerMultiplier, null); assert.equal(added.researchMultiplier, 0.5);
});
test('old videos remain archived but do not enter this runs ratio comparison', () => {
  const before = original(); before.videos[1].researchMultiplier = 99;
  const after = buildUpdatedDataset(before, [{ id: 'test', status: 'success', entries }], timestamp);
  assert.equal(after.videos.find(video => video.id === 'zzzzzzzzzzz').researchMultiplier, null);
  assert.equal(after.videos.find(video => video.id === 'zzzzzzzzzzz').providerMultiplier, 8.7);
});
test('small or zero-median samples have no fabricated ratio', () => {
  for (const sample of [entries.slice(0, 4), entries.map(entry => ({ ...entry, views: 0 }))]) {
    const after = buildUpdatedDataset(original(), [{ id: 'test', status: 'success', entries: sample }], timestamp);
    assert.ok(after.videos.every(video => video.researchMultiplier === null));
  }
});
test('all-feed failure leaves caller data and timestamps untouched', () => {
  const before = original(); const copy = structuredClone(before);
  assert.throws(() => buildUpdatedDataset(before, [{ id: 'test', status: 'error', error: 'HTTP 503' }], timestamp));
  assert.deepEqual(before, copy);
});
test('partial collection is labelled and does not advance complete-success timestamp', () => {
  const before = original(); const secondId = 'UC' + 'B'.repeat(22);
  before.channels.push({ ...channel, id: 'other', youtubeChannelId: secondId, rssUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=' + secondId });
  before.autoRefresh = { lastSuccessfulAt: '2026-12-01T00:00:00Z' };
  const after = buildUpdatedDataset(before, [{ id: 'test', status: 'success', entries }, { id: 'other', status: 'error', error: 'HTTP 503' }], timestamp);
  assert.equal(after.autoRefresh.status, 'partial'); assert.equal(after.autoRefresh.lastSuccessfulAt, before.autoRefresh.lastSuccessfulAt);
});


test('verified empty official feed is successful with zero entries and no invented ratio', () => {
  assert.deepEqual(parseFeed(feed(''), channel), []);
  const after = buildUpdatedDataset(original(), [{ id: 'test', status: 'success', entries: [] }], timestamp);
  assert.equal(after.autoRefresh.status, 'success');
  assert.equal(after.autoRefresh.channels[0].entryCount, 0);
  assert.equal(after.videos.length, original().videos.length);
  assert.ok(after.videos.every(video => video.researchMultiplier === null));
});
