// Run after an Expo web export. Check the document before hydration.
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const read = path => readFileSync('dist/client/' + path, 'utf8');
const origin = 'https://app.masterclassio.com';
const sitemap = read('sitemap.xml');
const home = readFileSync('dist/server/index.html', 'utf8');
assert.ok(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'));
const pages = readdirSync('dist/client/practice').filter(file => file.endsWith('.html'));
assert.ok(pages.length >= 2);
const paths = ['/', ...pages.map(file => '/practice/' + file)];
assert.deepEqual(Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), m => m[1]).sort(),
  paths.map(path => origin + path).sort());
for (const path of paths) {
  const html = path === '/' ? home : read(path.slice(1));
  assert.ok(html.includes('rel="canonical" href="' + origin + path + '"'), path);
  assert.match(html, /<title[^>]*>[^<]*Master Classio/);
  assert.match(html, /name="description" content="[^"]+"/);
  if (path === '/') continue;
  assert.ok(home.includes('href="' + path + '"'));
  assert.match(html, /<h1>.+<\/h1>/);
  assert.match(html, /<details>.+<\/details>/);
  for (const [, link] of html.matchAll(/href="(\/[^"]+)"/g)) {
    if (link.startsWith('/learn/')) {
      assert.ok(['/learn/private-english-lessons-istanbul', '/learn/private-spanish-lessons-istanbul'].includes(link));
    } else if (link !== '/') assert.ok(read(link.slice(1)).length);
  }
}
assert.match(read('practice/lesson.css'), /@media print/);
console.log('Verified homepage, sitemap, canonical URLs and printable resources.');

assert.ok(readFileSync('dist/server/sign-in.html', 'utf8').includes('rel="canonical" href="https://app.masterclassio.com/sign-in"'));
