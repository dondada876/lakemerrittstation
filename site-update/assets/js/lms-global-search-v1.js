(function(){
'use strict';
/* Search suggestions across Lake Merritt Station businesses. Uses the verified directory
   (catalog-v2.json, checked Dec 2, 2026) and falls back to the original catalog. */
const forms=Array.from(document.querySelectorAll('form[data-lms-search]'));
const normalize=x=>String(x||'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase();
let cache,loading;
function get(u){return fetch(u).then(r=>{if(!r.ok)throw Error(u);return r.json();});}
function data(){if(cache)return Promise.resolve(cache);if(!loading)loading=get('/directory-data/catalog-v2.json').catch(()=>get('/directory-data/catalog-v1.json')).then(rows=>cache=rows.map(r=>({name:r.name,search:normalize([r.name,String(r.category||'').replaceAll('_',' '),r.address,r.cuisine].join(' '))}))).catch(e=>{loading=null;throw e;});return loading;}
forms.forEach((form,i)=>{
 const input=form.querySelector('input[name="q"]');if(!input)return;
 input.setAttribute('aria-label','Search Lake Merritt Station businesses');input.maxLength=200;
 const list=document.createElement('datalist');list.id='lms-search-suggestions-'+i;form.append(list);input.setAttribute('list',list.id);
 let timer,request=0;
 input.addEventListener('input',()=>{clearTimeout(timer);const generation=++request;list.replaceChildren();const query=normalize(input.value.trim());if(query.length<2)return;
 timer=setTimeout(async()=>{try{const rows=await data();if(generation!==request)return;const tokens=query.split(/\s+/);const seen=new Set();let count=0;for(const row of rows){if(tokens.every(t=>row.search.includes(t))&&!seen.has(row.name)){seen.add(row.name);const o=document.createElement('option');o.value=row.name;list.append(o);if(++count===8)break;}}}catch(_){/* Submission still opens the directory if suggestion loading fails. */}},150);});
 form.addEventListener('submit',event=>{event.preventDefault();const q=input.value.trim();const params=new URLSearchParams({category:'all',page:'1',limit:'24'});if(q)params.set('q',q);location.assign('/demo/lake-guide/listing?'+params);});
});
})();
