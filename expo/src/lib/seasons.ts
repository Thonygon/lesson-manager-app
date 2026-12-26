export const seasons = {
  christmas: ['Christmas','Navidad','Noel'],
  halloween: ['Halloween','Halloween','Cadılar Bayramı'],
  'valentines-day': ["Valentine’s Day",'San Valentín','Sevgililer Günü'],
  easter: ['Easter','Pascua','Paskalya'],
  'new-year': ['New Year','Año Nuevo','Yılbaşı'],
  'back-to-school': ['Back to school','Vuelta al cole','Okula dönüş'],
} as const;
export type Season = keyof typeof seasons;
export const seasonKeys = Object.keys(seasons) as Season[];
// Phrases also supply the bounded PostgREST prefilter. Do not match generic "holiday" or "winter".
export const phrases: Record<Season,string[]> = {
  christmas: ['christmas','xmas','x-mas','santa claus','navidad','navidades','navideño','navideña','navideños','navideñas','nochebuena','noche buena','villancicos','noel','noel’de','noel baba'],
  halloween: ['halloween','noche de brujas','cadılar bayramı'],
  'valentines-day': ['valentine','valentines','san valentín','sevgililer günü'],
  easter: ['easter','pascua','semana santa','paskalya'],
  'new-year': ['new year','año nuevo','ano nuevo','nochevieja','noche vieja','yılbaşı','yeni yıl'],
  'back-to-school': ['back to school','vuelta al cole','vuelta a clases','regreso a clases','okula dönüş'],
};
export function normalize(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ı','i')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function matchesSeason(slug: Season, fields: string[], override?: string | null) {
  if (override) return override === slug;
  const texts = fields.map(value => ' '+normalize(value)+' ');
  return phrases[slug].some(term => texts.some(text => text.includes(' '+normalize(term)+' ')));
}
