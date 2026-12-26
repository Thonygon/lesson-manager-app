import { seasons, type Season } from '../lib/seasons';
import { seasonalMaterials, kinds, kindName, type Material } from './season-library';
import shell from '../lib/public-shell.json';

const escape = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const languages = ['en','es','tr'];

export async function holidayPage(request: Request, slug: Season) {
  const index = Math.max(0, languages.indexOf(new URL(request.url).searchParams.get('lang') || 'en'));
  const t = (en: string, es: string, tr: string) => escape([en,es,tr][index]);
  const base = 'https://app.masterclassio.com/'+slug;
  const url = (lang: string) => base+(lang === 'en' ? '' : '?lang='+lang);
  const name = seasons[slug][index];
  const title = t(name+' teaching resources','Recursos para '+name,name+' öğretim materyalleri');
  const intro = t('Choose a subject and open a public resource directly.',
    'Elige una materia y abre un recurso público.','Bir konu seçin ve açık bir kaynağı doğrudan açın.');
  let items: Material[];
  try { items = await seasonalMaterials(slug); }
  catch { return new Response('Library temporarily unavailable',{status:503,headers:{'Retry-After':'60'}}); }
  const linkLabel = t('Open resource','Abrir recurso','Kaynağı aç');
  function card(item: Material) {
    const {kind,id,level,title} = item;
    const type = kindName(kind,index);
    const exerciseNames: Record<string,string> = {
      'short answer': t('Short answers','Respuestas cortas','Kısa yanıt'),
      'fill in the blanks': t('Fill in the blanks','Completar frases','Boşluk doldurma'),
      'true false': t('True or false','Verdadero o falso','Doğru veya yanlış'),
      'word search vocab': t('Word search','Sopa de letras','Kelime avı'),
      'reading comprehension': t('Reading','Lectura','Okuma'),
      'error correction': t('Error correction','Corrección de errores','Hata düzeltme'),
    };
    const exercise = Object.hasOwn(exerciseNames,item.exercise) ? exerciseNames[item.exercise] : '';
    return `<a class="material" href="/?resourceKind=${kind}&amp;resourceId=${id}&amp;audience=teacher">
      <img data-cover loading="lazy" src="/learn/thumb-${kind}-${id}" alt="" width="688" height="384">
      <div><small>${level ? escape(level)+' · ' : ''}${type}${exercise ? ' · '+exercise : ''}</small><h3>${escape(title)}</h3>
      <span>${linkLabel}</span></div></a>`;
  }
  const names: Record<string,string> = {
    English:t('English','Inglés','İngilizce'), Spanish:t('Spanish','Español','İspanyolca'),
    Other:t('Other','Otros','Diğer'),
  };
  const subjects = [...new Set(items.map(item=>item.subject))].sort();
  const groups = subjects.map((subject,i) => {
    const list = items.filter(item=>item.subject===subject);
    const label = Object.hasOwn(names,subject) ? names[subject] : escape(subject);
    const cardsHtml = kinds.map(kind=>{
      const cards = list.filter(item=>item.kind===kind).sort((a,b)=>a.level.localeCompare(b.level) || a.title.localeCompare(b.title));
      return cards.map(card).join('');
    }).join('');
    const body = `<div class="sheet-grid">${cardsHtml}</div>`;
    return {id:subject==='English'?'english':subject==='Spanish'?'spanish':'subject-'+i,label,body};
  });
  const canonical = url(languages[index]);
  const picture = items.length ? '/learn/cover-'+items[0].kind+'-'+items[0].id : '/practice/catalog.jpg';
  return new Response(`<!doctype html><html lang="${languages[index]}"><head><meta charset="utf-8">
    ${items.length ? '' : '<meta name="robots" content="noindex,follow">'}<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Master Classio</title>
    <link rel="canonical" href="${canonical}">${languages.map(lang => '<link rel="alternate" hreflang="'+lang+'" href="'+url(lang)+'">').join('')}
    <meta name="description" content="${intro}"><meta property="og:title" content="${title} | Master Classio">
    <meta property="og:description" content="${intro}"><meta property="og:url" content="${canonical}">
    <meta property="og:image" content="https://app.masterclassio.com${picture}">
    <link rel="icon" href="/practice/classio-icon-small.png"><script src="/practice/theme.js?v=38"></script>${shell.head}
    <link rel="stylesheet" href="/practice/holiday.css"></head><body>${shell.header}
    <main class="holiday"><header class="compact-intro"><h1>${title}</h1><p>${items.length ? intro : t('No public resources yet. Create the first one for your class.','Todavía no hay recursos públicos. Crea el primero para tu clase.','Henüz açık kaynak yok. Sınıfınız için ilkini oluşturun.')}</p>
    <nav>${groups.map(g=>`<a href="#${g.id}">${g.label}</a>`).join('')}<a href="/?from=explorer&amp;tool=plan">${t('Create a lesson','Crear una clase','Ders oluştur')}</a></nav></header>
    ${groups.map(g=>`<section id="${g.id}"><h2>${g.label}</h2>${g.body}</section>`).join('')}
    <aside><h2>${t('Make it your own','Adáptalo a tu clase','Sınıfınıza uyarlayın')}</h2>
    <p>${t('Choose a level and a tradition your students know.','Elige un nivel y una tradición que conozcan tus estudiantes.','Bir seviye ve öğrencilerinizin bildiği bir gelenek seçin.')}</p>
    <nav><a href="/?from=explorer&amp;tool=plan">${t('AI lesson planner','Planificador con IA','Yapay zekâ ile ders planı')}</a>
    <a href="/?from=explorer&amp;tool=worksheet">${t('AI worksheet generator','Generador de fichas con IA','Çalışma kâğıdı oluştur')}</a>
    <a href="https://masterclassio.com/resources/">${t('All resources','Todos los recursos','Tüm kaynaklar')}</a></nav></aside>
    </main>${shell.footer}</body></html>`, {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store'}});
}
