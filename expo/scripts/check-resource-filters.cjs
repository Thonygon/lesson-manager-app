const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const rows = [
  ['English','A2','Worksheet','Café'],
  ['English','B1','Video','Interview'],
  ['Spanish','A2','Worksheet','Café'],
].map(([subject,level,format,title]) => ({
  dataset:{subject,level,format},textContent:[subject,level,format,title].join(' '),
}));
const section = {querySelector:()=>null,querySelectorAll:()=>rows};
const controls = [];
const field = {value:'',focus(){},addEventListener(_,fn){this.input=fn;}};
const output = {}, share = {dataset:{}};
const reset = {addEventListener(_,fn){this.click=fn;}};
const elements = {input:field,button:reset,output,'.facets':{append(s){controls.push(s);}}};
const box = {querySelector:key=>elements[key]};
const document = {
  querySelector:key=>key === '.finder' ? box : share,querySelectorAll:()=>[section],
  createElement:()=>({
    options:[],setAttribute(){},add(option){this.options.push(option);},
    set value(value){this.selectedIndex=this.options.findIndex(o=>o.value===value);},
    get value(){return this.options[this.selectedIndex]?.value || '';},
  }),
};
const location = {pathname:'/learn/a2',search:'',hash:'#filters?subject=English&level=A2&format=Worksheet&extra=omit'};
const history = {replaceState(_,__,next){location.hash=new URL(next,'https://app.masterclassio.com').hash;}};
const window = {addEventListener(_,fn){this.restore=fn;}};
vm.runInNewContext(fs.readFileSync('public/practice/filter.js','utf8'),{
  document,location,history,window,URLSearchParams,Option:function(label,value){this.value=value;},
});
assert.deepEqual(rows.map(r=>r.hidden),[false,true,true]);
assert.equal(share.dataset.selection,'#filters?subject=English&level=A2&format=Worksheet');
field.value='cafe'; field.input();
assert.equal(rows[0].hidden,false);
field.value='private'; field.input();
assert.equal(section.hidden,true);
assert.ok(!share.dataset.selection.includes('private'));
reset.click();
assert.equal(output.textContent,'3 results');
assert.equal(share.dataset.selection,'');
controls[2].value='Video'; controls[2].onchange();
assert.deepEqual(rows.map(r=>r.hidden),[true,false,true]);
location.hash='#filters?format=unknown'; window.restore();
assert.equal(share.dataset.selection,'');
assert.equal(section.hidden,false);
console.log('Filter restoration, search, empty results, private text, reset and invalid values passed.');
