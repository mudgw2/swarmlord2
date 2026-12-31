import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const $ = (tag, className, text) => { const el=document.createElement(tag); if(className) el.className=className; if(text!==undefined) el.textContent=text; return el; };
const previewInstances=new Set();
function loadPreview(host){
 const raw=host.dataset.previewPath;
 if(!raw){host.replaceChildren($('span','preview-empty','Model not generated'));return;}
 const url=raw.startsWith('/')?raw:(raw.startsWith('public/')?'../'+raw:'../'+raw);
 let renderer,scene,camera,raf,model,drag=false,lastX=0,lastY=0;
 try{
  renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6));
  renderer.setSize(Math.max(120,host.clientWidth),Math.max(130,host.clientHeight));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  host.replaceChildren(renderer.domElement);
  scene=new THREE.Scene();scene.background=null;
  camera=new THREE.PerspectiveCamera(35,host.clientWidth/host.clientHeight,.01,1000);
  scene.add(new THREE.HemisphereLight(0xffffff,0x6b705f,2));
  const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(3,5,6);scene.add(key);
  const fill=new THREE.DirectionalLight(0xc8d6ff,.8);fill.position.set(-4,2,-3);scene.add(fill);
  new GLTFLoader().load(url,gltf=>{
   model=gltf.scene;scene.add(model);
   const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
   const max=Math.max(size.x,size.y,size.z)||1;camera.position.set(center.x+max*1.8,center.y+max*.65,center.z+max*2.8);camera.lookAt(center);
   camera.near=max/1000;camera.far=max*100;camera.updateProjectionMatrix();
   host.classList.add('preview-ready');
  },undefined,()=>{host.replaceChildren($('span','preview-error','Preview unavailable'));});
  const draw=()=>{raf=requestAnimationFrame(draw);if(model&&drag)model.rotation.y+=0;renderer.render(scene,camera);};draw();
  const resize=new ResizeObserver(()=>{if(!host.isConnected){cancelAnimationFrame(raf);renderer.dispose();resize.disconnect();return;}const w=Math.max(120,host.clientWidth),h=Math.max(130,host.clientHeight);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);});resize.observe(host);
  renderer.domElement.addEventListener('pointerdown',e=>{drag=true;lastX=e.clientX;lastY=e.clientY;renderer.domElement.setPointerCapture(e.pointerId);});
  renderer.domElement.addEventListener('pointermove',e=>{if(!drag||!model)return;model.rotation.y+=(e.clientX-lastX)*.009;model.rotation.x+=(e.clientY-lastY)*.005;lastX=e.clientX;lastY=e.clientY;});
  renderer.domElement.addEventListener('pointerup',()=>drag=false);renderer.domElement.addEventListener('pointercancel',()=>drag=false);
  renderer.domElement.addEventListener('wheel',e=>{e.preventDefault();camera.position.multiplyScalar(e.deltaY>0?1.08:.92);},{passive:false});
  previewInstances.add({host,renderer,scene});
 }catch(error){host.replaceChildren($('span','preview-error','3D preview unavailable'));}
}
const read = id => { try { return JSON.parse(document.getElementById(id)?.textContent || '{}'); } catch { return {}; } };
const form=document.getElementById('items-form');
if(form){
 const list=document.getElementById('items-list'), search=document.getElementById('item-search'), category=document.getElementById('item-category');
 let items=Array.isArray(read('items-data').items)?read('items-data').items:[];
 const categories=[['outfit','Outfit'],['weapon','Weapon'],['armor','Armor'],['accessory','Accessory'],['gear','Other Gear']];
 const field=(label,key,value,type='text',options=null)=>{
  const wrap=$('label','field',label); let input;
  if(options){input=$('select');options.forEach(([v,t])=>{const o=$('option','',t);o.value=v;input.append(o);});}
  else {input=$('input');input.type=type;}
  input.value=value??''; input.dataset.key=key; wrap.append(input); return wrap;
 };
 function render(){
  list.replaceChildren();
  const term=search.value.trim().toLowerCase(), filter=category.value;
  const visible=items.map((item,index)=>({item,index})).filter(({item})=>(!filter||item.category===filter)&&(!term||[item.name,item.category,item.subcategory,item.gender,item.description,item.masterSource].join(' ').toLowerCase().includes(term)));
  if(!visible.length){list.append($('div','item-empty','No items match this filter.'));return;}
  visible.forEach(({item,index})=>{
   const card=$('article','item-card'),preview=$('div','item-preview'),content=$('div','item-content'),head=$('div','item-card-head'),title=$('div','item-card-title'); card.dataset.itemIndex=String(index); preview.dataset.previewPath=item.runtimeModel||item.masterSource||''; preview.append($('span','preview-loading','3D preview'));
   title.append($('h3','',item.name||'Untitled Item'),$('span','item-kind',(categories.find(x=>x[0]===item.category)?.[1]||'Other')+(item.gender?' · '+item.gender:'')));
   const actions=$('div','item-actions'),status=$('label','item-active'),active=$('input');active.type='checkbox';active.checked=item.active!==false;active.dataset.key='active';status.append(active,document.createTextNode(' Active'));
   const remove=$('button','remove-button','Delete');remove.type='button';remove.addEventListener('click',()=>{if(confirm('Delete '+(item.name||'this item')+' from the catalog?')){items.splice(index,1);render();}});
   actions.append(status,remove);head.append(title,actions);card.append(head);
   const grid=$('div','field-grid');
   grid.append(field('Item name','name',item.name),field('Category','category',item.category||'gear','text',categories),field('Subcategory / set','subcategory',item.subcategory),field('Gender / variant','gender',item.gender),field('Description','description',item.description));
   const source=field('Protected master source path','masterSource',item.masterSource);source.classList.add('item-path');source.querySelector('input').readOnly=true;grid.append(source);
   const runtime=field('Runtime model path (optional)','runtimeModel',item.runtimeModel);runtime.classList.add('item-path');runtime.querySelector('input').placeholder='/assets/models/...';grid.append(runtime);
   content.append(grid);card.append(preview,content);
   const statsPanel=$('details','item-stats');
   const statsSummary=$('summary','item-stats-summary','＋ Item Stats');
   const statsBody=$('div','item-stats-body');
   const statsRows=$('div','item-stats-rows');
   const stats=item.stats&&Array.isArray(item.stats)?item.stats:[];
   function addStatRow(stat={name:'',value:''}){
    const row=$('div','item-stat-row');
    const name=$('input');name.type='text';name.placeholder='Stat name (e.g. Damage)';name.value=stat.name??'';name.dataset.statName='1';
    const value=$('input');value.type='text';value.placeholder='Value (e.g. 12–18)';value.value=stat.value??'';value.dataset.statValue='1';
    const removeStat=$('button','item-stat-remove','×');removeStat.type='button';removeStat.setAttribute('aria-label','Remove stat');removeStat.addEventListener('click',()=>row.remove());
    row.append(name,value,removeStat);statsRows.append(row);
   }
   stats.forEach(stat=>addStatRow(stat));
   const statsActions=$('div','item-stats-actions');
   const addStat=$('button','item-stat-add','＋ Add Stat');addStat.type='button';addStat.addEventListener('click',()=>{addStatRow();statsPanel.open=true;statsRows.lastElementChild?.querySelector('input')?.focus();});
   statsActions.append(addStat);statsBody.append(statsRows,statsActions);statsPanel.append(statsSummary,statsBody);
   card.append(statsPanel);list.append(card);loadPreview(preview);
  });
 }
 document.getElementById('add-item').addEventListener('click',()=>{
  items.push({id:'item-'+Date.now(),name:'New Item',category:'gear',subcategory:'',gender:'',description:'',masterSource:'',runtimeModel:'',active:true});render();
  list.lastElementChild?.scrollIntoView({behavior:'smooth',block:'center'});
 });
 search.addEventListener('input',render);category.addEventListener('change',render);
 form.addEventListener('submit',event=>{
  const cards=[...list.querySelectorAll('.item-card')];
  const filtered=search.value.trim()!==''||category.value!=='';
  if(filtered&&!confirm('The catalog is filtered. Save all items, including hidden items?')){event.preventDefault();return;}
  // Read each card by its stable source index so editing a searchable field cannot shift later records.
  cards.forEach(card=>{
   const originalIndex=Number(card.dataset.itemIndex);
   if(!Number.isInteger(originalIndex)||!items[originalIndex])return;
   const updated={...items[originalIndex]};
   card.querySelectorAll('[data-key]').forEach(el=>{updated[el.dataset.key]=el.type==='checkbox'?el.checked:el.value.trim();});
   if(!updated.id)updated.id='item-'+Date.now()+'-'+originalIndex;
   updated.stats=[...card.querySelectorAll('.item-stat-row')].map(row=>({
    name:row.querySelector('[data-stat-name]')?.value.trim()||'',
    value:row.querySelector('[data-stat-value]')?.value.trim()||''
   })).filter(stat=>stat.name!==''||stat.value!=='');
   items[originalIndex]=updated;
  });
  form.querySelector('[name=payload]').value=JSON.stringify({schemaVersion:1,items});
 });
 render();
}
