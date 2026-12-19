// Match masterclassio.com/teachers. Only use the saved public identifier and published name.
export function teacherProfileUrl(id: string | undefined, name: string, published: boolean) {
  if (!published || !id || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return '';
  const slug = name.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .replaceAll('ı','i').replace(/[^a-z0-9]+/g,'-').slice(0,64).replace(/^-|-$/g,'') || 'teacher';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bits = Array.from(id.replaceAll('-', ''), digit => parseInt(digit,16).toString(2).padStart(4,'0')).join('') + '0000';
  const token = bits.match(/.{6}/g)?.map(group => alphabet[parseInt(group,2)]).join('');
  return 'https://masterclassio.com/teachers/' + slug + '-' + token;
}
