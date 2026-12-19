import { createClient } from '@supabase/supabase-js';
const origin = 'https://app.masterclassio.com';
const kinds = {
  program: ['learning_programs', 'Learning program', 'program_overview', 'Map the units to your calendar and choose one outcome to check after each unit.'],
  plan: ['lesson_plans', 'Lesson plan', 'lesson_purpose', 'Preview the objective, choose a warm-up and save time for a final check of understanding.'],
  worksheet: ['worksheets', 'Worksheet', 'worksheet_type', 'Try the first item together. Work independently, then compare answers and explain one choice.'],
  exam: ['quick_exams', 'Exam', 'exam_length', 'Set a time limit before starting. Afterward, group mistakes by topic and revisit one skill.'],
  video: ['videos', 'Video', 'description', 'Predict three key ideas from the title. Watch once for the main idea and again for supporting details.'],
  oral_presentation: ['oral_presentations', 'Oral presentation', 'exercise_type', 'Prepare three talking points. Rehearse once, then present without reading and invite a question.'],
} as const;
type Kind = keyof typeof kinds;
const keys = Object.keys(kinds) as Kind[];
const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clean = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 420) : '';
const validId = /^(?:[1-9]\d{0,18}|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/;
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const missing = () => new Response('Page unavailable', { status: 404, headers });
const link = (slug: string, label: string) => '<a href="/learn/' + slug + '">' + escapeHtml(label) + '</a>';

function page(slug: string, title: string, intro: string, content: string, type = 'LearningResource', lang = 'en', education: Record<string, string> = {}) {
  const url = origin + '/learn/' + slug;
  const json = JSON.stringify({ '@context': 'https://schema.org', '@type': type, name: title, description: intro, url, ...education,
    publisher: { '@type': 'Organization', name: 'Master Classio', url: 'https://masterclassio.com/' } }).replaceAll('<', '\\u003c');
  const heading = escapeHtml(title);
  const desc = escapeHtml(intro);
  return new Response(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading} | Master Classio</title><meta name="description" content="${desc}">
<link rel="canonical" href="${url}"><link rel="stylesheet" href="/practice/lesson.css">
<meta property="og:title" content="${heading}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${url}">
<script type="application/ld+json">${json}</script></head>
<body><nav><a href="/">Master Classio</a>${link('library',lang === 'tr' ? 'Kaynaklar' : 'Teaching library')}</nav>
<main><header><h1 dir="auto">${heading}</h1><p dir="auto">${desc}</p></header>${content}</main>
<footer><a href="https://masterclassio.com/education/">Classio Education</a><a href="/">Classio</a></footer></body></html>`,
    { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

// Exams use the same server-only access as public-exams. Never query payload or identity columns.
async function rows(kind: Kind, id?: string, offset = 0, idsOnly = false) {
  const base = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = kind === 'exam' ? process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    : process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!key || !base) throw Error('Missing configuration');
  const [table,, extra] = kinds[kind];
  const fields = ['id','title','subject',kind === 'exam' ? 'level' : 'level_or_band'];
  if (id && kind === 'program') fields.push('total_units','total_topics');
  if (id && kind === 'exam') fields.push('exercise_types');
  if (id) fields.push('learner_stage', extra, ...(kind === 'program' ? [] : ['topic']));
  const client = createClient(base, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const query = client.from(table).select(idsOnly ? 'id' : fields.join(','))
    .eq('is_public', true).neq('status','archived').order('id');
  if (id) query.eq('id',id);
  const { data, error } = await query.range(offset, id ? offset : offset + 499);
  if (error) throw Error('Library unavailable');
  return (data ?? []) as unknown as Record<string, unknown>[];
}

async function directory(kind: Kind, idsOnly: boolean) {
  const entries = [];
  for (let offset = 0; ; offset += 500) {
    const batch = await rows(kind, undefined, offset, idsOnly);
    for (const row of batch) {
      const id = String(row.id);
      if (validId.test(id)) entries.push({ slug: kind + '-' + id, label: [clean(row.title) || kinds[kind][1], clean(row.level_or_band || row.level)].filter(Boolean).join(' · ') });
    }
    if (batch.length < 500) return entries;
  }
}

const guides = {
  'ai-lesson-planner': ['AI lesson plan generator','plan','Plan a lesson around one observable outcome. Start with a level, a topic and the time available.',
    'B1 English · 45 minutes · Travel delays','By the end, learners can explain a delay and propose another route.','5 min · Describe a missed train.','15 min · Model “because” and “so” in two short dialogues.','20 min · Pairs negotiate a new route. Switch roles halfway.','5 min · Each learner records a revised travel plan.'],
  'ai-worksheet-generator': ['AI worksheet generator','worksheet','Build a worksheet that moves from a guided example to independent practice.',
    'A2 English · Present simple','Give learners a model, two gap fills and one question about their own routine.','Model · I cycle to school. My sister cycles to school.','Complete · Ali ___ (walk) to class. We ___ (take) the bus.','Write · How does a friend get to school?','Check · walks, take. Look for third-person singular endings.'],
  'ai-exam-generator': ['AI exam generator','exam','Design a short assessment around a specific skill and review the answers before assigning it.',
    'A1 Spanish · Telling the time','Check whether a learner can distinguish singular and plural time expressions.','Choose · ___ la una. (Es / Son)','Write · Express 3:30 in Spanish.','Apply · Answer “¿A qué hora empieza la clase?” for a 9:00 start.','Key · Es. Son las tres y media. A las nueve. Allow equivalent answers.'],
  'ai-learning-program': ['AI learning program planner','program','Turn a broad goal into a sequence of lessons with a clear final task.',
    'A2 English · Four sessions at a hotel','Plan a short course ending in a hotel check-in role play.','Session 1 · Spell names and confirm dates.','Session 2 · Compare rooms and prices.','Session 3 · Ask politely for help with a problem.','Session 4 · Complete a check-in and resolve one unexpected issue.'],
} as const;
const lessons = {
  'istanbul-ingilizce-ozel-ders': ['İngilizce','Günlük konuşma, okul veya iş İngilizcesi için hedefinizi belirleyin. Örneğin bir toplantıda görüşünüzü açıklama becerisiyle başlayabilirsiniz.',
    'Bir toplantıda öneri sunma','I think we should meet earlier because the journey takes an hour.','Önce kendi önerinizi söyleyin. Ardından “because” ile gerekçenizi ekleyin. Karşınızdaki kişi başka bir saat önerirse nasıl yanıt verirsiniz?', 'english-a2-daily-routines'],
  'istanbul-ispanyolca-ozel-ders': ['İspanyolca','İspanyolcaya yeni başlıyorsanız selamlaşma, sipariş verme ve yol sorma gibi günlük durumlarla pratik yapabilirsiniz.',
    'Kafede sipariş verme','Quisiera un café con leche, por favor. ¿Cuánto es?','Sütlü kahve yerine çay sipariş etmek için “un café con leche” ifadesini “un té” ile değiştirin. Ardından fiyatı sorun.', 'spanish-a1-cafe'],
} as const;
const guideLinks = Object.entries(guides).map(([slug,[name]]) => link(slug,name)).join(' · ');
const lessonLinks = Object.entries(lessons).map(([slug,[name]]) => link(slug,'İstanbul’da ' + name + ' özel ders')).join(' · ');

export async function GET(request: Request) {
  const slug = new URL(request.url).pathname.split('/').pop() || '';
  if (Object.hasOwn(guides,slug)) {
    const [title,tool,intro,example,goal,...steps] = guides[slug as keyof typeof guides];
    return page(slug,title,intro,`<section><h2>${example}</h2><p>${goal}</p><ol>${steps.map(step => '<li>'+step+'</li>').join('')}</ol></section>
      <aside><a href="/?from=explorer&amp;tool=${tool}">Open the ${title}</a><p>Use the example above or enter your own topic. Review the result for accuracy and level before sharing.</p></aside><nav>${guideLinks}</nav>`, 'WebPage');
  }
  if (Object.hasOwn(lessons,slug)) {
    const [lang,intro,topic,example,task,file] = lessons[slug as keyof typeof lessons];
    const title = 'İstanbul’da ' + lang + ' özel ders';
    return page(slug,title,intro,`<section><h2>Örnek etkinlik · ${topic}</h2><strong>${example}</strong><p>${task}</p>
      <a href="/practice/${file}.html">Ücretsiz çalışma kâğıdını aç (İngilizce yönergeler)</a></section>
      <aside><h2>Ders hakkında bilgi alın</h2><p>Seviyenizi, hedefinizi, tercih ettiğiniz günleri ve çevrim içi ya da yüz yüze ders tercihinizi yazın. İstanbul’un tüm ilçelerinden gelen evde ders taleplerini ulaşım ve ders programına göre değerlendiriyoruz. Yüz yüze ders için ilçenizi de belirtin. Uygun saatleri ve ders ücretini sorun.</p>
      <a href="mailto:info@masterclassio.com?subject=${encodeURIComponent(title+' · Classio web')}&amp;body=${encodeURIComponent('Merhaba, dersler hakkında bilgi almak istiyorum.\r\nHedefim ve seviyem: \r\nUygun günlerim: \r\nSizi nasıl buldum (isteğe bağlı): ')}">E-posta ile ${lang} dersi hakkında bilgi alın</a></aside><nav>${lessonLinks}</nav>`, 'WebPage','tr');
  }
  try {
    if (slug === 'sitemap.xml') {
      const groups = await Promise.all(keys.map(kind => directory(kind,true)));
      const paths = ['library',...Object.keys(guides),...Object.keys(lessons),...keys,...groups.flat().map(item => item.slug)];
      return new Response('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + paths.map(path => '<url><loc>'+origin+'/learn/'+path+'</loc></url>').join('') + '</urlset>',
        { headers: { ...headers, 'Content-Type': 'application/xml; charset=utf-8' } });
    }
    if (slug === 'library') return page(slug,'Classio teaching library','Browse public resources by type or try a sample activity.',
      '<section><h2>Public materials</h2><nav>'+keys.map(kind => link(kind,kinds[kind][1])).join('')+'</nav></section><section><h2>Teacher tools</h2>'+guideLinks+'</section><aside>'+lessonLinks+'</aside>', 'CollectionPage');
    if (Object.hasOwn(kinds,slug)) {
      const kind = slug as Kind;
      const items = await directory(kind,false);
      return page(slug,kinds[kind][1]+' library','Choose a public resource to preview it and open it in Classio.',
        '<section><ul>'+items.map(item => '<li dir="auto">'+link(item.slug,item.label)+'</li>').join('')+'</ul></section>', 'CollectionPage');
    }
    const split = slug.indexOf('-');
    const kind = slug.slice(0,split) as Kind;
    const id = slug.slice(split+1);
    if (split < 1 || !Object.hasOwn(kinds,kind) || !validId.test(id)) return missing();
    const [row] = await rows(kind,id);
    if (!row) return missing();
    const [,label,extra,tip] = kinds[kind];
    const title = clean(row.title) || clean(row.topic) || label;
    const level = clean(row.level || row.level_or_band);
    const subject = clean(row.subject);
    const topic = clean(row.topic) || title;
    const info = [level,subject,label,clean(row.learner_stage)].filter(Boolean).join(' · ');
    const counts = kind === 'program' ? [['Units',row.total_units],['Topics',row.total_topics]]
      .filter(([,n]) => typeof n === 'number' && n > 0).map(([name,n]) => name + ': ' + n).join(' · ') : '';
    const exercises = Array.isArray(row.exercise_types) ? row.exercise_types.map(clean).filter(Boolean).slice(0,8).join(', ') : '';
    const focus = '<bdi>' + escapeHtml(topic) + '</bdi>';
    const activities = {
      program: ['Choose a starting point', 'Write one question about '+focus+' that you want to answer. Find the unit that addresses it. After that unit, answer without looking and identify what to revisit.'],
      plan: ['Exit ticket', 'Ask learners to explain '+focus+' in one sentence, give an example and write a question for the next lesson. Use the questions to plan your review.'],
      worksheet: ['Try it in pairs', 'Before opening the worksheet, write two examples related to '+focus+'. After the first task, trade examples and explain how each one fits the task.'],
      exam: ['Review after the exam', 'For each missed question on '+focus+', write the reason for your first choice and the clue you missed. Try a similar question the following day.'],
      video: ['Watch with a purpose', 'What do you already know about '+focus+'? Pause halfway and predict what comes next. At the end, note one detail that confirmed or changed your prediction.'],
      oral_presentation: ['Rehearsal prompt', 'Introduce '+focus+' in one sentence. Give a concrete example, explain why it matters and finish with a question for your audience.'],
    };
    const [activity,task] = activities[kind];
    const summary = [...new Set([clean(row.topic),clean(row[extra]),counts,exercises])].filter(x=>x && x!==title).map(x=>'<p dir="auto">'+escapeHtml(x)+'</p>').join('');
    return page(slug,title,info + " — " + topic,`<section><h2>${label} overview</h2>${summary}<a href="/?resourceKind=${kind}&amp;resourceId=${id}">Open this resource in Classio</a></section><aside><h2>${activity}</h2><p>${task}</p></aside><section><h2>Teaching tip</h2>${tip}</section><nav>${link(kind,'Browse similar materials')}${link('ai-lesson-planner','Plan a lesson')}</nav>`, 'LearningResource', 'en', { learningResourceType: label, ...(level ? { educationalLevel: level } : {}), about: topic });
  } catch {
    return new Response('Temporarily unavailable', { status: 503, headers: { ...headers,'Retry-After':'60' } });
  }
}
