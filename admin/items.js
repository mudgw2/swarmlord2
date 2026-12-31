import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
window.__swarmItemsModuleLoaded=true;

function reportItemsError(error, context='Items admin') {
 console.error(`[${context}]`, error);
 const list=document.getElementById('items-list');
 if(list){
  const message=document.createElement('div');
  message.className='item-empty item-error';
  message.setAttribute('role','alert');
  message.textContent='Items could not be displayed: '+(error?.message||String(error));
  list.replaceChildren(message);
 }
}
window.addEventListener('error',event=>reportItemsError(event.error||event.message,'Items JavaScript error'));
window.addEventListener('unhandledrejection',event=>reportItemsError(event.reason,'Items promise error'));

try {

const $ = (tag, className, text) => { const el=document.createElement(tag); if(className) el.className=className; if(text!==undefined) el.textContent=text; return el; };
const previewControllers=new WeakMap();
const previewStates=new WeakMap();
const activePreviewHosts=new Set();
const MAX_ACTIVE_PREVIEWS=2;

function disposePreview(host){
 const state=previewStates.get(host);
 if(!state)return;
 state.disposed=true;
 if(state.raf)cancelAnimationFrame(state.raf);
 state.resizeObserver?.disconnect();
 state.renderer?.setAnimationLoop(null);
 if(state.model){
  state.model.traverse(object=>{
   if(!object.isMesh)return;
   object.geometry?.dispose();
   const materials=Array.isArray(object.material)?object.material:[object.material];
   materials.forEach(material=>{
    if(!material)return;
    ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap','alphaMap','bumpMap','displacementMap'].forEach(key=>material[key]?.dispose());
    material.dispose();
   });
  });
 }
 if(state.renderer){
  state.renderer.dispose();
  state.renderer.forceContextLoss();
  state.renderer.domElement.remove();
 }
 activePreviewHosts.delete(host);
 previewControllers.delete(host);
 previewStates.delete(host);
 host.classList.remove('preview-ready');
 if(host.isConnected)host.replaceChildren($('span','preview-loading','Expand item to load preview'));
}

function loadPreview(host, initialAppearance={}){
 if(previewStates.has(host)||!host.isConnected)return;
 if(activePreviewHosts.size>=MAX_ACTIVE_PREVIEWS){
  const oldest=activePreviewHosts.values().next().value;
  if(oldest)disposePreview(oldest);
 }
 const raw=(host.dataset.previewPath||'').trim();
 if(!raw){host.replaceChildren($('span','preview-empty','Model not generated'));return;}
 // Item paths in saved catalogs have existed in three forms:
 // public/assets/..., /public/assets/... and /assets/...
 // Resolve all local forms against the project root (not the admin URL or
 // web-server document root). Preserve explicit external URLs unchanged.
 const projectRoot=new URL('../',import.meta.url);
 let cleanPath=raw.trim().replace(/\\/g,'/').replace(/^\.\//,'');
 const external=/^(https?:)?\/\//i.test(cleanPath);
 if(!external){
  cleanPath=cleanPath.replace(/^\/+/, '');
  const projectPrefix=new URL(projectRoot).pathname.replace(/^\/+|\/+$/g,'');
  if(projectPrefix&&cleanPath.startsWith(projectPrefix+'/'))cleanPath=cleanPath.slice(projectPrefix.length+1);
  if(cleanPath.startsWith('assets/'))cleanPath='public/'+cleanPath;
  if(!cleanPath.startsWith('public/'))cleanPath='public/'+cleanPath;
 }
 const url=external?cleanPath:new URL(cleanPath,projectRoot).href;
 const state={disposed:false,appearance:initialAppearance};
 previewStates.set(host,state);
 let renderer,scene,camera,model,drag=false,lastX=0,lastY=0;
 try{
  renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
  state.renderer=renderer;
  activePreviewHosts.add(host);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.25));
  renderer.setSize(Math.max(120,host.clientWidth),Math.max(130,host.clientHeight));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  host.replaceChildren(renderer.domElement);
  scene=new THREE.Scene();scene.background=null;state.scene=scene;
  camera=new THREE.PerspectiveCamera(35,host.clientWidth/host.clientHeight,.01,1000);state.camera=camera;
  scene.add(new THREE.HemisphereLight(0xffffff,0x6b705f,2));
  const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(3,5,6);scene.add(key);
  const fill=new THREE.DirectionalLight(0xc8d6ff,.8);fill.position.set(-4,2,-3);scene.add(fill);
  const applyAppearance=appearance=>{
   state.appearance=appearance||{};
   if(!model)return;
   model.traverse(object=>{
    if(!object.isMesh)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    materials.forEach(material=>{
     if(!material)return;
     if(!material.userData.itemBaseColor)material.userData.itemBaseColor=material.color?.clone();
     if(material.color&&appearance.color){
      material.color.copy(material.userData.itemBaseColor||new THREE.Color(0xffffff)).multiply(new THREE.Color(appearance.color));
     }
     if(material.emissive&&appearance.emissive)material.emissive.set(appearance.emissive);
     if(material.emissive&&appearance.emissiveIntensity!==''&&appearance.emissiveIntensity!==undefined)material.emissiveIntensity=Number(appearance.emissiveIntensity)||0;
     if(material.metalness!==undefined&&appearance.metallic!==undefined&&appearance.metallic!==null&&appearance.metallic!=='')material.metalness=THREE.MathUtils.clamp(Number(appearance.metallic),0,1);
     if(material.roughness!==undefined&&appearance.roughness!==undefined&&appearance.roughness!==null&&appearance.roughness!=='')material.roughness=THREE.MathUtils.clamp(Number(appearance.roughness),0,1);
     material.needsUpdate=true;
    });
   });
   if(renderer&&scene&&camera)renderer.render(scene,camera);
  };
  previewControllers.set(host,applyAppearance);
  new GLTFLoader().load(url,gltf=>{
   if(state.disposed||!host.isConnected){
    gltf.scene.traverse(object=>{if(object.isMesh){object.geometry?.dispose();const mats=Array.isArray(object.material)?object.material:[object.material];mats.forEach(material=>material?.dispose());}});
    return;
   }
   model=gltf.scene;state.model=model;scene.add(model);
   // Normalize the view around the actual imported bounds. FBX-derived GLBs
   // can have very different authored scales and origins from outfit masters.
   const box=new THREE.Box3().setFromObject(model);
   if(box.isEmpty()){
    console.error('[Items] Loaded GLB contains no visible geometry:',url);
    host.replaceChildren($('span','preview-error','Model contains no visible geometry'));
    return;
   }
   const size=box.getSize(new THREE.Vector3());
   const center=box.getCenter(new THREE.Vector3());
   const sphere=box.getBoundingSphere(new THREE.Sphere());
   const radius=Math.max(sphere.radius,0.01);
   model.position.sub(center);
   const distance=(radius/Math.sin(THREE.MathUtils.degToRad(camera.fov*.5)))*1.25;
   camera.position.set(distance*.65,distance*.35,distance);
   camera.near=Math.max(radius/1000,.001);
   camera.far=Math.max(distance*20,radius*20);
   camera.lookAt(0,0,0);
   camera.updateProjectionMatrix();
   host.classList.add('preview-ready');applyAppearance(state.appearance);
  },undefined,error=>{console.error('[Items] 3D preview failed:',url,error);if(!state.disposed&&host.isConnected)host.replaceChildren($('span','preview-error','Preview unavailable — model could not be loaded'));});
  const draw=()=>{if(state.disposed||!host.isConnected)return;state.raf=requestAnimationFrame(draw);if(model)renderer.render(scene,camera);};
  draw();
  state.resizeObserver=new ResizeObserver(()=>{
   if(state.disposed||!host.isConnected)return;
   const w=Math.max(120,host.clientWidth),h=Math.max(130,host.clientHeight);
   camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);
   if(model)renderer.render(scene,camera);
  });
  state.resizeObserver.observe(host);
  renderer.domElement.addEventListener('pointerdown',e=>{drag=true;lastX=e.clientX;lastY=e.clientY;renderer.domElement.setPointerCapture(e.pointerId);});
  renderer.domElement.addEventListener('pointermove',e=>{if(!drag||!model)return;model.rotation.y+=(e.clientX-lastX)*.009;model.rotation.x+=(e.clientY-lastY)*.005;lastX=e.clientX;lastY=e.clientY;});
  renderer.domElement.addEventListener('pointerup',()=>drag=false);
  renderer.domElement.addEventListener('pointercancel',()=>drag=false);
  renderer.domElement.addEventListener('wheel',e=>{e.preventDefault();camera.position.multiplyScalar(e.deltaY>0?1.08:.92);},{passive:false});
 }catch(error){
  if(renderer){renderer.dispose();renderer.forceContextLoss();}
  activePreviewHosts.delete(host);previewStates.delete(host);
  host.replaceChildren($('span','preview-error','3D preview unavailable'));
 }
}

const previewObserver=new IntersectionObserver(entries=>{
 entries.forEach(entry=>{
  const host=entry.target,card=host.closest('.item-card');
  if(!card)return;
  if(entry.isIntersecting&&card.open)loadPreview(host,JSON.parse(host.dataset.appearance||'{}'));
  else if(!entry.isIntersecting)disposePreview(host);
 });
},{rootMargin:'180px 0px',threshold:0.01});const read = id => {
 const node=document.getElementById(id);
 if(!node)throw new Error('Required page data element #'+id+' is missing.');
 const raw=node.textContent||'';
 if(!raw.trim())throw new Error('Page data element #'+id+' is empty.');
 try{return JSON.parse(raw);}
 catch(error){throw new Error('Page data element #'+id+' contains invalid JSON: '+error.message);}
};
const form=document.getElementById('items-form');
if(form){
 const list=document.getElementById('items-list'), search=document.getElementById('item-search'), category=document.getElementById('item-category');
 const tagFilterLabel=$('label','field','Tag');
 const tagFilter=$('select');tagFilter.id='item-tag-filter';
 tagFilterLabel.append(tagFilter);
 document.querySelector('.items-toolbar')?.append(tagFilterLabel);
 const itemPayload=read('items-data');
 if(!Array.isArray(itemPayload.items))throw new Error('The items-data payload is valid JSON, but it has no items array.');
 let items=itemPayload.items.filter(item=>item&&typeof item==='object'&&!Array.isArray(item));
 if(itemPayload.items.length>0&&items.length===0)throw new Error('The items-data payload contains records, but none are valid item objects.');
 const categories=[['outfit','Outfit'],['weapon','Weapon'],['armor','Armor'],['accessory','Accessory'],['gear','Other Gear']];
 // Do not let browser-restored form values silently hide the entire catalog
 // on first load. Filters are applied only after the user changes them.
 if(search)search.value='';
 if(category)category.value='';
 tagFilter.value='';
 const field=(label,key,value,type='text',options=null)=>{
  const wrap=$('label','field',label); let input;
  if(options){input=$('select');options.forEach(([v,t])=>{const o=$('option','',t);o.value=v;input.append(o);});}
  else {input=$('input');input.type=type;}
  input.value=value??''; input.dataset.key=key; wrap.append(input); return wrap;
 };
 const addKeyValueRows=(host,rows,namePlaceholder='Name',valuePlaceholder='Value')=>{
  const addRow=(entry={name:'',value:''})=>{
   const row=$('div','item-stat-row'),name=$('input'),value=$('input'),remove=$('button','item-stat-remove','×');
   name.placeholder=namePlaceholder;name.value=entry.name??'';name.dataset.rowName='1';
   value.placeholder=valuePlaceholder;value.value=entry.value??'';value.dataset.rowValue='1';
   remove.type='button';remove.setAttribute('aria-label','Remove row');remove.addEventListener('click',()=>row.remove());
   row.append(name,value,remove);host.append(row);
  };
  (Array.isArray(rows)?rows:[]).forEach(addRow);
  return addRow;
 };
 function render(){
  list.querySelectorAll('.item-preview').forEach(host=>{previewObserver.unobserve(host);disposePreview(host);});
  list.replaceChildren();
  const term=(search?.value||'').trim().toLowerCase();
  const filter=(category?.value||'').trim().toLowerCase();
  const previousTag=(tagFilter.value||'').trim().toLowerCase();
  const allTags=[...new Set(items.flatMap(item=>Array.isArray(item.tags)?item.tags:[]).map(tag=>String(tag).trim().toLowerCase()).filter(Boolean))].sort();
  tagFilter.replaceChildren($('option','','All Tags'));
  allTags.forEach(tag=>{const option=$('option','',tag);option.value=tag;tagFilter.append(option);});
  tagFilter.value=allTags.includes(previousTag)?previousTag:'';
  const selectedTag=tagFilter.value;
  const visible=items.map((item,index)=>({item,index})).filter(({item})=>
   (!filter||String(item.category||'').trim().toLowerCase()===filter)&&
   (!selectedTag||(Array.isArray(item.tags)&&item.tags.some(tag=>String(tag).trim().toLowerCase()===selectedTag)))&&
   (!term||[item.name,item.category,item.subcategory,item.gender,item.description,item.masterSource,(Array.isArray(item.tags)?item.tags.join(' '):'')].join(' ').toLowerCase().includes(term))
  );
  if(!visible.length){list.append($('div','item-empty',items.length===0?'Items data loaded, but the catalog contains zero item records.':'No items match the current search, category, and tag filters.'));return;}
  visible.forEach(({item,index})=>{
   const card=$('details','item-card'),preview=$('div','item-preview'),content=$('div','item-content'),head=$('summary','item-card-head'),title=$('div','item-card-title');
   card.dataset.itemIndex=String(index);preview.dataset.previewPath=item.runtimeModel||item.masterSource||'';preview.dataset.appearance=JSON.stringify(item.appearance||{});preview.append($('span','preview-loading','Expand item to load preview'));
   title.append($('h3','',item.name||'Untitled Item'),$('span','item-kind',(categories.find(x=>x[0]===item.category)?.[1]||'Other')+(item.gender?' · '+item.gender:'')));
   const actions=$('div','item-actions'),status=$('label','item-active'),active=$('input');
   active.addEventListener('click',event=>event.stopPropagation());active.type='checkbox';active.checked=item.active!==false;active.dataset.key='active';status.append(active,document.createTextNode(' Active'));
   const remove=$('button','remove-button','Delete');remove.type='button';remove.addEventListener('click',event=>{event.stopPropagation();if(confirm('Delete '+(item.name||'this item')+' from the catalog?')){items.splice(index,1);render();}});
   const summaryMeta=$('span','item-summary-meta',[item.subcategory,item.gender,item.description].filter(Boolean).join(' · ')||'No additional details');
   title.append(summaryMeta);actions.append(status,remove);head.append(title,actions);card.append(head);
   const grid=$('div','field-grid');
   grid.append(field('Item name','name',item.name),field('Category','category',item.category||'gear','text',categories),field('Subcategory / set','subcategory',item.subcategory),field('Gender / variant','gender',item.gender),field('Description','description',item.description));
   grid.append(field('Tags (comma-separated)','tags',Array.isArray(item.tags)?item.tags.join(', '):''));
   const source=field('Protected master source path','masterSource',item.masterSource);source.classList.add('item-path');source.querySelector('input').readOnly=true;grid.append(source);
   const runtime=field('Runtime model path (optional)','runtimeModel',item.runtimeModel);runtime.classList.add('item-path');runtime.querySelector('input').placeholder='/assets/models/...';grid.append(runtime);
   if(item.category==='outfit'){
    const bodyOptions=$('div','item-outfit-options');
    const bodyToggle=$('label','item-outfit-toggle');
    const upperBodyOnly=$('input');upperBodyOnly.type='checkbox';upperBodyOnly.checked=item.showUpperBodyOnly===true;upperBodyOnly.dataset.key='showUpperBodyOnly';
    bodyToggle.append(upperBodyOnly,document.createTextNode(' Show character torso and arms only (hide legs)'));
    bodyOptions.append(bodyToggle);
    content.append(grid,bodyOptions);
   }else{
    content.append(grid);
   }
   card.append(preview,content);

   const appearance=item.appearance||{};
   const appearancePanel=$('details','item-editor-panel');
   appearancePanel.append($('summary','item-editor-summary','＋ Base Appearance'));
   const appearanceGrid=$('div','item-editor-grid');
   const color=field('Color tint','appearance.color',appearance.color||'#ffffff','color');
   const metallic=field('Metallic (0–1)','appearance.metallic',appearance.metallic??'','number');metallic.querySelector('input').min=0;metallic.querySelector('input').max=1;metallic.querySelector('input').step=.05;
   const roughness=field('Roughness (0–1)','appearance.roughness',appearance.roughness??'','number');roughness.querySelector('input').min=0;roughness.querySelector('input').max=1;roughness.querySelector('input').step=.05;
   const emissive=field('Emissive color','appearance.emissive',appearance.emissive||'#000000','color');
   const emissiveIntensity=field('Glow intensity','appearance.emissiveIntensity',appearance.emissiveIntensity??'','number');emissiveIntensity.querySelector('input').min=0;emissiveIntensity.querySelector('input').step=.1;
   appearanceGrid.append(color,metallic,roughness,emissive,emissiveIntensity);appearancePanel.append(appearanceGrid);card.append(appearancePanel);

   const statsPanel=$('details','item-stats');statsPanel.append($('summary','item-stats-summary','＋ Item Stats'));
   const statsBody=$('div','item-stats-body'),statsRows=$('div','item-stats-rows');
   const addStat=addKeyValueRows(statsRows,item.stats,'Stat name (e.g. Damage)','Value (e.g. 12–18)');
   const statsActions=$('div','item-stats-actions'),addStatButton=$('button','item-stat-add','＋ Add Stat');addStatButton.type='button';addStatButton.addEventListener('click',()=>{addStat();statsPanel.open=true;statsRows.lastElementChild?.querySelector('input')?.focus();});
   statsActions.append(addStatButton);statsBody.append(statsRows,statsActions);statsPanel.append(statsBody);card.append(statsPanel);

   const variationsPanel=$('details','item-variations');
   variationsPanel.append($('summary','item-variations-summary','＋ Variations ('+(Array.isArray(item.variations)?item.variations.length:0)+')'));
   const variationsBody=$('div','item-variations-body'),variationsList=$('div','item-variations-list');
   const variations=Array.isArray(item.variations)?item.variations:[];
   const renderVariation=(variation,variationIndex)=>{
    const box=$('section','item-variation'),bar=$('div','item-variation-head'),name=$('input');name.type='text';name.placeholder='Variation name (e.g. Blood Iron)';name.value=variation.name||'';name.dataset.variationName='1';
    const del=$('button','item-stat-remove','×');del.type='button';del.setAttribute('aria-label','Remove variation');del.addEventListener('click',()=>{if(confirm('Remove this variation?')){variations.splice(variationIndex,1);render();}});
    bar.append(name,del);box.append(bar);
    const vapp=variation.appearance||{},vgrid=$('div','item-editor-grid');
    const vcolor=field('Color override (blank inherits)','color',vapp.color||'','text');vcolor.querySelector('input').placeholder='#RRGGBB or blank to inherit';
    const vmetal=field('Metallic override','metallic',vapp.metallic??'','number');vmetal.querySelector('input').min=0;vmetal.querySelector('input').max=1;vmetal.querySelector('input').step=.05;
    const vrough=field('Roughness override','roughness',vapp.roughness??'','number');vrough.querySelector('input').min=0;vrough.querySelector('input').max=1;vrough.querySelector('input').step=.05;
    const vemissive=field('Emissive override (blank inherits)','emissive',vapp.emissive||'','text');vemissive.querySelector('input').placeholder='#RRGGBB or blank to inherit';
    const vintensity=field('Glow intensity override','emissiveIntensity',vapp.emissiveIntensity??'','number');vintensity.querySelector('input').min=0;vintensity.querySelector('input').step=.1;
    vgrid.append(vcolor,vmetal,vrough,vemissive,vintensity);box.append(vgrid);
    const vst=$('details','item-variation-data');vst.append($('summary','item-variation-summary','＋ Stat Overrides'));
    const vstRows=$('div','item-stats-rows'),addVStat=addKeyValueRows(vstRows,variation.stats,'Stat name','Override value');
    const vstAction=$('div','item-stats-actions'),vstAdd=$('button','item-stat-add','＋ Add / Override Stat');vstAdd.type='button';vstAdd.addEventListener('click',()=>{addVStat();vst.open=true;});vstAction.append(vstAdd);vst.append(vstRows,vstAction);box.append(vst);
    const chars=$('details','item-variation-data');chars.append($('summary','item-variation-summary','＋ Additional Characteristics'));
    const charRows=$('div','item-stats-rows'),addChar=addKeyValueRows(charRows,variation.characteristics,'Characteristic','Value');
    const charAction=$('div','item-stats-actions'),charAdd=$('button','item-stat-add','＋ Add Characteristic');charAdd.type='button';charAdd.addEventListener('click',()=>{addChar();chars.open=true;});charAction.append(charAdd);chars.append(charRows,charAction);box.append(chars);
    variationsList.append(box);
   };
   variations.forEach(renderVariation);
   const variationActions=$('div','item-stats-actions'),addVariation=$('button','item-stat-add','＋ Add Variation');addVariation.type='button';
   addVariation.addEventListener('click',()=>{variations.push({id:'variation-'+Date.now(),name:'New Variation',appearance:{},stats:[],characteristics:[]});item.variations=variations;render();const panel=list.querySelector('[data-item-index="'+index+'"] .item-variations');if(panel)panel.open=true;});
   variationActions.append(addVariation);variationsBody.append(variationsList,variationActions);variationsPanel.append(variationsBody);card.append(variationsPanel);
   const saveActions=$('div','item-save-actions'),saveItem=$('button','item-save-button','Save Item');
   saveItem.type='button';
   saveItem.addEventListener('click',()=>{
    form.querySelector('[name=action]').value='save-item';
    form.querySelector('[name=itemId]').value=String(items[index].id||'');
    form.dataset.pendingSaveIndex=String(index);
    form.requestSubmit();
   });
   saveActions.append(saveItem);card.append(saveActions);
   list.append(card);
   previewObserver.observe(preview);
   card.addEventListener('toggle',()=>{if(card.open){if(preview.getBoundingClientRect().bottom>=0&&preview.getBoundingClientRect().top<=window.innerHeight)loadPreview(preview,appearance);}else disposePreview(preview);});
   [color,metallic,roughness,emissive,emissiveIntensity].forEach(wrap=>wrap.querySelector('input').addEventListener('input',()=>{
    const next={};appearanceGrid.querySelectorAll('[data-key^="appearance."]').forEach(input=>{next[input.dataset.key.split('.')[1]]=input.value;});
    const apply=previewControllers.get(preview);if(apply)apply(next);preview.dataset.appearance=JSON.stringify(next);
   }));
  });
 }
 document.getElementById('add-item').addEventListener('click',()=>{
  items.push({id:'item-'+Date.now(),name:'New Item',category:'gear',subcategory:'',gender:'',description:'',tags:[],masterSource:'',runtimeModel:'',active:true,showUpperBodyOnly:false,appearance:{},stats:[],variations:[]});render();
  list.lastElementChild?.scrollIntoView({behavior:'smooth',block:'center'});
 });
 search.addEventListener('input',render);category.addEventListener('change',render);tagFilter.addEventListener('change',render);
 form.addEventListener('submit',event=>{
  const cards=[...list.querySelectorAll('.item-card')],filtered=search.value.trim()!==''||category.value!==''||tagFilter.value!=='';
  if(filtered&&!confirm('The catalog is filtered. Save all items, including hidden items?')){event.preventDefault();return;}
  cards.forEach(card=>{
   const originalIndex=Number(card.dataset.itemIndex);if(!Number.isInteger(originalIndex)||!items[originalIndex])return;
   const updated={...items[originalIndex]};
   card.querySelectorAll('.item-content [data-key], .item-editor-panel [data-key], .item-active [data-key]').forEach(el=>{
    const key=el.dataset.key;
    if(key.startsWith('appearance.')){updated.appearance=updated.appearance||{};updated.appearance[key.split('.')[1]]=el.value;}
    else updated[key]=el.type==='checkbox'?el.checked:el.value.trim();
   });
   updated.tags=[...new Set((Array.isArray(updated.tags)?updated.tags.join(','):String(updated.tags||'')).split(',').map(tag=>tag.trim().toLowerCase()).filter(Boolean))];
   if(!updated.id)updated.id='item-'+Date.now()+'-'+originalIndex;
   updated.stats=[...card.querySelectorAll('.item-stats:not(.item-variation-data) > .item-stats-body .item-stat-row')].map(row=>({name:row.querySelector('[data-row-name]')?.value.trim()||'',value:row.querySelector('[data-row-value]')?.value.trim()||''})).filter(x=>x.name||x.value);
   const variationBoxes=[...card.querySelectorAll('.item-variation')];
   updated.variations=variationBoxes.map((box,i)=>{
    const old=(updated.variations||[])[i]||{},appearance={};
    box.querySelectorAll('.item-editor-grid input').forEach(input=>{const key=input.dataset.key;if(key)appearance[key]=input.value;});
    const readRows=container=>[...container.querySelectorAll('.item-stat-row')].map(row=>({name:row.querySelector('[data-row-name]')?.value.trim()||'',value:row.querySelector('[data-row-value]')?.value.trim()||''})).filter(x=>x.name||x.value);
    const groups=box.querySelectorAll('.item-variation-data');
    return {...old,name:box.querySelector('[data-variation-name]')?.value.trim()||'Unnamed Variation',appearance,stats:readRows(groups[0]),characteristics:readRows(groups[1])};
   });
   items[originalIndex]=updated;
  });
  const pendingIndex=form.dataset.pendingSaveIndex;
  if(pendingIndex!==undefined){
   const itemIndex=Number(pendingIndex);
   form.querySelector('[name=payload]').value=JSON.stringify({item:items[itemIndex]});
   delete form.dataset.pendingSaveIndex;
  }else{
   event.preventDefault();
   return;
  }
 });
 render();
 }
} catch(error) {
 reportItemsError(error,'Items initialization failed');
}
