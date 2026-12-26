import { createClient } from '@supabase/supabase-js';
import { matchesSeason, normalize, phrases, type Season } from '../lib/seasons';

const types = {
  plan: ['lesson_plans','Lesson plan','Plan de clase','Ders planı'],
  worksheet: ['worksheets','Worksheet','Ficha','Çalışma kâğıdı'],
  exam: ['quick_exams','Exam','Examen','Sınav'],
  oral_presentation: ['oral_presentations','Oral presentation','Presentación oral','Sözlü sunum'],
  video: ['videos','Video','Vídeo','Video'],
  program: ['learning_programs','Learning program','Programa','Program'],
};
export type Kind = keyof typeof types;
export const kinds = Object.keys(types) as Kind[];
export const kindName = (kind: Kind, locale: number) => types[kind][locale+1];
export type Material = {kind: Kind; id: string; title: string; level: string; subject: string; exercise: string};
const clean = (x: unknown) => typeof x === 'string' ? x.trim().replaceAll('_',' ').replace(/\s+/g,' ').slice(0,200) : '';
export async function seasonalMaterials(slug: Season) {
  const base = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL!;
  const publicKey = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const examKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const batches = await Promise.all(kinds.map(async kind => {
    const client = createClient(base, kind === 'exam' && examKey ? examKey : publicKey,
      { auth: { persistSession:false, autoRefreshToken:false } });
    const fields = ['title', kind === 'program' ? 'program_overview' : 'topic'];
    if (kind === 'video') fields.push('description');
    const level = kind === 'exam' ? 'level' : 'level_or_band';
    const columns = ['id','subject',level,...fields];
    if (kind === 'worksheet') columns.push('worksheet_type');
    if (kind === 'program' || kind === 'video') columns.push('custom_subject_name');
    const tokens = new Set(phrases[slug].flatMap(term => [term,normalize(term)]).map(term=>term.replaceAll(' ','*')));
    const filters = fields.flatMap(field => Array.from(tokens, token => field+'.ilike.*'+token+'*'));
    const items: Material[] = [];
    let override = true;
    for (let offset=0;;) {
      const selection = override ? [...columns,'season_override'] : columns;
      const {data,error} = await client.from(types[kind][0]).select(selection.join(','))
        .eq('is_public',true).neq('status','archived')
        .or((override ? [...filters,'season_override.eq.'+slug] : filters).join(','))
        .order('id').range(offset,offset+199).abortSignal(AbortSignal.timeout(6000));
      if (error) {
        // Read-only compatibility until the optional editor migration has landed.
        if (override && error.code === '42703' && error.message.includes('season_override')) {
          override = false;
          continue;
        }
        throw new Error('Seasonal library unavailable');
      }
      const rows = data as unknown as Record<string,unknown>[];
      for (const row of rows) {
        const id = String(row.id);
        const title = clean(row.title);
        if (!title || !/^(?:[1-9]\d{0,18}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i.test(id)) continue;
        if (!matchesSeason(slug,fields.map(field => String(row[field] || '')),String(row.season_override || ''))) continue;
        const subject = clean(row.custom_subject_name) || clean(row.subject) || 'Other';
        items.push({kind,id,title,exercise:clean(row.worksheet_type),level:clean(row[level]),subject:subject.replace(/^./, c=>c.toUpperCase())});
      }
      if (rows.length < 200) break;
      offset += rows.length;
    }
    return items;
  }));
  return batches.flat();
}
