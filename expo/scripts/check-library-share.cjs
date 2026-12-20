const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync('public/practice/share.js','utf8');
const url = 'https://app.masterclassio.com/learn/worksheet-2';
async function check(share, clipboard, expected) {
  const result = [];
  const button = {}, status = {setAttribute(){}};
  const host = {dataset:{share:'Share',done:'Copied'},append(){}};
  const document = {
    querySelector: s => s === '[data-share]' ? host : {href:url},
    createElement: tag => tag === 'button' ? button : status,
  };
  const navigator = {share:share && (async data => {
    if (share === 'cancel') throw {name:'AbortError'};
    result.push(data.url);
  }), clipboard:clipboard && {writeText:async value => result.push(value)}};
  require('node:vm').runInNewContext(source,{document,navigator,window:{prompt:(_,value)=>result.push(value)}});
  await button.onclick();
  assert.deepEqual(result,expected);
  assert.equal(status.textContent,!share && clipboard ? 'Copied' : '');
}
Promise.all([check(true,true,[url]),check('cancel',true,[]),check(false,true,[url]),check(false,false,[url])])
  .then(()=>console.log('Share, cancellation, clipboard and manual fallback passed.'));
