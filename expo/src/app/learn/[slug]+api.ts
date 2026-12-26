import { seasonKeys, seasons } from '../../lib/seasons';
import { cardThumbnail } from '../../server/card-thumbnail';
import { lessonPurposeOption } from '../../lib/lesson-purpose';
import shell from '../../lib/public-shell.json';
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
const viewer = (kind: Kind, id: string, audience: 'teacher' | 'student' = 'teacher') =>
  '/?resourceKind='+kind+'&amp;resourceId='+id+'&amp;audience='+audience;
const link = (slug: string, label: string) => '<a href="/learn/' + slug + '">' + escapeHtml(label) + '</a>';

import software from '../../lib/software-pages.json';
const softwarePages = software.flatMap((group,index) => {
  const variants = {en:group.en[0],es:group.es[0],tr:group.tr[0]};
  return (['en','es','tr'] as const).map(lang => ({
    lang, variants, slug:variants[lang], copy:group[lang], image:index+1,
  }));
});

function page(slug: string, title: string, intro: string, content: string, type = 'LearningResource', lang = 'en', education: Record<string, string> = {}, header = intro, primaryAction = '', recommendations?: Promise<string>) {
  const variants = guideRoutes.find(item => item.slug === slug)?.variants ?? tutoring.find(item => item.slug === slug)?.variants ?? softwarePages.find(item => item.slug === slug)?.variants;
  const alternates = variants ? Object.entries(variants).map(([code,path]) =>
    '<link rel="alternate" hreflang="'+code+'" href="'+origin+'/learn/'+path+'">').join('') : '';
  const url = origin + '/learn/' + slug;
  const json = JSON.stringify({ '@context': 'https://schema.org', '@type': type, name: title, description: intro, url, inLanguage: lang, ...education,
    ...(primaryAction ? { image:origin+'/learn/cover-'+slug, isAccessibleForFree:true, mainEntityOfPage:url } : {}),
    publisher: { '@type': 'Organization', name: 'Master Classio', url: 'https://masterclassio.com/' } }).replaceAll('<', '\\u003c');
  const heading = escapeHtml(title);
  const context = [education.educationalLevel,education.teaches,education.learningResourceType]
    .filter(value => value && !title.toLowerCase().includes(value.toLowerCase())).join(' ');
  const [share,done,copy] = lang === 'es' ? ['Compartir','Enlace copiado','Copiar enlace']
    : lang === 'tr' ? ['Paylaş','Bağlantı kopyalandı','Bağlantıyı kopyala']
    : ['Share','Link copied','Copy link'];
  const searchTitle = heading + (context ? ' – '+escapeHtml(context) : '');
  const [teachers,resources,category] = {
    en:['Find a teacher','Resources','Teaching guide'],
    es:['Buscar profesor','Recursos','Guía docente'],
    tr:['Öğretmen bul','Materyaller','Öğretmen rehberi'],
  }[lang as 'en'|'es'|'tr'];
  const picture = primaryAction ? '/learn/cover-'+slug : '/practice/catalog.jpg';
  const art = !primaryAction ? '' :
    `<img data-cover src="${picture}" width="1448" height="1086" alt="" fetchpriority="high">`;
  const inlineActions = content.includes('<!--resource-actions-->');
  const actionTag = inlineActions ? 'nav' : 'div';
  const actionRow = `<${actionTag}${inlineActions ? ' aria-label="Resource actions"' : ''} class="share screen" data-share="${share}" data-done="${done}" data-copy="${copy}">${primaryAction}</${actionTag}>`;
  const desc = escapeHtml(intro);
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${searchTitle} | Master Classio</title><meta name="description" content="${desc}">
${alternates}<link rel="canonical" href="${url}"><link rel="icon" href="/practice/classio-icon-small.png"><script src="/practice/theme.js?v=38"></script>${shell.head}
<meta property="og:title" content="${searchTitle}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${url}">
<meta property="og:site_name" content="Master Classio"><meta property="og:type" content="website">
<meta property="og:image" content="${origin}${picture}"><meta property="og:image:alt" content="Master Classio">
<script defer src="/practice/share.js?v=37"></script>
<script type="application/ld+json">${json}</script></head>
<body>${shell.header}
<main><header class="${art ? 'hero' : 'compact-intro'}"><div><a class="kicker" href="https://masterclassio.com/resources/">${education.learningResourceType ? escapeHtml(education.learningResourceType) : tutoring.some(item => item.slug === slug) ? teachers : variants ? category : resources}</a><h1 dir="auto">${heading}</h1><p dir="auto">${escapeHtml(header)}</p>${inlineActions ? '' : actionRow}</div>${art}</header>${inlineActions ? content.replace('<!--resource-actions-->', () => actionRow) : content}</main>
${shell.footer}</body></html>`;
  const options = { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } };
  if (!recommendations) return new Response(html,options);
  // Flush the hero and core lesson before waiting for optional links.
  const [first,last] = html.split('<!--recommendations-->');
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(encoder.encode(first)); },
    async pull(controller) {
      const links = await recommendations.catch(() => '');
      if (controller.desiredSize === null || controller.desiredSize === 0) return;
      controller.enqueue(encoder.encode(links + last));
      controller.close();
    },
  }),options);
}

// Exams use the same server-only access as public-exams. Never query payload or identity columns.
async function rows(kind: Kind, id?: string, offset = 0, idsOnly = false, artwork: boolean | 'card' | 'stored' = false, peers?: {subject:string;level:string;exclude:string}, laterSections = false) {
  const base = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = kind === 'exam' ? process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    : process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!key || !base) throw Error('Missing configuration');
  const [table,, extra] = kinds[kind];
  const fields = ['id','title','subject',kind === 'exam' ? 'level' : 'level_or_band'];
  // Allow only learner-facing text. Never select an entire assessment or answer key.
  if (id && kind === 'worksheet') fields.push('directions:worksheet_json->>instructions','prompt:worksheet_json->questions->>0');
  if (id && kind === 'plan') fields.push('directions:plan_json->>objective','example1:plan_json->core_examples->>0','example2:plan_json->core_examples->>1');
  if (id && kind === 'exam') fields.push('directions:exam_data->>instructions');
  if (id && kind === 'oral_presentation') fields.push('directions:oral_data->>student_instructions');
  if (id && kind === 'program') fields.push('total_units','total_topics');
  if (id && kind === 'exam') fields.push('exercise_types');
  if (id) fields.push('learner_stage', extra, ...(kind === 'program' ? [] : ['topic']));
  const client = createClient(base, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const projection = laterSections && kind === 'exam' ? laterExamImages : peers ? 'id,title' : artwork ? artworkFields(kind,artwork) : idsOnly ? 'id' : fields.join(',');
  const query = client.from(table).select(projection)
    .eq('is_public', true).neq('status','archived').order('id');
  if (peers) {
    query.eq('subject',peers.subject).eq(kind === 'exam' ? 'level' : 'level_or_band',peers.level)
      .neq('id',peers.exclude).abortSignal(AbortSignal.timeout(750));
  }
  if (id) query.eq('id',id);
  const { data, error } = await query.range(offset, peers ? 11 : id ? offset : offset + 499);
  if (error) throw Error('Library unavailable');
  return (data ?? []) as unknown as Record<string, unknown>[];
}

// One optional, bounded query. A failed lookup must not block the requested resource.
async function relatedMaterials(kind: Kind, id: string, subject: string, level: string, title: string, topic: string) {
  if (!subject || !level) return '';
  try {
    const peers = await rows(kind,undefined,0,false,false,{subject,level,exclude:id});
    const terms = (value: string) => new Set(value.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []);
    const focus = terms(title+' '+topic);
    const seen = new Set([title.toLowerCase()]);
    const choices = peers.flatMap(row => {
      const name = clean(row.title);
      const other = String(row.id);
      if (!validId.test(other) || other === id || !name || seen.has(name.toLowerCase())) return [];
      seen.add(name.toLowerCase());
      const score = [...terms(name)].filter(word => focus.has(word)).length;
      return [{score,html:resourceCard(kind,{slug:kind+'-'+other,title:name,subject,level})}];
    }).sort((a,b)=>b.score-a.score).slice(0,3);
    const context = [level,subject.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())].join(' ');
    return choices.length ? '<section class="resource-group"><h2>More '+escapeHtml(context)+' resources</h2><ul class="related-cards">'+choices.map(x=>x.html).join('')+'</ul></section>' : '';
  } catch {
    return '';
  }
}

// Project only display images. Never return the underlying lesson or assessment data.
const imageFields: Record<Kind,string> = {
  program:'cover:program_data->cover_image->>image_data_url',
  plan:'cover:plan_json->cover_image->>image_data_url',
  worksheet:'cover:worksheet_json->cover_image->>image_data_url,visual:worksheet_json->visual_supports->0->>image_data_url',
  oral_presentation:'cover:oral_data->cover_image->>image_data_url,visual:oral_data->picture->>image_data_url',
  // Legacy exams store illustrations on individual sections. Project only image fields.
  exam:'cover:exam_data->cover_image->>image_data_url,section0:exam_data->sections->0->visual_support->>image_data_url',
  video:'thumbnail_url,video_id',
};

// Remember only which projection to try. Every read still verifies publication.
const storedCards = new Set<string>();
function artworkFields(kind: Kind, mode: true | 'stored' | 'card') {
  const fields = imageFields[kind];
  if (mode === true || kind === 'video') return fields;
  const column = fields.split('->')[0].slice('cover:'.length);
  const small = 'card:'+column+'->cover_image->>card_jpeg_v1';
  return mode === 'stored' ? small : fields+','+small;
}

function storedJpeg(value: unknown) {
  if (typeof value !== 'string' || value.length > 174787 || !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)) return;
  const bytes = Buffer.from(value.slice(23),'base64');
  if (bytes.length <= 131072 && bytes.length > 100 && bytes.toString('hex',0,3) === 'ffd8ff' && bytes.toString('hex',bytes.length-2) === 'ffd9') return bytes;
}

// Avoid downloading up to five extra full-size illustrations for a single card.
const laterExamImages = Array.from({length:5}, (_,i) =>
  `section${i+1}:exam_data->sections->${i+1}->visual_support->>image_data_url`).join(',');

// Per warm worker, at most 4 MiB of resized JPEGs. Never cache access decisions.
const previews = new Map<string, Buffer>();
async function preview(bytes: Buffer) {
  if (bytes.length < 48000 || bytes.length > 2200000) return bytes;
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))).toString('hex');
  const hit = previews.get(hash);
  if (hit) previews.delete(hash);
  const output = hit ?? cardThumbnail(bytes);
  if (output !== bytes && output.length <= 131072) {
    if (previews.size >= 32) previews.delete(previews.keys().next().value!);
    previews.set(hash,output);
  }
  return output;
}

async function resourceImage(slug: string, card = false) {
  const separator = slug.indexOf('-');
  const kind = slug.slice(0,separator) as Kind;
  const id = slug.slice(separator+1);
  if (separator < 1 || !Object.hasOwn(kinds,kind) || !validId.test(id)) return missing();
  const fallback = () => new Response(null, {status:302,headers:{...headers,Location:origin+(card ? '/practice/catalog-card.jpg' : '/practice/catalog.jpg')}});
  try {
    // First visit reads both fields so existing resources need no extra round trip.
    const compact = card && storedCards.has(slug);
    let [row] = await rows(kind,id,0,false,compact ? 'stored' : card ? 'card' : true);
    if (!row) return missing();
    if (card) {
      const saved = storedJpeg(row.card);
      if (saved) {
        if (storedCards.size >= 2048) storedCards.delete(storedCards.values().next().value!);
        storedCards.add(slug);
        return new Response(new Uint8Array(saved),{headers:{...headers,'Content-Type':'image/jpeg'}});
      }
      if (compact) {
        storedCards.delete(slug);
        [row] = await rows(kind,id,0,false,true);
      }
    }
    if (!row) return missing();
    if (kind === 'video') {
      const video = clean(row.video_id);
      const thumb = clean(row.thumbnail_url);
      const url = /^https:\/\/(?:img\.youtube\.com|i\.ytimg\.com)\/vi\/[A-Za-z0-9_-]{11}\/[a-z0-9_-]+\.jpg$/i.test(thumb)
        ? thumb : /^[A-Za-z0-9_-]{11}$/.test(video) ? 'https://i.ytimg.com/vi/'+video+'/hqdefault.jpg' : '';
      return url ? new Response(null,{status:302,headers:{...headers,Location:url}}) : fallback();
    }
    async function* candidates() {
      yield row.cover;
      yield row.visual;
      if (kind !== 'exam') return;
      yield row.section0;
      const [later] = await rows(kind,id,0,false,true,undefined,true);
      if (later) for (let i=1; i<=5; i++) yield later['section'+i];
    }
    for await (const image of candidates()) {
      if (typeof image !== 'string' || image.length > 5500000) continue;
      const prefix = /^data:image\/(jpeg|png|webp);base64,/.exec(image);
      if (!prefix) continue;
      const data = image.slice(prefix[0].length);
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) continue;
      const bytes = Buffer.from(data,'base64');
      const mime = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'jpeg'
        : bytes.toString('hex',0,8) === '89504e470d0a1a0a' ? 'png'
        : bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP' ? 'webp' : '';
      if (mime === prefix[1]) return new Response(new Uint8Array(card && mime === 'jpeg' ? await preview(bytes) : bytes),{headers:{...headers,'Content-Type':'image/'+mime}});
    }
  } catch {
    // Keep the page usable if the cover store is unavailable.
  }
  return fallback();
}

const symbols: Record<Kind,string> = {
  worksheet:'M5 3h14v18H5z M8 8h8M8 12h8M8 16h4',
  plan:'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 15l2 2 5-5',
  program:'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  exam:'M8 5H4v16h16V5h-4M8 3h8v4H8z M8 14l3 3 5-6',
  video:'M3 5h18v14H3z M10 9l5 3-5 3z',
  oral_presentation:'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6',
};

function resourceCard(kind: Kind, item: {slug:string;title:string;subject:string;level:string}) {
  const label = kinds[kind][1];
  const subject = escapeHtml(item.subject.replaceAll('_',' ').replace(/^./, c => c.toUpperCase()));
  const level = escapeHtml(item.level.toUpperCase());
  return `<li data-format="${label}" data-subject="${subject}" data-level="${level}">
    <a href="${viewer(kind,item.slug.slice(kind.length+1))}">
      <img data-cover loading="lazy" decoding="async" src="/learn/thumb-${item.slug}" alt="" width="320" height="180">
      <small><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[kind]}"/></svg>${label}</small>
      <bdi>${escapeHtml(item.title)}</bdi>
      <span class="card-meta">${[subject,level].filter(Boolean).join(' · ')}</span>
    </a><a class="resource-info" href="/learn/${item.slug}" aria-label="Preview · ${escapeHtml(item.title)}">Preview</a></li>`;
}

async function directory(kind: Kind, idsOnly: boolean) {
  const entries = [];
  for (let offset = 0; ; offset += 500) {
    const batch = await rows(kind, undefined, offset, idsOnly);
    for (const row of batch) {
      const id = String(row.id);
      if (validId.test(id)) entries.push({ subject: clean(row.subject).toLowerCase(), level: clean(row.level_or_band || row.level).toLowerCase(), slug: kind + '-' + id, title: clean(row.title) || kinds[kind][1] });
    }
    if (batch.length < 500) return entries;
  }
}

const translations = {
  es: {
    'ai-lesson-planner': ['planificador-de-clases-ia','Generador de planes de clase con IA','Diseña una clase a partir de un objetivo observable, el nivel y el tiempo disponible.','Inglés B1 · 45 minutos · Retrasos de viaje','Al terminar, cada estudiante podrá explicar un retraso y proponer otra ruta.','5 min · Describe una situación en la que perdiste un tren.','15 min · Presenta dos diálogos con «because» y «so».','20 min · En parejas, acordad otra ruta e intercambiad los papeles.','5 min · Cada estudiante graba su nuevo itinerario.'],
    'ai-worksheet-generator': ['generador-de-fichas-ia','Generador de fichas de trabajo con IA','Crea una ficha que pase de un ejemplo guiado a la práctica independiente.','Inglés A2 · Presente simple','Combina un modelo, dos huecos y una pregunta sobre hábitos.','Modelo · I cycle to school. My sister cycles to school.','Completa · Ali ___ (walk) to class. We ___ (take) the bus.','Escribe cómo llega un amigo a clase.','Soluciones · walks, take. Revisa la tercera persona del singular.'],
    'ai-exam-generator': ['generador-de-examenes-ia','Generador de exámenes con IA','Prepara una evaluación breve de una habilidad concreta. Revisa la clave antes de usarla.','Español A1 · La hora','Comprueba el uso del singular y del plural.','Elige · ___ la una. (Es / Son)','Escribe las 3:30 en palabras.','La clase empieza a las 9:00. Responde a «¿A qué hora empieza la clase?».','Clave · Es. Son las tres y media. A las nueve. Acepta respuestas equivalentes.'],
    'ai-learning-program': ['programa-de-aprendizaje-ia','Planificador de cursos con IA','Convierte una meta general en una secuencia de clases con una tarea final.','Inglés A2 · Cuatro sesiones en un hotel','Prepara una simulación de llegada al hotel.','Sesión 1 · Deletrear nombres y confirmar fechas.','Sesión 2 · Comparar habitaciones y precios.','Sesión 3 · Pedir ayuda con cortesía.','Sesión 4 · Registrarse en el hotel y resolver un imprevisto.'],
  },
  tr: {
    'ai-lesson-planner': ['yapay-zeka-ders-plani','Yapay zekâ ile ders planı hazırlama','Ders süresini, seviyeyi ve öğrencinin ders sonunda ne yapabileceğini belirleyin.','B1 İngilizce · 45 dakika · Yolculukta gecikmeler','Öğrenciler bir gecikmeyi açıklayıp alternatif bir güzergâh önerecek.','5 dk · Treni kaçırdığınız bir anı anlatın.','15 dk · İki kısa diyalogda “because” ve “so” kullanımını gösterin.','20 dk · İkişerli gruplar yeni bir rota belirlesin ve rolleri değiştirsin.','5 dk · Her öğrenci yeni yolculuk planını sesli kaydetsin.'],
    'ai-worksheet-generator': ['yapay-zeka-calisma-kagidi','Yapay zekâ ile çalışma kâğıdı hazırlama','Örnekten bağımsız uygulamaya ilerleyen bir çalışma kâğıdı hazırlayın.','A2 İngilizce · Geniş zaman','Bir örnek, iki boşluk doldurma sorusu ve günlük hayatla ilgili bir soru kullanın.','Örnek · I cycle to school. My sister cycles to school.','Tamamlayın · Ali ___ (walk) to class. We ___ (take) the bus.','Bir arkadaşınızın okula nasıl gittiğini yazın.','Cevaplar · walks, take. Üçüncü tekil şahıs ekini kontrol edin.'],
    'ai-exam-generator': ['yapay-zeka-sinav-hazirlama','Yapay zekâ ile sınav hazırlama','Tek bir beceriyi ölçen kısa bir sınav hazırlayın ve cevapları kontrol edin.','A1 İspanyolca · Saatler','Saat söylerken tekil ve çoğul kullanımlarını ölçün.','Seçin · ___ la una. (Es / Son)','Saat 3:30’u İspanyolca yazın.','Ders 9:00’da başlıyor. “¿A qué hora empieza la clase?” sorusunu yanıtlayın.','Cevaplar · Es. Son las tres y media. A las nueve. Eş değer yanıtları kabul edin.'],
    'ai-learning-program': ['yapay-zeka-egitim-programi','Yapay zekâ ile eğitim programı hazırlama','Genel bir hedefi somut bir uygulamayla biten ders dizisine dönüştürün.','A2 İngilizce · Otelde dört ders','Son derste öğrenciler otele giriş işlemlerini canlandıracak.','Ders 1 · İsimleri harf harf söyleme ve tarihleri doğrulama.','Ders 2 · Odaları ve fiyatları karşılaştırma.','Ders 3 · Kibarca yardım isteme.','Ders 4 · Otele giriş yapma ve beklenmedik bir sorunu çözme.'],
  },
} as const;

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
const guideLinks = Object.values(guides).map(([name,tool]) =>
  `<a href="/?from=explorer&amp;tool=${tool}">${escapeHtml(name)}</a>`).join('');
const tutoring = (Object.keys(lessons) as (keyof typeof lessons)[]).flatMap(tr => {
  const [subject,intro,topic,example,task,file] = lessons[tr];
  const english = tr === 'istanbul-ingilizce-ozel-ders';
  const variants = {
    tr, en: english ? 'private-english-lessons-istanbul' : 'private-spanish-lessons-istanbul',
    es: english ? 'clases-de-ingles-estambul' : 'clases-de-espanol-estambul',
  };
  return [
    { slug: tr, lang: 'tr', variants, example, file, title: 'İstanbul’da '+subject+' özel ders', intro, topic, task },
    { slug: variants.en, lang: 'en', variants, example, file,
      title: english ? 'Private English lessons in Istanbul' : 'Private Spanish lessons in Istanbul',
      intro: english ? 'Choose a goal for everyday, school or business English. Start by explaining an idea in a meeting and responding to a colleague.' : 'Start speaking Spanish in everyday situations, from greeting a neighbour to ordering lunch or asking for directions.',
      topic: english ? 'Make a suggestion in a meeting' : 'Order at a café',
      task: english ? 'Suggest a different departure time and give a reason using “because”. How would you respond if your colleague proposed another time?' : 'Change “un café con leche” to “un té” to order tea instead. Ask the price and try ordering both drinks together.' },
    { slug: variants.es, lang: 'es', variants, example, file,
      title: english ? 'Clases particulares de inglés en Estambul' : 'Clases particulares de español en Estambul',
      intro: english ? 'Elige un objetivo de inglés cotidiano, escolar o profesional. Para una reunión, practica cómo explicar una idea y responder a un compañero.' : 'Practica español en situaciones cotidianas. Empieza con saludos, pedidos en una cafetería o preguntas para llegar a un lugar.',
      topic: english ? 'Haz una propuesta en una reunión' : 'Pide una bebida en una cafetería',
      task: english ? 'Propón otra hora de salida y explica el motivo con “because”. ¿Cómo responderías si un compañero propusiera otra hora?' : 'Cambia «un café con leche» por «un té». Pregunta cuánto cuesta y después pide las dos bebidas juntas.' },
  ] as const;
});
const enquiries = {
  en: ['Sample activity','Open the free worksheet','Ask about lessons','Tell us your level, goals and preferred days. Choose online lessons or include your district for home visits. We consider requests across Istanbul based on travel time and availability. Ask about times and fees.','Email Classio','Hello, I would like to ask about lessons.','My goals and level','Preferred days','How I found Classio (optional)'],
  es: ['Actividad de ejemplo','Abrir la ficha gratuita (instrucciones en inglés)','Consulta horarios y precios','Indica tu nivel, tus objetivos y los días que prefieres. Para clases a domicilio, incluye tu distrito. Evaluamos solicitudes en todo Estambul según el tiempo de desplazamiento y la disponibilidad. También puedes solicitar clases en línea.','Escribir a Classio','Hola, quisiera información sobre las clases.','Mis objetivos y nivel','Días disponibles','Cómo conocí Classio (opcional)'],
  tr: ['Örnek etkinlik','Ücretsiz çalışma kâğıdını aç (İngilizce yönergeler)','Ders hakkında bilgi alın','Seviyenizi, hedefinizi, tercih ettiğiniz günleri ve çevrim içi ya da yüz yüze ders tercihinizi yazın. İstanbul’un tüm ilçelerinden gelen evde ders taleplerini ulaşım ve ders programına göre değerlendiriyoruz. Yüz yüze ders için ilçenizi de belirtin. Uygun saatleri ve ders ücretini sorun.','Classio’ya e-posta gönderin','Merhaba, dersler hakkında bilgi almak istiyorum.','Hedefim ve seviyem','Uygun günlerim','Sizi nasıl buldum (isteğe bağlı)'],
};
const lessonLinks = tutoring.map(item => link(item.slug,item.title)).join('');
const filterBox = `<div class="finder screen" hidden>
  <label for="find">Filter these resources</label>
  <input id="find" type="search" placeholder="Search titles, subjects or levels" maxlength="100" autocomplete="off">
  <button type="button">Reset</button>
  <div class="facets"></div>
  <output for="find" aria-live="polite"></output>
</div><script src="/practice/filter.js?v=37" defer></script>`;

const guideRoutes = (Object.keys(guides) as (keyof typeof guides)[]).flatMap(en => {
  const variants = { en, es: translations.es[en][0], tr: translations.tr[en][0] };
  return (['en','es','tr'] as const).map(lang => ({
    slug: variants[lang], variants, lang, tool: guides[en][1],
    copy: lang === 'en' ? [guides[en][0], ...guides[en].slice(2)] : translations[lang][en].slice(1),
  }));
});

const collections = {
  english: ['English teaching resources','Practise English with a worksheet, then use a video or short presentation to apply the same topic.'],
  spanish: ['Spanish teaching resources','Choose a Spanish activity by level. Try a spoken response before checking the written form.'],
  a1: ['A1 beginner resources','Start with familiar words, introductions and simple questions. Repeat a model and change one detail.'],
  a2: ['A2 elementary resources','Practise everyday exchanges. Ask a follow-up question about routines, shopping or travel.'],
  b1: ['B1 intermediate resources','Tell a short story, explain a decision or describe an experience using linked sentences.'],
  b2: ['B2 upper-intermediate resources','Compare viewpoints and defend a position with examples. Ask a partner to challenge one claim.'],
  c1: ['C1 advanced resources','Explore nuance and register. Summarise an argument for two audiences and compare your choices.'],
  c2: ['C2 proficiency resources','Work on precision and style. Rephrase a passage for a different audience, then explain which subtleties would be lost in a literal paraphrase.'],
} as const;
// Keep each combined collection useful even before opening a resource.
const workshops: Record<string, [string,string,string]> = {
  'english-a1': ['Introduce a classmate','I’m Sam. I live in Leeds. I like music.','Replace the three details with your own. Ask a partner where they live, then introduce them using “This is…”'],
  'english-a2': ['Arrange a new meeting time','I can’t meet at four. Are you free at six instead?','Suggest another time and give a reason. Swap roles and confirm the final time and place in a short message.'],
  'english-b1': ['Tell a travel story','While I was waiting for the train, I realised my bag was missing.','Add two events and an ending. Ask a listener to retell the events in order and check where the bag ended up.'],
  'english-b2': ['Weigh a proposal','Although a four-day week could cut commuting costs, longer shifts might make childcare harder.','Present one benefit and one drawback of flexible hours. Propose a compromise and respond to an objection with a concrete example.'],
  'english-c1': ['Challenge a claim tactfully','The survey suggests a shift, although the sample may be too small to generalise.','Rewrite the finding for a research brief and then for a team meeting. Underline the words that show how certain you are.'],
  'english-c2': ['Read between the lines','We could try another meeting, if the last three have left anything undecided.','Explain the implied criticism. Write a diplomatic reply that acknowledges it and proposes a decision without another meeting.'],
  'spanish-c1': ['Report a disputed finding','Según el informe, la medida habría reducido el tráfico, aunque faltan datos de varios barrios.','Explain what the conditional conveys. Rewrite the claim for a headline and a neighbourhood meeting while preserving the uncertainty.'],
  'spanish-c2': ['Translate irony across registers','Menos mal que era una reunión breve, porque ya casi es mañana.','Explain the contrast between the literal wording and the speaker’s intention. Rephrase the complaint for the minutes and for a close colleague.'],
  'spanish-a1': ['Order a snack','Hola, quiero un bocadillo y un agua, por favor. ¿Cuánto es?','Change the food and drink. Take turns being the customer and the server, then write the price you heard.'],
  'spanish-a2': ['Describe yesterday','Ayer salí de casa a las ocho y llegué tarde al trabajo.','Change the times and destination. Ask your partner “¿Qué pasó?” and add a reason using “porque”.'],
  'spanish-b1': ['Give advice to a friend','Si estás buscando piso, te recomiendo que visites el barrio por la noche.','Suggest two things to check before renting. Explain each suggestion and ask which matters more to your partner.'],
  'spanish-b2': ['Negotiate a city policy','Aunque el centro necesita menos tráfico, convendría ampliar el transporte público antes de restringir el acceso.','Argue from the perspective of a shop owner, then a resident. Write a compromise using “siempre que” and the subjunctive.'],
};
const workshopTitle = (slug: string) => {
  const [subject,level] = slug.split('-');
  return level.toUpperCase()+' '+(subject === 'english' ? 'English' : 'Spanish')+' teaching resources';
};
const workshopLinks = (filter?: string) => Object.keys(workshops)
  .filter(key => !filter || key.split('-').includes(filter))
  .map(key => link(key,workshopTitle(key))).join('');

const collectionLinks = Object.entries(collections).map(([key,[title]]) => link(key,title)).join('');

export async function GET(request: Request) {
  const slug = new URL(request.url).pathname.split('/').pop() || '';
  if (slug.startsWith('thumb-')) return resourceImage(slug.slice(6),true);
  if (slug.startsWith('cover-')) return resourceImage(slug.slice(6));
  if (slug === 'library') return Response.redirect('https://masterclassio.com/resources/', 301);
  const toolPage = softwarePages.find(item => item.slug === slug);
  if (toolPage) {
    const {lang, copy, image} = toolPage;
    const [,title,intro,example,...steps] = copy;
    const [action,library,alt] = {
      en:['Create a free account','Explore public resources','Master Classio in English'],
      es:['Crear una cuenta gratuita','Explorar recursos públicos','Master Classio en inglés'],
      tr:['Ücretsiz hesap oluştur','Açık kaynakları incele','İngilizce Master Classio ekranı'],
    }[lang];
    const other = software[image === 1 ? 1 : 0][lang];
    return page(slug,title,intro,`
      <nav><a href="/sign-in?mode=sign-up&amp;entry=${slug}">${action}</a><a href="https://masterclassio.com/resources/">${library}</a></nav>
      <img src="/practice/${image}.png" width="1270" height="760" style="width:100%;height:auto" alt="${alt} · ${escapeHtml(title)}">
      <section><h2>${escapeHtml(example)}</h2><ol>${steps.map(step => '<li>'+escapeHtml(step)+'</li>').join('')}</ol></section>
      <nav>${link(other[0],other[1])}</nav>`, 'WebPage', lang);
  }
  const route = guideRoutes.find(item => item.slug === slug);
  if (route) {
    const {tool,lang,copy} = route;
    const [title,intro,example,goal,...steps] = copy;
    const [action,note] = {
      en: ['Open the tool','Use this example or your own topic. Check accuracy and level before sharing.'],
      es: ['Abrir la herramienta','Usa este ejemplo o elige otro tema. Revisa el contenido y el nivel antes de compartirlo.'],
      tr: ['Aracı aç','Bu örneği kullanın veya bir konu seçin. Paylaşmadan önce içeriği ve seviyeyi kontrol edin.'],
    }[lang];
    const related = guideRoutes.filter(item => item.lang === lang && item.slug !== slug);
    return page(slug,title,intro,`
      <nav><a href="/?from=explorer&amp;tool=${tool}">${action}</a></nav>
      <section><h2>${example}</h2><p>${goal}</p><ol>${steps.map(step => '<li>'+step+'</li>').join('')}</ol></section>
      <p>${note}</p>
      <nav>${related.map(item => link(item.slug,item.copy[0])).join('')}</nav>`, 'WebPage',lang);
  }
  const lesson = tutoring.find(item => item.slug === slug);
  if (lesson) {
    const { lang, title, intro, topic, example, task, file } = lesson;
    const [sample,worksheet,heading,details,action,greeting,...questions] = enquiries[lang];
    const message = [greeting,...questions.map(text => text+': ')].join('\r\n');
    const other = tutoring.find(item => item.lang === lang && item.slug !== slug);
    return page(slug,title,intro,`
      <section><h2>${sample} · ${topic}</h2><strong lang="${file.startsWith('english') ? 'en' : 'es'}">${example}</strong><p>${task}</p>
      <a href="${viewer('worksheet',file.startsWith('english') ? '85' : '65')}">${worksheet} · ${file.startsWith('english') ? 'Daily Routines and Times of Day' : 'Saludos y Despedidas en el Café'}</a></section>
      <aside><h2>${heading}</h2><p>${details}</p>
      <a href="mailto:info@masterclassio.com?subject=${encodeURIComponent(title+' · Classio web')}&amp;body=${encodeURIComponent(message)}">${action} · info@masterclassio.com</a></aside>
      <nav><a href="https://masterclassio.com/education/?lang=${lang}">${lang === 'tr' ? 'Öğretmen bul' : lang === 'es' ? 'Buscar docente' : 'Find a teacher'}</a>${other ? link(other.slug,other.title) : ''}</nav>`, 'WebPage',lang);
  }
  try {
    if (slug === 'sitemap.xml') {
      const groups = await Promise.all(keys.map(kind => directory(kind,true)));
      const paths = ['topics',...softwarePages.map(item => item.slug),...Object.keys(workshops),...Object.keys(guides),...Object.keys(lessons),...keys,...guideRoutes.filter(item => item.lang !== 'en').map(item => item.slug),...Object.keys(collections),...tutoring.filter(item => item.lang !== 'tr').map(item => item.slug),...groups.flat().map(item => item.slug)];
      return new Response('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + paths.map(path => '<url><loc>'+origin+'/learn/'+path+'</loc></url>').join('') + '</urlset>',
        { headers: { ...headers, 'Content-Type': 'application/xml; charset=utf-8' } });
    }
    if (slug === 'topics') return page(slug,'Study by topic','Choose English or Spanish and your level to start with a short activity. Browse the full catalog for individual materials.',
      '<a class="action" href="https://masterclassio.com/resources/">Browse all resources</a><section><h2>English practice</h2><div class="tiles">'+workshopLinks('english')+'</div></section><section><h2>Spanish practice</h2><div class="tiles">'+workshopLinks('spanish')+'</div></section><section><h2>By subject and CEFR level</h2><nav>'+collectionLinks+'</nav></section><section><h2>Public materials</h2><nav>'+keys.map(kind => link(kind,kinds[kind][1])).join('')+'</nav></section><section><h2>Seasonal collections</h2><nav>'+seasonKeys.map(key=>'<a href="/'+key+'">'+escapeHtml(seasons[key][0])+'</a>').join('')+'</nav></section><section><h2>Teacher tools</h2><nav>'+software.map(group => link(group.en[0],group.en[1])).join('')+'</nav><div class="tiles">'+guideLinks+'</div><p>'+link(translations.es['ai-lesson-planner'][0],'Herramientas en español')+' · '+link(translations.tr['ai-lesson-planner'][0],'Türkçe araçlar')+'</p></section><aside><h2>Private lessons in Istanbul</h2><nav>'+lessonLinks+'</nav></aside>', 'CollectionPage');
    if (Object.hasOwn(collections,slug) || Object.hasOwn(workshops,slug)) {
      const [subject,level] = slug.split('-');
      const [activity,example,prompt] = workshops[slug] || [];
      const [title,intro] = level
        ? [workshopTitle(slug), activity+'. '+prompt]
        : collections[slug as keyof typeof collections];
      const start = level
        ? '<section><h2>'+activity+'</h2><strong lang="'+(subject === 'english' ? 'en' : 'es')+'">'+example+'</strong><p>'+prompt+'</p></section>'
        : '<nav>'+workshopLinks(slug)+'</nav>';
      const groups = await Promise.all(keys.map(async kind => {
        const items = (await directory(kind,false)).filter(item => level ? item.subject === subject && item.level === level : item.subject === slug || item.level === slug);
        if (!items.length) return '';
        return '<section class="resource-group"><h2>'+kinds[kind][1]+' · '+items.length+'</h2><ul>'+
          items.map(item => resourceCard(kind,item)).join('')+'</ul></section>';
      }));
      const lesson = tutoring.find(item => item.lang === 'en' && item.slug === 'private-'+subject+'-lessons-istanbul');
      const help = '<nav><a href="https://masterclassio.com/education/">Find a teacher</a>'+
        (lesson ? link(lesson.slug,lesson.title) : '')+'</nav>';
      const catalog = groups.join('');
      const practice = catalog ? filterBox+catalog : level
        ? '<section><h2>Check your response</h2><p>Read both versions aloud. Which words change the tone? Explain how your listener might interpret each version.</p><nav>'+
          link(subject,'Explore all '+(subject === 'english' ? 'English' : 'Spanish')+' resources')+
          link(level,'Browse '+level.toUpperCase()+' across languages')+'</nav></section>'
        : '<nav>'+link('topics','Explore other subjects and levels')+'</nav>';
      return page(slug,title,intro,(catalog ? practice+start : start+practice)+help+'<aside><nav>'+collectionLinks+'</nav></aside>','CollectionPage','en',{},level ? collections[level as keyof typeof collections][1] : intro);
    }
    if (Object.hasOwn(kinds,slug)) {
      const kind = slug as Kind;
      const items = await directory(kind,false);
      return page(slug,kinds[kind][1]+' library','Select a card to open the full resource or choose Preview for a quick look.',
        '<nav>'+link('topics','Browse by subject and level')+'</nav>'+filterBox+'<section class="resource-group"><ul>'+items.map(item => resourceCard(kind,item)).join('')+'</ul></section>', 'CollectionPage');
    }
    const split = slug.indexOf('-');
    const kind = slug.slice(0,split) as Kind;
    const id = slug.slice(split+1);
    if (split < 1 || !Object.hasOwn(kinds,kind) || !validId.test(id)) return missing();
    const [row] = await rows(kind,id);
    if (!row) return missing();
    const [,label,extra] = kinds[kind];
    const title = clean(row.title) || clean(row.topic) || label;
    const level = clean(row.level || row.level_or_band);
    const subject = clean(row.subject);
    const topic = clean(row.topic) || title;
    const readable = (value: unknown) => clean(value).replaceAll('_',' ').replace(/^./,c => c.toUpperCase());
    const stage = readable(row.learner_stage).replace(/ stage$/i,'');
    const info = [level,readable(subject),label,stage].filter(Boolean).join(' · ');
    const counts = kind === 'program' ? [['Units',row.total_units],['Topics',row.total_topics]]
      .filter(([,n]) => typeof n === 'number' && n > 0).map(([name,n]) => name + ': ' + n).join(' · ') : '';
    const exercises = Array.isArray(row.exercise_types) ? row.exercise_types.map(readable).filter(Boolean).slice(0,8).join(', ') : '';
    const workshop = (subject+'-'+level).toLowerCase();
    const combined = Object.hasOwn(workshops,workshop) ? link(workshop,workshopTitle(workshop)) : '';
    const guide = Object.entries(guides).find(([,copy]) => copy[1] === kind);
    const tool = guide ? `<a href="/?from=explorer&amp;tool=${guide[1][1]}">${escapeHtml(guide[1][0])}</a>` : '';
    const related = [subject,level].map(value => value.toLowerCase()).filter(value => Object.hasOwn(collections,value))
      .map(value => link(value,collections[value as keyof typeof collections][0])).join('');
    const detail = kind === 'plan' ? readable(lessonPurposeOption(clean(row[extra])))
      : ['worksheet','exam','oral_presentation'].includes(kind) ? readable(row[extra]) : clean(row[extra]);
    const facts = [...new Set([topic,detail,counts,exercises])].filter(x => x && x.toLowerCase() !== title.toLowerCase());
    const labelText = [level,readable(subject),label.toLowerCase()].filter(Boolean).join(' ');
    const purpose = {
      program:'Explore the units and choose a starting point for your learning plan.',
      plan:'Open the full lesson plan or preview the material for students.',
      worksheet:'Open the worksheet in teacher view for PDF and Word downloads or practise as a student.',
      exam:'Review the assessment format and open the exam in Master Classio.',
      video:'Watch the video in Master Classio.',
      oral_presentation:'Open the speaking activity and prepare your presentation.',
    }[kind];
    const publicText = (value: unknown) => {
      const text = clean(value);
      return /^(?:[\[{]|data:|https?:|[a-z]+_[a-z_]+$)/i.test(text) ? '' : text;
    };
    const directions = publicText(row.directions);
    const prompt = kind === 'worksheet' ? publicText(row.prompt) : '';
    const examples = kind === 'plan' ? [row.example1,row.example2].map(publicText).filter(Boolean) : [];
    const sample = examples.length ? '<section><h2>Examples from this lesson</h2>'+
      examples.map(text => '<p dir="auto">'+escapeHtml(text.replaceAll('->','→'))+'</p>').join('')+'</section>' : '';
    const openLabel = {
      plan: 'Full lesson plan', program: 'Full program', worksheet: 'Full worksheet',
      exam: 'Full exam', oral_presentation: 'Full presentation', video: 'Watch video',
    }[kind];
    const actions = `<a href="${viewer(kind,id)}">${openLabel}</a><a href="${viewer(kind,id,'student')}">Student view</a>`;
    const previewHtml = directions || prompt
      ? '<section><h2>'+(kind === 'plan' ? 'Lesson objective' : 'Instructions')+'</h2>'+
        (directions ? '<p dir="auto">'+escapeHtml(directions)+'</p>' : '')+
        (prompt ? '<p dir="auto"><strong>First question</strong> · '+escapeHtml(prompt)+'</p>' : '')+'</section>' : '';
    const excerpt = labelText+' on '+topic.replace(/[.!?]+$/,'')+'. '+(directions || purpose);
    const intro = excerpt.length <= 160 ? excerpt : excerpt.slice(0,160).replace(/\s+\S*$/,'')+'…';
    const more = relatedMaterials(kind,id,subject,level,title,topic);
    const summary = facts.length ? '<p dir="auto">'+facts.map(escapeHtml).join(' · ')+'</p>' : '';
    const lesson = tutoring.find(item => item.lang === 'en' && item.slug === 'private-'+subject.toLowerCase()+'-lessons-istanbul');
    const support = '<section class="action-group"><h2>Practise with a teacher</h2><nav><a href="https://masterclassio.com/education/">Find a teacher</a>'+
      (lesson ? link(lesson.slug,lesson.title) : '')+'</nav></section>';
    return page(slug,title,intro,`${summary ? '<section><h2>'+label+' overview</h2>'+summary+'</section>' : ''}${previewHtml}${sample}<section class="action-group"><h2>${kind === 'video' ? 'Watch and share' : 'View and share'}</h2><!--resource-actions--></section>
      <!--recommendations-->
      <section class="action-group"><h2>Explore more resources</h2><nav>${combined}${related}${link(kind,'Browse similar materials')}</nav></section>
      ${tool ? '<section class="action-group"><h2>Create your own</h2><nav>'+tool+'</nav></section>' : ''}
      ${support}`, 'LearningResource', 'en', { learningResourceType: label, ...(subject ? { teaches: subject.replace(/^./,c => c.toUpperCase()) } : {}), ...(level ? { educationalLevel: level } : {}), about: topic }, 'Preview · '+info, actions,more);
  } catch {
    return new Response('Temporarily unavailable', { status: 503, headers: { ...headers,'Retry-After':'60' } });
  }
}
