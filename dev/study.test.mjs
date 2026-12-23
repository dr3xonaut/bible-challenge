import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { title: '' };
const { parseYouTube } = await import('../site/study.js');
test('YouTube links', () => {
  const v = { kind: 'video', yt: 'abcdefghi_-' }, p = { kind: 'playlist', yt: 'PLabcdefghijkl' };
  for (const u of ['https://www.youtube.com/watch?v=abcdefghi_-', 'https://youtu.be/abcdefghi_-?si=x', 'https://music.youtube.com/watch?v=abcdefghi_-&list=RDx',
    'https://m.youtube.com/shorts/abcdefghi_-', ' https://youtube.com/live/abcdefghi_- ']) assert.deepEqual(parseYouTube(u), v, u);
  assert.deepEqual(parseYouTube('https://www.youtube.com/playlist?list=PLabcdefghijkl'), p);
  for (const u of ['', 'abcdefghi_-', 'https://evil.com/watch?v=abcdefghi_-', 'https://youtube.com.evil.com/watch?v=abcdefghi_-', 'javascript:alert(1)',
    'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/playlist?list=RDabcdefghijkl', 'https://www.youtube.com/@channel']) assert.equal(parseYouTube(u), null, u);
});
