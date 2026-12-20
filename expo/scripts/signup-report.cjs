// Server-only. Run with node --env-file=.env.local scripts/signup-report.cjs
const { createClient } = require('@supabase/supabase-js');
const sources = require('../src/lib/channels.json');
const pages = require('../src/lib/software-pages.json').flatMap(group => Object.values(group).map(row => row[0]));
async function report() {
  const client = createClient(process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const counts = new Map();
  for (let page = 1; ; page++) {
    const {data,error} = await client.auth.admin.listUsers({page,perPage:100});
    if (error) throw error;
    for (const user of data.users) {
      const {discovery_source, signup_page} = user.user_metadata || {};
      const source = sources.includes(discovery_source) ? discovery_source : 'unknown';
      const entry = pages.includes(signup_page) ? signup_page : 'unknown';
      const key = [user.created_at.slice(0,7),source,entry].join(' | ');
      const row = counts.get(key) || {accounts:0,confirmedEmails:0};
      row.accounts++;
      if (user.email_confirmed_at) row.confirmedEmails++;
      counts.set(key,row);
    }
    if (data.users.length < 100) break;
  }
  console.table(Object.fromEntries([...counts].sort()));
}
report().catch(() => { console.error('Could not read account totals. Check server configuration.'); process.exitCode = 1; });
