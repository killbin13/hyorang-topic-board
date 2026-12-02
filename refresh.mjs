// Public-source-only scheduled updater. No accounts, API keys, cookies or AI calls.
import { readFile, writeFile, rename, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCORE_POLICY = {
  id: 'youtube-feed-median-v1', label: '자체 배수', minSampleSize: 5,
  description: '공식 공개피드 최신 최대15편의 동시 수집 조회수 중앙값 대비. 형식 혼합, 게시 후 경과시간 보정 없음. Vidoutliers 산식 아님.'
};
const PUBLIC_KEYS = new Set(['schemaVersion', 'datasetId', 'revision', 'capturedAt', 'source', 'channels', 'folders', 'videos', 'taxonomy', 'capabilities', 'autoRefresh']);
const isoDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validCount = value => Number.isSafeInteger(value) && value >= 0;
function requireValue(condition, message) { if (!condition) throw new Error(message); }
export function decodeXML(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    if (entity[0] === '#') {
      const value = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      requireValue(value >= 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff), 'Invalid XML codepoint');
      return String.fromCodePoint(value);
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity.toLowerCase()];
  });
}
function tag(block, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp('<' + escaped + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + escaped + '>'));
  return match ? decodeXML(match[1].trim()) : null;
}
export function median(numbers) {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}
export function validateDataset(data) {
  requireValue(data && typeof data === 'object', 'Dataset must be an object');
  requireValue(Object.keys(data).every(key => PUBLIC_KEYS.has(key)), 'Unexpected top-level field. Refusing to publish unreviewed/private data.');
  requireValue(Array.isArray(data.channels) && data.channels.length > 0, 'No channels');
  requireValue(Array.isArray(data.videos) && data.videos.length > 0 && data.videos.length <= 5000, 'Unexpected video count');
  const channels = new Set();
  for (const channel of data.channels) {
    requireValue(typeof channel.id === 'string' && /^[a-z0-9_-]+$/.test(channel.id) && !channels.has(channel.id), 'Invalid/duplicate channel ID');
    channels.add(channel.id);
    requireValue(/^UC[A-Za-z0-9_-]{22}$/.test(channel.youtubeChannelId), 'Unverified public YouTube channel ID');
    const url = new URL(channel.rssUrl);
    requireValue(url.protocol === 'https:' && ['www.youtube.com', 'youtube.com'].includes(url.hostname) && url.pathname === '/feeds/videos.xml' && url.searchParams.get('channel_id') === channel.youtubeChannelId, 'Unexpected official feed URL');
  }
  const videos = new Set();
  for (const video of data.videos) {
    requireValue(/^[A-Za-z0-9_-]{11}$/.test(video.id) && !videos.has(video.id), 'Invalid/duplicate video ID');
    videos.add(video.id);
    requireValue(channels.has(video.channelId), 'Unknown video channel');
    requireValue(typeof video.title === 'string' && video.title.length > 0 && video.title.length < 1000, 'Invalid title');
    requireValue(!['notes', 'localNotes', 'personalNotes', 'accessToken', 'cookie', 'password'].some(key => Object.hasOwn(video, key)), 'Private field found in video');
    requireValue(['long', 'short', 'unknown'].includes(video.format), 'Invalid format');
    requireValue(video.publishedAt == null || isoDate(video.publishedAt), 'Invalid publication date');
    requireValue(video.rssViewCount == null || validCount(video.rssViewCount), 'Invalid RSS count');
    requireValue(video.researchMultiplier == null || (Number.isFinite(video.researchMultiplier) && video.researchMultiplier >= 0), 'Invalid research ratio');
    const youtubeUrl = new URL(video.youtubeUrl);
    requireValue(youtubeUrl.protocol === 'https:' && youtubeUrl.hostname === 'www.youtube.com' && youtubeUrl.pathname === '/watch' && youtubeUrl.searchParams.get('v') === video.id, 'Invalid public video URL');
  }
  return { channels: channels.size, videos: videos.size };
}
export function parseFeed(xml, channel) {
  requireValue(typeof xml === 'string' && xml.length < 3000000, 'Unexpected feed size');
  requireValue(/^\s*(?:<\?xml[^>]*>\s*)?<feed\b/.test(xml) && /<\/feed>\s*$/.test(xml), 'Response is not an Atom feed');
  requireValue(!/<!DOCTYPE|<!ENTITY/i.test(xml), 'DTD/entities are not accepted');
  // YouTube Atom yt:channelId deliberately omits the UC prefix. Validate against
  // the canonical full channel ID and the feed's full /channel/ author URI.
  const feedChannelId = tag(xml, 'yt:channelId');
  requireValue([channel.youtubeChannelId, channel.youtubeChannelId.slice(2)].includes(feedChannelId), 'Official feed channel mismatch');
  requireValue(xml.includes('https://www.youtube.com/channel/' + channel.youtubeChannelId), 'Official feed author mismatch');
  const entries = [];
  const seen = new Set();
  for (const match of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const block = match[1];
    const id = tag(block, 'yt:videoId');
    const channelId = tag(block, 'yt:channelId');
    const title = tag(block, 'title');
    const publishedAt = tag(block, 'published');
    const stats = block.match(/<media:statistics\b[^>]*>/)?.[0];
    const rawViews = stats?.match(/\bviews\s*=\s*["'](\d+)["']/)?.[1];
    requireValue(/^[A-Za-z0-9_-]{11}$/.test(id ?? '') && !seen.has(id), 'Invalid/duplicate feed video');
    requireValue([channel.youtubeChannelId, channel.youtubeChannelId.slice(2)].includes(channelId), 'Entry channel mismatch');
    requireValue(title && title.length < 1000 && isoDate(publishedAt), 'Missing feed title/date');
    requireValue(rawViews != null && validCount(Number(rawViews)), 'Missing actual feed views');
    seen.add(id);
    entries.push({ id, title, publishedAt, views: Number(rawViews) });
  }
  requireValue(entries.length <= 30, 'Unexpected official feed entry count');
  return entries.slice(0, 15);
}
export function buildUpdatedDataset(original, results, now = new Date().toISOString()) {
  validateDataset(original);
  requireValue(isoDate(now), 'Invalid collection time');
  const successes = results.filter(result => result.status === 'success');
  requireValue(successes.length > 0, 'All feeds failed. Original published dataset is preserved.');
  const data = structuredClone(original);
  data.source.snapshotCapturedAt ??= original.capturedAt;
  const byId = new Map(data.videos.map(video => [video.id, video]));
  let newVideos = 0;
  let refreshedVideos = 0;
  // An older ratio must never silently enter a newly collected comparison set.
  for (const video of data.videos) {
    video.researchMultiplier = null;
    video.researchBaselineViewCount = null;
    video.researchSampleSize = 0;
    video.researchScoreAsOf = null;
  }
  for (const result of successes) {
    const channel = data.channels.find(item => item.id === result.id);
    requireValue(channel, 'Unexpected collection channel');
    const entries = result.entries;
    const baseline = median(entries.map(entry => entry.views));
    const canScore = entries.length >= SCORE_POLICY.minSampleSize && baseline > 0;
    channel.publicSourceCheckedAt = now;
    for (const entry of entries) {
      let video = byId.get(entry.id);
      if (!video) {
        video = {
          id: entry.id, title: entry.title, channelId: channel.id,
          youtubeUrl: 'https://www.youtube.com/watch?v=' + entry.id,
          thumbnail: 'https://i.ytimg.com/vi/' + entry.id + '/hqdefault.jpg',
          providerMultiplier: null, providerViewsDisplay: null,
          publishedAt: entry.publishedAt, publishedRelativeAtCapture: null,
          sourceOrder: data.videos.length, format: 'unknown', durationSeconds: null,
          isLiveContent: null, youtubeViewCountAtCheck: null,
          youtubeMetadataCheckedAt: null, scoreSource: null, scoreAsOf: null,
          formulaVerified: false
        };
        data.videos.push(video); byId.set(entry.id, video); newVideos++;
      }
      requireValue(video.channelId === channel.id, 'Video cannot change channels');
      video.title = entry.title;
      video.publishedAt = entry.publishedAt;
      video.rssViewCount = entry.views;
      video.rssCheckedAt = now;
      video.researchMultiplier = canScore ? Math.round(entry.views / baseline * 10000) / 10000 : null;
      video.researchBaselineViewCount = baseline;
      video.researchSampleSize = entries.length;
      video.researchScoreAsOf = canScore ? now : null;
      refreshedVideos++;
    }
  }
  const complete = successes.length === data.channels.length;
  data.revision = 'weekly-public-feed-v1-' + now;
  data.capturedAt = now;
  data.capabilities.scheduledPublicFeedCollection = true;
  data.capabilities.providerFormulaReimplemented = false;
  data.autoRefresh = {
    enabled: true, cron: '50 0 * * 1', timezone: 'Asia/Seoul',
    scheduleLabel: '매주 월요일 오전 9:50',
    workflowUrl: 'https://github.com/killbin13/hyorang-topic-board/actions/workflows/refresh.yml',
    lastAttemptAt: now,
    lastSuccessfulAt: complete ? now : original.autoRefresh?.lastSuccessfulAt ?? null,
    status: complete ? 'success' : 'partial',
    channels: results.map(({ id, status, entries, error }) => ({
      id, status, ...(status === 'success' ? { fetchedAt: now, entryCount: entries.length } : { error: String(error).slice(0, 200) })
    })), scorePolicy: SCORE_POLICY,
    coverage: { newVideos, refreshedVideos, retainedVideos: data.videos.length - refreshedVideos }
  };
  validateDataset(data);
  return data;
}
export async function collectChannels(channels, fixtureDirectory = null) {
  const results = new Array(channels.length);
  let cursor = 0;
  async function worker() {
  while (cursor < channels.length) {
    const index = cursor++;
    const channel = channels[index];
    try {
      let xml;
      if (fixtureDirectory) {
        xml = await readFile(path.join(fixtureDirectory, channel.id + '.rss.xml'), 'utf8');
      } else {
        const response = await fetch(channel.rssUrl, {
          signal: AbortSignal.timeout(30000),
          headers: { 'User-Agent': 'HyorangResearchBoard/1.0 (public Atom feed reader)', Accept: 'application/atom+xml,application/xml,text/xml' }
        });
        requireValue(response.ok, 'Official feed returned HTTP ' + response.status);
        xml = await response.text();
      }
      results[index] = { id: channel.id, status: 'success', entries: parseFeed(xml, channel) };
    } catch (error) {
      results[index] = { id: channel.id, status: 'error', error: error.message };
    }
  }
  }
  await Promise.all(Array.from({ length: Math.min(4, channels.length) }, () => worker()));
  return results;
}
async function main() {
  const args = process.argv.slice(2);
  const fixturePosition = args.indexOf('--fixtures');
  const inputPosition = args.indexOf('--input');
  const outputPosition = args.indexOf('--output');
  const fixtureDirectory = fixturePosition >= 0 ? args[fixturePosition + 1] : null;
  const input = inputPosition >= 0 ? args[inputPosition + 1] : 'board-data.json';
  const output = outputPosition >= 0 ? args[outputPosition + 1] : input;
  // Fixture data is only for a local dry run. CI cannot accidentally publish it.
  requireValue(!fixtureDirectory || output !== input, 'Fixture mode requires a separate output path');
  const original = JSON.parse(await readFile(input, 'utf8'));
  validateDataset(original);
  const results = await collectChannels(original.channels, fixtureDirectory);
  const data = buildUpdatedDataset(original, results);
  const temporary = output + '.tmp';
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await rename(temporary, output);
  const summary = {
    fixtureMode: Boolean(fixtureDirectory), status: data.autoRefresh.status,
    collectedAt: data.autoRefresh.lastAttemptAt, ...data.autoRefresh.coverage,
    channelResults: data.autoRefresh.channels
  };
  console.log(JSON.stringify(summary, null, 2));
  for (const result of results.filter(item => item.status === 'error')) console.warn('::warning::' + result.id + ': ' + result.error);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, '## Public YouTube refresh\n\n```json\n' + JSON.stringify(summary, null, 2) + '\n```\n\nOriginal provider scores and metadata timestamps are preserved. Own ratios use only this run’s official public RSS counts.\n');
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
