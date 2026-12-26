const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, imports = {}) {
  const mod = {exports:{}};
  const source = fs.readFileSync(path,'utf8');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('module','exports','require',js)(mod,mod.exports,key=>imports[key] || {});
  return mod.exports;
}
const {matchesSeason,seasonKeys} = load('src/lib/seasons.ts');
for(const [i,phrase] of ['Navideñas','CADILAR BAYRAMI','San Valentín','Easter eggs','Yılbaşı','Back-to-school'].entries()){
  assert.ok(matchesSeason(seasonKeys[i],[phrase]));
}
assert.ok(!matchesSeason('easter',['northeastern']));
assert.ok(!matchesSeason('christmas',['Winter holiday']));
assert.ok(matchesSeason('christmas',['A different title'],'christmas'));
assert.ok(!matchesSeason('christmas',['Christmas'],'none'));
assert.ok(!matchesSeason('christmas',['Christmas'],'easter'));
const calls=[];
const client={
 auth:{getUser:async()=>({data:{user:{id:'owner'}}})},
 from(table){return {update(payload){ const filters={};return {eq(k,v){filters[k]=v;return this;},select(){return this;},async maybeSingle(){calls.push({table,payload,filters});return {data:{id:42}};}};}};}
};
const {updateSeasonOverride}=load('src/services/resource-library.ts',{'@/lib/supabase':{requireSupabase:()=>client}});
Object.assign(process.env,{SUPABASE_URL:'https://test.invalid',SUPABASE_ANON_KEY:'test',SUPABASE_SECRET_KEY:'test'});
let visible=true,fail=false;
global.fetch=async input=>{
 const url=new URL(input.url||input);
 const q=url.searchParams;
 assert.equal(q.get('is_public'),'eq.true');
 assert.equal(q.get('status'),'neq.archived');
 assert.doesNotMatch(q.get('select'),/\*|user_id|answer|json|email/);
 if(fail)return Response.json({message:'bad'},{status:400});
 if(!visible)return Response.json([]);
 if(q.get('offset')==='200')return Response.json([{id:501,title:'Christmas bonus',subject:'english'}]);
 const rows=[{id:1,title:'Christmas <script>',subject:'english',level_or_band:'A2'},
 {id:2,title:'Christmas hidden',season_override:'none'},
 {id:3,title:'Hand picked',season_override:'christmas',subject:'spanish'}];
 if(url.pathname.endsWith('/worksheets'))while(rows.length<200)rows.push({id:rows.length+1,title:'Christmas hidden',season_override:'easter'});
 return Response.json(rows);
};
(async()=>{
 for(const value of [null,'none','christmas']) {
  await updateSeasonOverride('worksheet','42',value);
  assert.deepEqual(calls.pop(),{table:'worksheets',payload:{season_override:value},filters:{id:'42',user_id:'owner'}});
 }
 const {GET}=require('../dist/server/_expo/functions/christmas+api.js');
 const request=new Request('https://app.masterclassio.com/christmas');
 const html=await (await GET(request)).text();
 assert.match(html,/Christmas &lt;script&gt;/);
 assert.match(html,/Christmas bonus/);
 assert.match(html,/Hand picked/);
 assert.doesNotMatch(html,/Christmas hidden/);
 assert.equal(html.split('resourceKind=').length-1,13);
 visible=false;
 const empty=await (await GET(request)).text();
 assert.match(empty,/noindex/);
 assert.doesNotMatch(empty,/resourceKind=/);
 fail=true;
 assert.equal((await GET(request)).status,503);
 console.log('Seasonal classification, ownership, pagination, removal and visibility checks passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
