/* Shared chrome behavior for legal pages. The marketing pages keep their
   own content translation while using the same generated markup and CSS. */
(() => {
  if (!document.querySelector('.site-header')) return;
  document.getElementById('year').textContent = new Date().getFullYear();
  if (document.body.dataset.sitePage || location.pathname.startsWith('/technology/')) return;
  const supported = ['en', 'es', 'tr'];
  const parts = location.pathname.split('/').filter(Boolean);
  const routeLang = supported.includes(parts[1]) ? parts[1] : null;
  const stored = (() => { try { return localStorage.getItem('masterClassioLanguage'); } catch { return null; } })();
  const language = routeLang || (!document.querySelector("link[hreflang]") && supported.includes(stored) && stored) || (supported.includes(document.documentElement.lang) ? document.documentElement.lang : supported.includes(stored) ? stored : 'en');
  const copy = {
    en: {nav:['Classio Education','Classio Technology','Resources','Our purpose'],footer:['Who it’s for','Privacy notices','Cookies and storage','Terms of use','Educator data terms','Contact and security'],sign:'Sign in',app:'Open the app ↗',tag:'More time to teach. More room to live.',foot:'Teaching and learning, connected.',menu:'Open menu',appearance:'Appearance'},
    es: {nav:['Classio Education','Classio Technology','Recursos','Nuestro propósito'],footer:['Para quién','Avisos de privacidad','Cookies y almacenamiento','Condiciones de uso','Datos docentes','Contacto y seguridad'],sign:'Iniciar sesión',app:'Abrir la app ↗',tag:'Más tiempo para enseñar. Más espacio para vivir.',foot:'Enseñar y aprender, conectados.',menu:'Abrir menú',appearance:'Apariencia'},
    tr: {nav:['Classio Education','Classio Technology','Kaynaklar','Amacımız'],footer:['Kimler için','Gizlilik bildirimleri','Çerezler ve depolama','Kullanım koşulları','Eğitimci veri koşulları','İletişim ve güvenlik'],sign:'Giriş yap',app:'Uygulamayı aç ↗',tag:'Öğretmeye daha çok zaman. Yaşamaya daha çok alan.',foot:'Öğretmek ve öğrenmek, bir arada.',menu:'Menüyü aç',appearance:'Görünüm'}
  };
  const c = copy[language];
  for(const link of document.querySelectorAll('.site-nav a')){
    const url=new URL(link.href);
    url.searchParams.set('lang',language);
    link.href=url.href;
  }
  const menuButton = document.querySelector('.menu-toggle');
  const menu = document.querySelector('.site-nav');
  menuButton.setAttribute('aria-label',c.menu);
  menuButton.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') !== 'true';
    menuButton.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('open', open);
  });
  menu.querySelectorAll('a').forEach((a,i) => { a.textContent=c.nav[i]; a.addEventListener('click',()=>{menu.classList.remove('open');menuButton.setAttribute('aria-expanded','false')}); });
  const footer = document.querySelectorAll('.site-footer nav a');
  footer.forEach((a,i) => { a.textContent=c.footer[i]; });
  footer[2].href=`https://masterclassio.com/cookies/${language}/`;footer[3].href=`https://masterclassio.com/terms/${language}/`;footer[4].href=`https://masterclassio.com/teacher-data/${language}/`;footer[5].href=`https://masterclassio.com/contact/${language}/`;
  document.querySelector('.site-footer p').textContent=c.tag;
  document.querySelector('.footer-bottom span:nth-child(2)').textContent=c.foot;
  document.querySelector('.sign-in-link').textContent=c.sign;
  document.querySelector('.nav-cta').textContent=c.app;
  const trigger=document.querySelector('.language-trigger');
  const options=document.querySelector('.language-options');
  document.querySelector('.current-language').textContent=language.toUpperCase();
  options.querySelectorAll('[data-lang]').forEach(button=>{
    button.setAttribute('aria-current',String(button.dataset.lang===language));
    button.addEventListener('click',()=>{
      const next=button.dataset.lang;
      try{localStorage.setItem('masterClassioLanguage',next)}catch{}
      const alternate=document.querySelector('link[hreflang="'+next+'"]');
      if(!alternate){
        document.documentElement.lang=next;
        location.reload();
        return;
      }
      const route=alternate.href;
      location.assign(route);
    });
  });
  trigger.addEventListener('click',()=>{const open=options.hidden;options.hidden=!open;trigger.setAttribute('aria-expanded',String(open))});
  document.addEventListener('click',event=>{if(!event.target.closest('.language-menu')){options.hidden=true;trigger.setAttribute('aria-expanded','false')}});
  const theme=document.querySelector('.theme-toggle');
  const modes=['auto','light','dark'];
  const system=matchMedia('(prefers-color-scheme: dark)');
  function applyTheme(){let pref='auto';try{pref=localStorage.getItem('masterClassioThemePreference')||'auto'}catch{};if(!modes.includes(pref))pref='auto';document.documentElement.dataset.theme=pref==='auto'?(system.matches?'dark':'light'):pref;theme.dataset.preference=pref;theme.setAttribute('aria-label',`${c.appearance}: ${pref}`);theme.title=theme.getAttribute('aria-label')}
  theme.addEventListener('click',()=>{let pref='auto';try{pref=localStorage.getItem('masterClassioThemePreference')||'auto'}catch{};try{localStorage.setItem('masterClassioThemePreference',modes[(modes.indexOf(pref)+1)%3])}catch{};applyTheme()});
  system.addEventListener?.('change',applyTheme);
  applyTheme();
})();
