(async function(){
'use strict';
const title=document.querySelector('.details-title');
function url(v,fallback='#'){try{const u=new URL(v,location.origin);return /^https?:$/.test(u.protocol)?u.href:fallback;}catch(_){return fallback;}}
try{
 const id=new URLSearchParams(location.search).get('id');
 const response=await fetch('/directory-data/catalog-v2.json');if(!response.ok)throw Error();
 const rows=await response.json(),r=rows.find(x=>x.id===id);if(!r)throw Error();
 document.title=r.name+' — Lake Merritt Station';title.textContent=r.name;
 document.querySelector('.details-content > .details-text').textContent=r.category.replaceAll('_',' ')+' · '+Number(r.distance_miles).toFixed(1)+' miles from Lake Merritt';
 document.querySelector('.details-content .price').textContent=(r.verification==='verified_open'?'Verified open':'Likely open')+' · checked Dec 2, 2026';
 const links=document.querySelectorAll('.details-content .list-style1 li a');
 links[0].textContent=r.address||'Address not supplied';links[0].href='https://www.openstreetmap.org/?mlat='+r.latitude+'&mlon='+r.longitude;
 links[1].textContent=r.phone||'Phone not supplied';links[1].href=r.phone?'tel:'+r.phone.replace(/[^+0-9]/g,''):'#';
 document.querySelector('[data-business-summary]').textContent=r.name+' is listed in the '+r.category.replaceAll('_',' ')+' category, '+Number(r.distance_miles).toFixed(1)+' miles from Lake Merritt. '+(r.verification==='verified_open'?'Its own website confirms it is open':'It appears to be open')+' (checked December 2, 2026).'+(r.hours?' Hours: '+r.hours+'.':'');
 const values=[r.category.replaceAll('_',' '),'Within '+Math.ceil(Number(r.distance_miles))+' miles of Lake Merritt',r.address||'Address pending','Business ownership: unclaimed','Operating hours: '+(r.hours||'see their website'),'Open status: '+(r.verification==='verified_open'?'verified':'likely open')+', Dec 2, 2026'];
 document.querySelectorAll('[data-business-info] li').forEach((li,i)=>{li.textContent=values[i]||'';});
 const website=document.querySelector('[data-business-website]');website.href=url(r.website);website.textContent=r.website?'Visit business website':'Website not supplied';if(!r.website)website.removeAttribute('href');
 const source=document.querySelector('[data-business-source]');source.href=url(r.source_url);source.textContent='Listing data attribution';
 document.querySelectorAll('.slide-item img').forEach(img=>{img.src=r.image_url||'/assets/img/homepage-v1/lake-panorama-324x254.webp';img.alt=r.image_url?r.name+' website photo':'Lake Merritt area photograph; business photos pending';img.title=img.alt;});
 const map=document.querySelector('[data-business-map]');map.src='https://www.openstreetmap.org/export/embed.html?bbox='+(Number(r.longitude)-.006)+','+(Number(r.latitude)-.004)+','+(Number(r.longitude)+.006)+','+(Number(r.latitude)+.004)+'&layer=mapnik&marker='+r.latitude+','+r.longitude;map.title=r.name+' location';
 const btns=document.querySelectorAll('.details-sidebar .btns-group a');if(btns[0]){if(r.phone)btns[0].href='tel:'+r.phone.replace(/[^+0-9]/g,'');else btns[0].hidden=true;}if(btns[1]){if(r.website){btns[1].href=url(r.website);btns[1].target='_blank';btns[1].rel='noopener';}else btns[1].hidden=true;}const tb=document.querySelector('.custom-table table'),hs=document.querySelector('.custom-table .status');if(tb&&r.hours){tb.innerHTML='<tr><td>Hours</td><td></td></tr>';tb.querySelector('td:last-child').textContent=r.hours;}if(hs)hs.textContent=(r.verification==='verified_open'?'Verified open':'Likely open')+' · checked Dec 2, 2026';document.documentElement.dataset.businessStatus='ready';
}catch(_){title.textContent='Business record unavailable';document.documentElement.dataset.businessStatus='error';}
})();
