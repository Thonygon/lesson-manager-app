// Test the exported function with synthetic public data, never a live account.
const assert = require('node:assert/strict');
const { GET } = require('../dist/server/_expo/functions/learn/[slug]+api.js');
const run = slug => GET(new Request('https://app.masterclassio.com/learn/' + slug));
Object.assign(process.env, {
  SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'public',
  SUPABASE_SECRET_KEY: 'server',
});
// The app viewer and the server-rendered learn pages use different renderers.
const ts = require('typescript');
const source = require('node:fs').readFileSync('src/services/public-data.ts','utf8');
const service = {};
const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}});
new Function('exports','require',compiled.outputText)(service,()=>({hostingApiUrl:path=>path}));
const intro = service.resourceIntroduction;
for (const raw of [{worksheet_type:'fill_in_the_blanks'}, {lesson_purpose:'review_topic'}, {exam_length:'short'}, {exercise_type:'picture_description'}]) {
  assert.equal(intro(raw),'');
  assert.equal(intro({...raw,description:Object.values(raw)[0]}),'');
  assert.equal(intro({...raw,description:'Practise el pretérito perfecto.'}),'Practise el pretérito perfecto.');
}
assert.equal(intro({program_overview:'  Unit overview  '}),'Unit overview');
assert.equal(intro({description:'Watch the video about file_names.'}),'Watch the video about file_names.');
const thumbnailModule = {};
new Function('exports','require',ts.transpileModule(require('node:fs').readFileSync('src/server/card-thumbnail.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(thumbnailModule,require);
const saved = thumbnailModule.generatedCard('image/jpeg',require('node:fs').readFileSync('public/practice/catalog.jpg').toString('base64')).card_jpeg_v1;
assert.ok(saved?.startsWith('data:image/jpeg;base64,'));
assert.deepEqual(thumbnailModule.generatedCard('image/jpeg','bad'),{});
let stored = saved;
const seen = [];
let releasePeers, withdrawn = false;
global.fetch = async input => {
  const url = new URL(input.url || input);
  seen.push(url);
  const id = url.searchParams.get('id');
  if (id?.startsWith('neq.')) {
    assert.equal(url.searchParams.get('select'),'id,title');
    assert.equal(url.searchParams.get('limit'),'12');
    assert.equal(url.searchParams.get('subject'),'eq.english');
    assert.equal(url.searchParams.get('level') || url.searchParams.get('level_or_band'),'eq.A2');
    if (id === 'neq.9') await new Promise(resolve => { releasePeers = resolve; });
    if (id === 'neq.8') return Response.json({}, {status:503});
    return Response.json([{id:1,title:'Same resource'},{id:20,title:'City walks'},{id:21,title:'Travel & food <quiz>'},{id:22,title:'City walks'},{id:'bad',title:'Wrong id'}]);
  }
  if (withdrawn && id === 'eq.7') return Response.json([]);
  if (id === 'eq.2') return Response.json([]);
  if (id === 'eq.3') return Response.json({}, {status:403});
  const projection = url.searchParams.get('select');
  if (id === 'eq.13' && projection.includes('card:')) {
    if (withdrawn) return Response.json([]);
    return Response.json([{card:stored,cover:'data:image/jpeg;base64,/9j/AA=='}]);
  }
  if (projection.startsWith('section1:') || projection.startsWith('cover:') || projection.startsWith('thumbnail_url')) {
    if (id === 'eq.12') return Response.json([projection.includes('section2:') ? {section2:'data:image/jpeg;base64,/9j/AA=='} : {}]);
    if (id === 'eq.7') return Response.json([{cover:'data:image/jpeg;base64,'+require('node:fs').readFileSync('public/practice/catalog.jpg').toString('base64')}]);
    if (id === 'eq.4') return Response.json([{cover:'data:image/svg+xml;base64,PHN2Zz4=',thumbnail_url:'https://example.invalid/private'}]);
    if (id === 'eq.5') return Response.json([{visual:'data:image/jpeg;base64,/9j/AA=='}]);
    return Response.json([{cover:'data:image/jpeg;base64,/9j/AA==',video_id:'abcdefghijkl'.slice(0,11)}]);
  }
  const count = url.pathname.endsWith('/worksheets') && !id && url.searchParams.get('offset') === '0' ? 500 : 1;
  return Response.json(Array.from({length:count},(_,i)=>({
    example1:'Where is <Anna>?',example2:'{"private":true}',directions:'Read the passage.',prompt:'What time does Maria get up?',subject: i % 2 ? 'English' : 'english', level_or_band: 'A2', learner_stage: 'upper_secondary', worksheet_type: 'error_correction', lesson_purpose: id === 'eq.6' ? 'review_topic' : 'discussion_exploration', topic: 'Travel & food', total_units: 4, id: Number(url.searchParams.get('offset')) + i + 1, title:'</script><script>alert(1)</script>', author_name:'private-author-fixture',
  })));
};
async function test() {
  const client = {};
  const loaded = {exports:{}};
  const librarySource = require('node:fs').readFileSync('src/services/resource-library.ts','utf8');
  const libraryJS = ts.transpileModule(librarySource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  new Function('exports','require',libraryJS.outputText)(loaded.exports,()=>({requireSupabase:()=>client}));
  const cover = {operation_id:'generation',image_data_url:'original',card_jpeg_v1:'small'};
  const calls = [];
  client.rpc = async (rpc,body) => { calls.push([rpc,body]); return {error:null}; };
  for (const kind of ['plan','exam','worksheet']) {
    await loaded.exports.saveLessonPlanCover('7',cover,kind);
    assert.deepEqual(calls.pop(),['classio_save_generated_cover',{p_resource_type:kind,p_resource_id:'7',p_operation_id:'generation',p_cover:cover}]);
  }

  for (const kind of ['program','worksheet','oral_presentation','plan','exam']) {
    const expected = '/learn/thumb-'+kind+'-432';
    assert.deepEqual(await service.getPublicResourcePreviewImages(kind,['432','0','../bad']),{'432':expected});
  }
  assert.deepEqual(await service.getPublicResourcePreviewImages('video',['432']),{});
  const examId = '0272842b-7e20-446f-a812-387551baaeba';
  assert.deepEqual(await service.getPublicResourcePreviewImages('exam',[examId,'../bad']),{[examId]:'/learn/thumb-exam-'+examId});

  for (const group of require('../src/lib/software-pages.json')) {
    for (const [lang,[slug,title]] of Object.entries(group)) {
      const response = await run(slug);
      assert.equal(response.status,200);
      const html = await response.text();
      assert.ok(html.includes(title) && html.includes('mode=sign-up&amp;entry='+slug));
      assert.ok(html.includes('lang="'+lang+'"'));
      for (const [path] of Object.values(group)) assert.ok(html.includes('/learn/'+path));
    }
  }
  for (const slug of ['other-1','worksheet-1x','exam-0','__proto__','plan-']) assert.equal((await run(slug)).status,404);
  assert.equal(seen.length,0);
  for (const slug of ['english','a2']) {
    const html = await (await run(slug)).text();
    assert.ok(html.includes('/?resourceKind=worksheet&amp;resourceId=1&amp;audience=teacher"') && html.includes('/?resourceKind=worksheet&amp;resourceId=2&amp;audience=teacher"'));
    assert.ok(html.includes('/?resourceKind=worksheet&amp;resourceId=501&amp;audience=teacher"'));
  }
  for (const [slug,lang] of [['ai-exam-generator','en'],['generador-de-examenes-ia','es'],['yapay-zeka-sinav-hazirlama','tr']]) {
    const html = await (await run(slug)).text();
    assert.ok(html.includes('<html lang="'+lang+'">'));
    assert.ok(html.includes('tool=exam'));
    assert.equal(html.match(/hreflang=/g).length,3);
  }
  const xml = await (await run('sitemap.xml')).text();
  assert.ok(xml.includes('worksheet-501</loc>'));
  const redirect = await run('library');
  assert.equal(redirect.status,301);
  assert.equal(redirect.headers.get('location'),'https://masterclassio.com/resources/');
  assert.ok(!xml.includes('/learn/library</loc>') && xml.includes('/learn/topics</loc>'));
  for (const [id,label] of [['1','Discussion and exploration'],['6','Review topic']]) {
    const html = await (await run('plan-'+id)).text();
    assert.match(html, /<nav aria-label="Resource actions" class="share screen" [^>]+><a href="[^"]+">Full lesson plan<\/a><a href="[^"]+">Student view<\/a><\/nav>/);
    assert.equal(html.split('>Full lesson plan</a>').length,2);
    assert.equal(html.split('data-share="Share"').length,2);
    assert.ok(html.indexOf('Examples from this lesson') < html.indexOf('data-share="Share"'));
    assert.match(html,/>Full lesson plan<\/a><a [^>]+>Student view<\/a>/);
    assert.ok(html.includes('Where is &lt;Anna&gt;?') && !html.includes('"private":true'));
    assert.ok(html.includes('Student view') && html.includes('Preview · '));
    assert.ok(html.includes(label) && !/discussion_exploration|review_topic/.test(html));
  }
  const original = Buffer.from(await (await run('cover-plan-7')).arrayBuffer());
  for (const prefix of ['cover','thumb']) {
    const legacy = await run(prefix+'-exam-12');
    assert.equal(legacy.headers.get('content-type'),'image/jpeg');
  }
  const before = seen.length;
  await run('thumb-exam-1');
  assert.equal(seen.length - before,1);
  assert.ok(!seen.at(-1).searchParams.get('select').includes('section1:'));
  const thumb = Buffer.from(await (await run('thumb-plan-7')).arrayBuffer());
  assert.deepEqual(original,require('node:fs').readFileSync('public/practice/catalog.jpg'));
  assert.deepEqual(Buffer.from(await (await run('thumb-plan-7')).arrayBuffer()),thumb);
  assert.ok(thumb.length < original.length);
  assert.equal(require('jpeg-js').decode(thumb).width,480);
  const linked = await (await run('plan-1')).text();
  assert.ok(linked.includes('More A2 English resources') && linked.includes('Travel &amp; food &lt;quiz&gt;'));
  assert.ok(linked.includes('resourceKind=plan&amp;resourceId=21&amp;audience=teacher') && linked.includes('/learn/thumb-plan-21'));
  assert.ok(linked.indexOf('/learn/plan-21"') < linked.indexOf('/learn/plan-20"'));
  assert.ok(!linked.includes('Same resource') && !linked.includes('Wrong id'));
  assert.equal(linked.split('City walks').length,3);
  const unavailable = await run('plan-8');
  assert.equal(unavailable.status,200);
  assert.ok(!(await unavailable.text()).includes('More A2 English resources'));
  const cards = await (await run('worksheet')).text();
  assert.ok(cards.includes('data-format="Worksheet" data-subject="English" data-level="A2"'));
  assert.ok(cards.includes('class="facets"') && !cards.includes('<script>alert'));
  const library = await (await run('topics')).text();
  for (const route of ['topics','english-a2','worksheet-1','teacher-planning-software','ai-lesson-planner']) {
    const content = await (await run(route)).text();
    assert.ok(content.includes('data-theme-toggle') && content.includes('classio-icon-small.png') && content.includes('https://masterclassio.com/resources/'));
  }
  for (const subject of ['english','spanish']) {
    for (const level of ['a1','a2','b1','b2','c1','c2']) {
      const slug = subject+'-'+level;
      assert.ok(xml.includes('/learn/'+slug+'</loc>') && library.includes('/learn/'+slug+'"'));
      const page = await (await run(slug)).text();
      assert.equal(page.includes('/?resourceKind=worksheet&amp;resourceId=501&amp;audience=teacher"'),slug === 'english-a2');
      assert.ok(page.includes('<strong lang='));
      assert.equal(page.includes('class="finder screen"'),slug === 'english-a2');
      if (level.startsWith('c')) assert.ok(page.includes('Check your response'));
    }
  }
  const detail = await (await run('worksheet-1')).text();
  assert.ok(detail.includes('What time does Maria get up?') && detail.includes('Read the passage.'));
  assert.ok(cards.includes('href="/learn/worksheet-1"'));
  assert.ok(detail.includes('/learn/english-a2"') && detail.includes('A2 English Worksheet'));
  assert.ok(detail.includes('Upper secondary') && detail.includes('Error correction'));
  assert.ok(!detail.includes('upper_secondary') && !detail.includes('error_correction'));
  assert.ok(detail.includes('/learn/private-english-lessons-istanbul'));
  assert.ok(detail.includes('data-share="Share"') && detail.includes('og:image'));
  assert.ok(detail.includes('/?from=explorer&amp;tool=worksheet"'));
  for (const subject of ['english', 'spanish']) {
    const slug = 'private-'+subject+'-lessons-istanbul';
    const html = await (await run(slug)).text();
    const variants = [...html.matchAll(/hreflang="(.*?)" href="https:\/\/app.masterclassio.com\/learn\/(.*?)"/g)];
    assert.equal(variants.length, 3);
    for (const [, language, path] of variants) {
      assert.ok(xml.includes('/learn/'+path+'</loc>'));
      const page = await (await run(path)).text();
      assert.ok(page.includes('<html lang="'+language+'">'));
      assert.ok(page.includes('mailto:info@masterclassio.com?subject='));
      assert.ok(page.includes('resourceKind=worksheet&amp;resourceId='+(subject === 'english' ? '85' : '65')+'&amp;audience=teacher'));
      for (const [tag] of variants) assert.ok(page.includes(tag));
    }
  }
  for(const kind of ['exam','program','plan','video','oral_presentation','worksheet']) {
    assert.ok(xml.includes(kind+'-1</loc>'));
    const res = await run(kind+'-1');
    assert.equal(res.status,200);
    assert.match(res.headers.get('cache-control'),/no-store/);
    const html = await res.text();
    assert.ok(!html.includes('<script>alert') && !html.includes('private-author-fixture'));
    assert.ok(html.includes('Explore more resources</h2><nav>'));
    assert.equal(html.includes('Create your own</h2><nav>'), ['plan','program','worksheet','exam'].includes(kind));
    assert.equal(html.split('aria-label="Resource actions"').length,2);
    assert.equal(html.split('data-share="Share"').length,2);
    assert.ok(!html.includes('Open full ') && html.includes('>Student view</a>'));
    assert.equal(false, html.split('<main>')[1].split('</header>')[0].includes('/?resourceKind='+kind+'&amp;resourceId=1'));
    for (const audience of ['teacher','student']) assert.ok(html.includes('/?resourceKind='+kind+'&amp;resourceId=1&amp;audience='+audience));
    assert.ok(!html.includes('Teaching tip'));
    assert.ok(html.includes('Travel &amp; food'));
    if (kind === 'program') assert.ok(html.includes('Units: 4'));
    const schema = JSON.parse(html.split('application/ld+json">')[1].split('</script>')[0]);
    assert.equal(schema.educationalLevel, 'A2');
    assert.equal(schema.about, 'Travel & food');
  }
  assert.equal((await run('worksheet-2')).status,404);
  assert.equal((await run('worksheet-3')).status,503);
  for (const kind of ['program','plan','worksheet','oral_presentation','exam','video']) {
    assert.equal((await run('thumb-'+kind+'-2')).status,404);
    assert.equal((await run('thumb-'+kind+'-4')).headers.get('location'),'https://app.masterclassio.com/practice/catalog-card.jpg');
    const art = await run('cover-'+kind+'-1');
    if (kind === 'video') assert.equal(art.headers.get('location'),'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
    else assert.equal(art.headers.get('content-type'),'image/jpeg');
    assert.equal((await run('cover-'+kind+'-2')).status,404);
    assert.equal((await run('cover-'+kind+'-4')).headers.get('location'),'https://app.masterclassio.com/practice/catalog.jpg');
  }
  assert.equal((await run('cover-worksheet-5')).headers.get('content-type'),'image/jpeg');
  assert.equal((await run('cover-worksheet-0')).status,404);
  assert.ok(cards.includes('src="/learn/thumb-worksheet-1"') && cards.includes('class="site-footer"') && cards.includes('live-background.js'));
  for (const kind of ['program','plan','exam','worksheet','oral_presentation']) {
    for (let i=0;i<2;i++) {
      const r = await run('thumb-'+kind+'-13');
      assert.equal(Buffer.from(await r.arrayBuffer()).toString('base64'),saved.split(',')[1]);
    }
    assert.match(seen.at(-1).searchParams.get('select'),/^card:\w+->cover_image->>card_jpeg_v1$/);
    assert.equal((await (await run('cover-'+kind+'-13')).arrayBuffer()).byteLength,4);
  }
  stored = 'broken';
  assert.equal((await (await run('thumb-plan-13')).arrayBuffer()).byteLength,4);
  withdrawn = true;
  assert.equal((await run('thumb-exam-13')).status,404);
  assert.equal((await run('thumb-plan-7')).status,404);
  const reader = (await run('worksheet-9')).body.getReader();
  const first = Buffer.from((await reader.read()).value).toString();
  assert.ok(first.includes('Full worksheet') && !first.includes('City walks'));
  await new Promise(resolve => setImmediate(resolve));
  releasePeers();
  const last = Buffer.from((await reader.read()).value).toString();
  assert.ok(last.includes('City walks') && last.endsWith('</html>'));
  assert.ok((await reader.read()).done);
  for (const url of seen) {
    assert.equal(url.searchParams.get('is_public'),'eq.true');
    assert.equal(url.searchParams.get('status'),'neq.archived');
    const projection = url.searchParams.get('select');
    if (projection.startsWith('card:') || projection.startsWith('section1:') || projection.startsWith('cover:')) {
      for (const field of projection.split(',')) {
        if (field.startsWith('card:')) {
          assert.match(field,/^card:(plan_json|program_data|exam_data|worksheet_json|oral_data)->cover_image->>card_jpeg_v1$/);
          continue;
        }
        if (field.startsWith('section')) {
          assert.match(field,/^section([0-5]):exam_data->sections->\1->visual_support->>image_data_url$/);
          continue;
        }
        assert.match(field,/^(cover|visual):(plan_json|program_data|exam_data|worksheet_json|oral_data)->(cover_image|visual_supports->0|picture)->>image_data_url$/);
      }
      continue;
    }
    const basic = projection.split(',').filter(field=>!['directions:worksheet_json->>instructions','prompt:worksheet_json->questions->>0','directions:plan_json->>objective','example1:plan_json->core_examples->>0','example2:plan_json->core_examples->>1','directions:exam_data->>instructions','directions:oral_data->>student_instructions'].includes(field));
    assert.doesNotMatch(basic.join(','),/\*|email|author|student|answer|_json|exam_data|oral_data/);
  }
  console.log('All six categories, visibility filters, pagination, HTML escaping and failure handling passed.');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
