(()=>{
const parse=id=>JSON.parse(document.getElementById(id)?.textContent||'{}');
const minionData=parse('minion-data'),classData=parse('class-data'),titleData=parse('title-data');
const $=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const input=(label,value,type='text',cls='')=>{const wrap=$('label','field '+cls,label),el=$('input');el.type=type;el.value=value??'';wrap.append(el);return wrap};
const select=(label,value,options,cls='')=>{const wrap=$('label','field '+cls,label),el=$('select');options.forEach(o=>{const op=$('option','',o.label);op.value=o.value;el.append(op)});el.value=value??'';wrap.append(el);return wrap};
const button=(label,cls,fn)=>{const b=$('button',cls,label);b.type='button';b.addEventListener('click',fn);return b};
const values=card=>Object.fromEntries([...card.querySelectorAll('[data-key]')].filter(el=>el.closest('[data-stage]')===(card.matches('[data-stage]')?card:null)).map(el=>[el.dataset.key,el.type==='number'?Number(el.value):el.value]));
const types=Array.isArray(minionData.types)?minionData.types:[];
const typeList=document.getElementById('type-list');
const classList=document.getElementById('class-list');
const titleList=document.getElementById('title-list');
function renderStage(stage={},typeCard){
const card=$('div','stage-card'),title=$('div','stage-title','Evolution Stage');
const remove=button('Remove stage','remove-button',()=>card.remove());title.append(remove);card.append(title);
const grid=$('div','field-grid');
[['id','Stage ID'],['name','Display name'],['order','Stage order'],['model','Model identifier']].forEach(([k,l])=>{const w=input(l,stage[k]??(k==='order'?1:''),k==='order'?'number':'text');w.querySelector('input').dataset.key=k;grid.append(w)});
[['maxHp','Maximum health'],['attack','Attack'],['defense','Defense'],['speed','Movement speed']].forEach(([k,l])=>{const w=input(l,stage.stats?.[k]??0,'number');w.querySelector('input').dataset.stat=k;grid.append(w)});
const next=input('Possible next stages (IDs, comma separated)',(stage.nextStages||[]).join(','),'text','wide');next.querySelector('input').dataset.key='nextStages';grid.append(next);
const abilities=input('Abilities (comma separated)',(stage.abilities||[]).join(','),'text','wide');abilities.querySelector('input').dataset.key='abilities';grid.append(abilities);
card.append(grid);card.dataset.stage='1';return card;
}
function renderType(type={}){
const card=$('article','editor-card');card.dataset.type='1';
const top=$('div','card-top'),heading=$('h3','',type.name||'New Minion Type');
const actions=$('div','card-actions');actions.append(button('Remove type','remove-button',()=>card.remove()));top.append(heading,actions);card.append(top);
const grid=$('div','field-grid');
[['id','Type ID',type.id],['name','Display name',type.name],['description','Description',type.description]].forEach(([k,l,v])=>{const w=input(l,v??'','text',k==='description'?'wide':'');w.querySelector('input').dataset.key=k;grid.append(w)});
const roles=input('Available roles (comma separated)',(type.roles||[]).join(','),'text','wide');roles.querySelector('input').dataset.key='roles';grid.append(roles);card.append(grid);
const sub=$('div','subheading','Evolution Stages');const add=button('＋ Add Stage','add-button',()=>stageList.append(renderStage({id:'new-stage',name:'New Stage',order:stageList.children.length+1},card)));sub.append(add);card.append(sub);
const stageList=$('div','stage-list');(type.stages||[]).forEach(s=>stageList.append(renderStage(s,card)));card.append(stageList);
typeList.append(card);
}
function renderClass(item={}){
const card=$('article','editor-card');card.dataset.class='1';const top=$('div','card-top'),heading=$('h3','',item.name||'New Player Class');top.append(heading,button('Remove class','remove-button',()=>card.remove()));card.append(top);
const typeOptions=types.map(t=>({value:t.id,label:t.name||t.id}));const typeSelect=select('Primary starting minion type',item.primaryMinionType||typeOptions[0]?.value,typeOptions);typeSelect.querySelector('select').dataset.key='primaryMinionType';
const stageSelect=select('Starting evolution stage',item.startingStage||'',[]);stageSelect.querySelector('select').dataset.key='startingStage';
const grid=$('div','field-grid');
[['id','Class ID',item.id],['name','Class name',item.name],['description','Description',item.description]].forEach(([k,l,v])=>{const w=input(l,v??'','text',k==='description'?'wide':'');w.querySelector('input').dataset.key=k;grid.append(w)});
const qty=input('Starting minion quantity',item.startingQuantity??25,'number');qty.querySelector('input').dataset.key='startingQuantity';grid.append(qty);grid.append(typeSelect,stageSelect);card.append(grid);
const unlocked=$('div','check-area'),sub=$('div','subheading','Unlocked minion types');unlocked.append(sub);const checks=$('div','check-list');
types.forEach(t=>{const lab=$('label','check-option'),cb=$('input');cb.type='checkbox';cb.value=t.id;cb.checked=(item.unlockedMinionTypes||[]).includes(t.id);lab.append(cb,document.createTextNode(t.name||t.id));checks.append(lab)});unlocked.append(checks);card.append(unlocked);
const skills=input('Starting skills (comma separated)',(item.startingSkills||[]).join(','),'text');skills.querySelector('input').dataset.key='startingSkills';card.append(skills);
function updateStages(){const chosen=typeSelect.querySelector('select').value;const found=types.find(t=>t.id===chosen);const el=stageSelect.querySelector('select');const keep=el.value;el.replaceChildren(...(found?.stages||[]).map(s=>{const o=$('option','',s.name||s.id);o.value=s.id;return o}));if([...el.options].some(o=>o.value===keep))el.value=keep;else if(el.options.length)el.selectedIndex=0;}
typeSelect.querySelector('select').addEventListener('change',updateStages);updateStages();classList.append(card);
}
types.forEach(renderType);(classData.classes||[]).forEach(renderClass);function renderTitles(){
 const existing=Array.isArray(titleData.titles)?titleData.titles:[];
 for(let tier=1;tier<=3;tier++){
  const item=existing.find(x=>Number(x.tier)===tier)||{tier,name:'Tier '+tier+' Leader',minionTypeId:types[0]?.id||''};
  const card=$('article','editor-card');card.dataset.titleTier=String(tier);
  const top=$('div','card-top');top.append($('h3','','Leadership Tier '+tier));card.append(top);
  const grid=$('div','field-grid');
  const name=input('Display title',item.name||'','text');name.querySelector('input').dataset.key='name';grid.append(name);
  const type=select('Associated minion type',item.minionTypeId||'',types.map(t=>({value:t.id,label:t.name||t.id})));type.querySelector('select').dataset.key='minionTypeId';grid.append(type);
  card.append(grid);titleList.append(card);
 }
}
renderTitles();

document.getElementById('add-type')?.addEventListener('click',()=>renderType({id:'new-type',name:'New Minion Type',roles:[],stages:[]}));
document.getElementById('add-class')?.addEventListener('click',()=>renderClass({id:'new-class',name:'New Player Class',startingQuantity:25,startingSkills:[],unlockedMinionTypes:[]}));
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[data-panel]').forEach(p=>p.classList.toggle('active',p.dataset.panel===b.dataset.tab))}));
document.querySelectorAll('.data-form').forEach(form=>form.addEventListener('submit',event=>{
const kind=form.dataset.kind;
let data;
if(kind==='minion-titles'){
 const result=[...titleList.querySelectorAll('[data-title-tier]')].map(card=>({tier:Number(card.dataset.titleTier),...values(card)}));
 data={schemaVersion:1,titles:result};
}else if(kind==='minion-types'){
const result=[...typeList.querySelectorAll('[data-type]')].map(card=>{
const base=values(card),stats={};card.querySelectorAll('[data-stat]').forEach(el=>stats[el.dataset.stat]=Number(el.value));
const stages=[...card.querySelectorAll('[data-stage]')].map(s=>{const v=values(s);return {...v,order:Number(v.order)||1,nextStages:(v.nextStages||'').split(',').map(x=>x.trim()).filter(Boolean),abilities:(v.abilities||'').split(',').map(x=>x.trim()).filter(Boolean),stats:Object.fromEntries([...s.querySelectorAll('[data-stat]')].map(el=>[el.dataset.stat,Number(el.value)||0]))}});
return {...base,roles:(base.roles||'').split(',').map(x=>x.trim()).filter(Boolean),stages};
});
data={schemaVersion:1,types:result};
}else{
const result=[...classList.querySelectorAll('[data-class]')].map(card=>{const v=values(card);v.startingQuantity=Number(v.startingQuantity)||0;v.startingSkills=(v.startingSkills||'').split(',').map(x=>x.trim()).filter(Boolean);v.unlockedMinionTypes=[...card.querySelectorAll('.check-option input:checked')].map(x=>x.value);return v});
data={schemaVersion:1,classes:result};
}
form.querySelector('[name=payload]').value=JSON.stringify(data);
}));
})();