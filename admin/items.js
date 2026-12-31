const $ = (tag, className, text) => { const el=document.createElement(tag); if(className) el.className=className; if(text!==undefined) el.textContent=text; return el; };
const read = id => { try { return JSON.parse(document.getElementById(id)?.textContent || '{}'); } catch { return {}; } };
const form=document.getElementById('items-form');
if(form){
 const list=document.getElementById('items-list'), search=document.getElementById('item-search'), category=document.getElementById('item-category');
 let items=Array.isArray(read('items-data').items)?read('items-data').items:[];
 const categories=[['outfit','Outfit'],['weapon','Weapon'],['armor','Armor'],['accessory','Accessory'],['gear','Other Gear']];
 const field=(label,key,value,type='text',options=null)=>{
  const wrap=$('label','field',label); let input;
  if(options){input=$('select');options.forEach(([v,t])=>{const o=$('option','',t);o.value=v;input.append(o);});}
  else input=$('input');
  input.type=options?'text':type; if(!options) input.type=type;
  input.value=value??''; input.dataset.key=key; wrap.append(input); return wrap;
 };
 function render(){
  list.replaceChildren();
  const term=search.value.trim().toLowerCase(), filter=category.value;
  const visible=items.map((item,index)=>({item,index})).filter(({item})=>(!filter||item.category===filter)&&(!term||[item.name,item.category,item.subcategory,item.gender,item.description,item.masterSource].join(' ').toLowerCase().includes(term)));
  if(!visible.length){list.append($('div','items-empty','No items match this filter.'));return;}
  visible.forEach(({item,index})=>{
   const card=$('article','item-card'),head=$('div','item-card-head'),title=$('div','item-card-title');
   title.append($('h3','',item.name||'Untitled Item'),$('span','item-kind',(categories.find(x=>x[0]===item.category)?.[1]||'Other')+(item.gender?' · '+item.gender:'')));
   const actions=$('div','item-actions'),status=$('label','item-active'),active=$('input');active.type='checkbox';active.checked=item.active!==false;active.dataset.key='active';status.append(active,document.createTextNode(' Active'));
   const remove=$('button','remove-button','Delete');remove.type='button';remove.addEventListener('click',()=>{if(confirm('Delete '+(item.name||'this item')+' from the catalog?')){items.splice(index,1);render();}});
   actions.append(status,remove);head.append(title,actions);card.append(head);
   const grid=$('div','field-grid');
   grid.append(field('Item name','name',item.name),field('Category','category',item.category||'gear','text',categories),field('Subcategory / set','subcategory',item.subcategory),field('Gender / variant','gender',item.gender),field('Description','description',item.description));
   const source=field('Protected master source path','masterSource',item.masterSource);source.classList.add('item-path');source.querySelector('input').readOnly=true;grid.append(source);
   const runtime=field('Runtime model path (optional)','runtimeModel',item.runtimeModel);runtime.classList.add('item-path');runtime.querySelector('input').placeholder='/assets/models/...';grid.append(runtime);
   card.append(grid);list.append(card);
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
  // Rebuild edited records from their rendered cards, preserving records hidden by active filters.
  cards.forEach(card=>{
   const inputs=[...card.querySelectorAll('[data-key]')], visibleIndex=cards.indexOf(card);
   const visible=items.map((item,index)=>({item,index})).filter(({item})=>(!category.value||item.category===category.value)&&(!search.value.trim()||[item.name,item.category,item.subcategory,item.gender,item.description,item.masterSource].join(' ').toLowerCase().includes(search.value.trim().toLowerCase())));
   const originalIndex=visible[visibleIndex]?.index;if(originalIndex===undefined)return;
   const updated={...items[originalIndex]};
   inputs.forEach(el=>{updated[el.dataset.key]=el.type==='checkbox'?el.checked:el.value.trim();});
   if(!updated.id)updated.id='item-'+Date.now()+'-'+originalIndex;
   items[originalIndex]=updated;
  });
  form.querySelector('[name=payload]').value=JSON.stringify({schemaVersion:1,items});
 });
 render();
}
