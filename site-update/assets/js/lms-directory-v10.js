(async function () {
  'use strict';
  const originals = Array.from(document.querySelectorAll('.vs-listing'));
  if (!originals.length) return;
  let template = originals[0].parentElement.cloneNode(true);
  const grid = originals[0].parentElement.parentElement;
  const navs = Array.from(document.querySelectorAll('.vs-pagination'));
  let params = new URLSearchParams(location.search);
  let meta, dataset, filtered = [], page = 1, shown = 24;
  const normalize = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function safeURL(value, fallback) {
    try { const url = new URL(value, location.origin); return /^https?:$/.test(url.protocol) ? url.href : fallback; }
    catch (_) { return fallback; }
  }
  function renderCard(r) {
    const wrapper = template.cloneNode(true), card = wrapper.querySelector('.vs-listing');
      const source = safeURL(r.source_url, '#');
      const detail = r.detail_url ? safeURL(r.detail_url, '#') : '/business-details.html?id=' + encodeURIComponent(r.id);
      const map = 'https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=;' + r.latitude + ',' + r.longitude;
      const title = card.querySelector('.listing-title a');
      title.textContent = r.name; title.href = detail;
      const image = card.querySelector('.listing-img > img');
      image.loading = 'lazy'; image.decoding = 'async'; image.src = r.image_url || '/assets/img/homepage-v1/lake-panorama-324x254.webp';
      image.alt = r.image_url ? r.name + ' business website image' : 'Lake Merritt area illustration; venue photo pending';
      image.title = r.image_url ? 'Image from the business website' : 'Area photograph, not this business';
      card.querySelector('.listing-text').textContent = Number(r.distance_miles).toFixed(1) + ' mi from Lake Merritt · ' + (r.hours || 'Hours on their website');
      const tag = card.querySelector('.tags');
      Array.from(tag.childNodes).filter(n => n.nodeType === 3).forEach(n => n.remove());
      tag.appendChild(document.createTextNode(r.category.replaceAll('_', ' ')));
      const st = card.querySelector('.start-area p'); st.textContent = r.verification === 'verified_open' ? 'Verified open' : 'Likely open'; st.style.color = r.verification === 'verified_open' ? '#1e7a4c' : '#a86500'; st.style.fontWeight = '600'; 
      card.querySelector('.star-rating').style.visibility = 'hidden';
      const contacts = Array.from(card.querySelectorAll('.list-style1 li')).map(function (li) {
        let a = li.querySelector('a');
        if (!a) {
          Array.from(li.childNodes).filter(n => n.nodeType === 3).forEach(n => n.remove());
          a = document.createElement('a'); li.appendChild(a);
        }
        return a;
      });
      contacts[0].textContent = r.address || 'Address not supplied'; contacts[0].href = map;
      contacts[0].title = 'Open map directions';
      contacts[1].textContent = r.phone || 'Phone not supplied';
      contacts[1].href = r.phone ? 'tel:' + r.phone.replace(/[^+0-9]/g, '') : source;
      card.querySelector('.price').textContent = 'Checked Dec 2, 2026';
      const details = card.querySelector('.listing-bottom .vs-btn');
      details.textContent = 'Details'; details.href = detail;
      card.dataset.businessId = r.id;

    return wrapper;
  }
  const controls = document.createElement('form');
  controls.className = 'form-style2 lms-directory-controls';
  controls.setAttribute('role','search');
  controls.setAttribute('aria-label','Search business directory');
  controls.innerHTML = `<div class="row gx-20">
    <div class="col-md-12 form-group"><div class="input-area"><input class="form-control" name="q" type="search" aria-label="Search businesses" placeholder="Name, category or address" maxlength="200"></div></div>
    <div class="col-md-12 form-group"><select name="category" aria-label="Category"><option value="all">All categories</option></select></div>
    <div class="col-md-12 form-group"><div class="input-area"><i class="fa-regular fa-location-crosshairs icon"></i><select name="radius" aria-label="Distance"><option value="5">Within 5 miles of the lake</option><option value="1">Within 1 mile</option><option value="2">Within 2 miles</option><option value="3">Within 3 miles</option><option value="4">Within 4 miles</option></select></div></div>
    <div class="col-md-12 form-group"><select name="sort" aria-label="Sort"><option value="nearest">Nearest first</option><option value="name">Name A–Z</option></select></div>
    <div class="col-md-12 form-group"><select name="limit" aria-label="Results per batch"><option value="24">24 results per batch</option><option value="50">50 results per batch</option><option value="100">100 results per batch</option></select></div>
    <div class="col-md-12 form-group"><button type="submit" class="vs-btn justify-content-center">Search</button></div>
    <div class="col-md-12"><button type="button" class="vs-btn lms-reset">Reset filters</button></div></div>`;
  const outer = document.createElement('div'); outer.className='row g-4';
  const side = document.createElement('div'); side.className='col-xl-4';
  const sidebar = document.createElement('div'); sidebar.className='advance-search list-sidebar lms-sticky-search';
  const heading = document.createElement('h3'); heading.className='widget_title title-shep';heading.textContent='Advanced Search';
  sidebar.append(heading,controls);side.append(sidebar);
  const content = document.createElement('div');content.className='col-xl-8';
  grid.before(outer);outer.append(side,content);content.append(grid);
  template.className='col-lg-6 col-md-6';
  const status = document.createElement('p');status.className='woocommerce-result-count lms-directory-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Loading directory…';
  const sortbar=document.createElement('div');sortbar.className='vs-sort-bar';sortbar.append(status);grid.before(sortbar);
  const more=document.createElement('button');more.type='button';more.className='vs-btn lms-load-more';more.textContent='Load more';more.hidden=true;
  const footer=document.createElement('div');footer.className='lms-directory-navigation';footer.append(more);grid.after(footer);
  navs.forEach(nav=>content.append(nav));
  const style=document.createElement('style');
  style.textContent='@media(min-width:1200px){body:has(.lms-sticky-search){overflow-x:clip;overflow-y:visible}.lms-sticky-search{position:sticky;top:100px;max-height:calc(100dvh - 120px);overflow-y:auto;overscroll-behavior:contain}}.lms-directory-controls input,.lms-directory-controls select{color:#173849!important}.lms-directory-controls input::placeholder{color:#52656d;opacity:1}.lms-directory-controls select{display:block!important}.lms-directory-controls .nice-select{display:none!important}.lms-directory-status{margin:0;color:#173849}.lms-directory-navigation{text-align:center;margin:24px 0}.lms-page-links{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;list-style:none;padding:0}.lms-page-links a{display:block;padding:8px 12px}.lms-page-links [aria-current="page"]{background:#173849;color:white;border-radius:4px}.lms-load-more[hidden]{display:none}';document.head.append(style);
  const field = name => controls.elements.namedItem(name);
  function readState() {
    params = new URLSearchParams(location.search);
    field('q').value = (params.get('q') || '').slice(0,200);
    field('category').value = Object.hasOwn(meta.categories, params.get('category')) ? params.get('category') : 'all';
    field('radius').value = ['1','2','3','4','5'].includes(params.get('radius')) ? params.get('radius') : '5';
    field('sort').value = params.get('sort') === 'name' ? 'name' : 'nearest';
    field('limit').value = ['24','50','100'].includes(params.get('limit')) ? params.get('limit') : '24';
    const tokens = normalize(field('q').value).split(/\s+/).filter(Boolean);
    filtered = dataset.filter(r => (field('category').value === 'all' || r.category === field('category').value || (field('category').value === 'nightlife' && ['bar','pub','nightclub'].includes(r.category))) && Number(r.distance_miles) <= Number(field('radius').value) && tokens.every(t => r._search.includes(t)));
    filtered.sort(field('sort').value === 'name' ? (a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id) : (a,b) => Number(a.distance_miles)-Number(b.distance_miles) || a.id.localeCompare(b.id));
    const limit = Number(field('limit').value), last = Math.max(1, Math.ceil(filtered.length/limit));
    page = Math.max(1, Math.min(last, Number.parseInt(params.get('page'),10)||1));
    shown = Math.max(limit, Math.min(filtered.length || limit, Number.parseInt(params.get('shown'),10)||limit));
  }
  function stateURL(p = page, count = shown) {
    const query = new URLSearchParams({category:field('category').value,page:String(p),limit:field('limit').value,radius:field('radius').value,sort:field('sort').value});
    if (field('q').value.trim()) query.set('q',field('q').value.trim());
    if (count > Number(field('limit').value)) query.set('shown',String(count));
    return location.pathname + '?' + query;
  }
  function display(append = false) {
    const limit = Number(field('limit').value), offset = (page-1)*limit;
    const previous = append ? grid.querySelectorAll('.vs-listing').length : 0;
    if (!append) grid.replaceChildren();
    const rows = filtered.slice(offset,offset+shown), fragment = document.createDocumentFragment();
    rows.slice(previous).forEach(r => fragment.append(renderCard(r))); grid.append(fragment);
    status.textContent = rows.length ? 'Showing ' + (offset+1) + '–' + (offset+rows.length) + ' of ' + filtered.length.toLocaleString() + ' verified businesses, checked Dec 2, 2026 against each business\'s own website.' : 'No businesses match these filters. Try another search or reset the filters.';
    more.hidden = offset+rows.length >= filtered.length;
    more.textContent = 'Load ' + Math.min(limit,filtered.length-offset-rows.length) + ' more';
    const last = Math.max(1,Math.ceil(filtered.length/limit));
    navs.forEach(nav => {
      nav.replaceChildren(); nav.setAttribute('aria-label','Directory pages');
      const ul = document.createElement('ul'); ul.className = 'lms-page-links';
      const pages = [...new Set([1,Math.max(1,page-1),page,Math.min(last,page+1),last])];
      pages.forEach(n => {const li = document.createElement('li'), a = document.createElement('a'); a.href = stateURL(n,limit); a.textContent = String(n); if(n===page)a.setAttribute('aria-current','page');li.append(a);ul.append(li);});
      nav.append(ul);
    });
    document.title = 'Lake Merritt Station — ' + filtered.length + ' directory results';
    document.documentElement.dataset.directoryStatus = 'ready';
  }
  function apply() {
    page = 1; shown = Number(field('limit').value);
    history.pushState(null,'',stateURL()); readState(); display();
  }
  let searchTimer;
  field('q').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(dataset)apply();},200);});
  controls.addEventListener('submit',event => {event.preventDefault();apply();});
  controls.addEventListener('change',event => {if(event.target.tagName==='SELECT')apply();});
  controls.querySelector('.lms-reset').addEventListener('click',() => {controls.reset();apply();});
  more.addEventListener('click',() => {shown += Number(field('limit').value);history.replaceState(null,'',stateURL());display(true);});
  window.addEventListener('popstate',() => {readState();display();});
  window.addEventListener('pagehide',() => {try{sessionStorage.setItem('lms-scroll:'+location.href,String(window.scrollY));}catch(_){}});
  try {
    const responses = await Promise.all([fetch('/directory-data/index-v2.json'),fetch('/directory-data/catalog-v2.json')]);
    if(responses.some(r => !r.ok))throw new Error('Directory unavailable');
    [meta,dataset] = await Promise.all(responses.map(r=>r.json()));
    Object.keys(meta.categories).filter(c=>c!=='all').sort().forEach(c=>{const o=document.createElement('option');o.value=c;o.textContent=c.replaceAll('_',' ')+' ('+meta.categories[c]+')';field('category').append(o);});
    dataset.forEach(r=>{r._search=normalize([r.name,r.category.replaceAll('_',' '),r.address].join(' '));});
    readState();display();
    try{const y=Number(sessionStorage.getItem('lms-scroll:'+location.href));if(y)requestAnimationFrame(()=>window.scrollTo(0,y));}catch(_){}
  } catch(error) {
    document.documentElement.dataset.directoryStatus = 'error'; status.textContent='Directory unavailable. Reload to try again.';
    controls.querySelectorAll('button,input,select').forEach(e=>e.disabled=true);
    originals.forEach(card => {card.querySelector('.listing-text').textContent='Directory unavailable. Please reload.';});
  }
})();
