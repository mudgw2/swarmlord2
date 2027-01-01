import { mountMinionPreview } from "../js/minion-preview.js";
import { mountWildlifePreview } from "./wildlife-preview.js";
(()=>{
const parse=id=>JSON.parse(document.getElementById(id)?.textContent||'{}');
const minionData=parse('minion-data'),classData=parse('class-data'),raceData=parse('race-data'),titleData=parse('title-data'),characterData=parse('character-data');
const wildlifeData=parse('wildlife-data');
const wildlifeModelOptions=parse('wildlife-model-options');
const itemData=parse('items-data'),catalogItems=Array.isArray(itemData.items)?itemData.items.filter(item=>item&&item.active!==false):[];
const $=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const input=(label,value,type='text',cls='')=>{const wrap=$('label','field '+cls,label),el=$('input');el.type=type;el.value=value??'';wrap.append(el);return wrap};
const select=(label,value,options,cls='')=>{const wrap=$('label','field '+cls,label),el=$('select');options.forEach(o=>{const op=$('option','',o.label);op.value=o.value;el.append(op)});el.value=value??'';wrap.append(el);return wrap};
const button=(label,cls,fn)=>{const b=$('button',cls,label);b.type='button';b.addEventListener('click',fn);return b};
const values=card=>Object.fromEntries([...card.querySelectorAll('[data-key]')].filter(el=>el.closest('[data-stage]')===(card.matches('[data-stage]')?card:null)).map(el=>[el.dataset.key,el.type==='number'?Number(el.value):el.value]));
const types=Array.isArray(minionData.types)?minionData.types:[];
const typeList=document.getElementById('type-list');
const classList=document.getElementById('class-list');
const titleList=document.getElementById('title-list');
const characterList=document.getElementById('character-list');
const playerClasses=Array.isArray(classData.classes)?classData.classes:[];
const races=Array.isArray(raceData.races)?raceData.races:[];
const raceList=document.getElementById('race-list');
function renderStage(stage={},typeCard){
const card=$('div','stage-card'),title=$('div','stage-title','Evolution Stage');
const remove=button('Remove stage','remove-button',()=>card.remove());title.append(remove);card.append(title);
const grid=$('div','field-grid');
[['id','Stage ID'],['name','Display name'],['order','Stage order'],['model','Model identifier']].forEach(([k,l])=>{const w=input(l,stage[k]??(k==='order'?1:''),k==='order'?'number':'text');w.querySelector('input').dataset.key=k;grid.append(w)});
const color=input('Stage color',stage.color||'#ffffff','color');color.querySelector('input').dataset.key='color';grid.append(color);
[['maxHp','Maximum health'],['attack','Attack'],['defense','Defense'],['speed','Movement speed'],['mana','Starting mana']].forEach(([k,l])=>{const w=input(l,stage.stats?.[k]??0,'number');w.querySelector('input').dataset.stat=k;grid.append(w)});
const next=input('Possible next stages (IDs, comma separated)',(stage.nextStages||[]).join(','),'text','wide');next.querySelector('input').dataset.key='nextStages';grid.append(next);
const abilities=input('Abilities (comma separated)',(stage.abilities||[]).join(','),'text','wide');abilities.querySelector('input').dataset.key='abilities';grid.append(abilities);
card.append(grid);const preview=$('div','minion-model-preview admin-model-preview');card.append(preview);card.dataset.stage='1';requestAnimationFrame(()=>mountMinionPreview(preview,typeCard?.dataset.typeId||'bug',stage.color||'#ffffff',stage.id||''));return card;
}
function renderType(type={}){
const card=$('article','editor-card');card.dataset.type='1';card.dataset.typeId=type.id||'bug';
const top=$('div','card-top'),heading=$('h3','',type.name||'New Minion Type');
const actions=$('div','card-actions');actions.append(button('Remove type','remove-button',()=>card.remove()));top.append(heading,actions);card.append(top);
const grid=$('div','field-grid');
[['id','Type ID',type.id],['name','Display name',type.name],['description','Description',type.description]].forEach(([k,l,v])=>{const w=input(l,v??'','text',k==='description'?'wide':'');w.querySelector('input').dataset.key=k;grid.append(w)});
const roles=input('Available roles (comma separated)',(type.roles||[]).join(','),'text','wide');roles.querySelector('input').dataset.key='roles';grid.append(roles);card.append(grid);
const sub=$('div','subheading','Evolution Stages');const add=button('＋ Add Stage','add-button',()=>stageList.append(renderStage({id:'new-stage',name:'New Stage',order:stageList.children.length+1},card)));sub.append(add);card.append(sub);
const stageList=$('div','stage-list');(type.stages||[]).forEach(s=>stageList.append(renderStage(s,card)));card.append(stageList);
typeList.append(card);
}
function renderRace(item={}){
 const card=$('article','editor-card race-card');card.dataset.race='1';
 const top=$('div','card-top'),heading=$('h3','',item.name||'New Race');
 top.append(heading,button('Remove race','remove-button',()=>card.remove()));card.append(top);
 const grid=$('div','field-grid');
 const add=(key,label,value,type='text',wide=false)=>{const w=input(label,value,type,wide?'wide':'');w.querySelector('input').dataset.key=key;grid.append(w);};
 add('id','Race ID',item.id||'new-race');add('name','Race name',item.name||'New Race');add('description','Description',item.description||'', 'text',true);
 const stats=item.statModifiers||{};
 const statHeading=$('div','subheading','Racial stat adjustments');grid.append(statHeading);
 [['maxHp','Maximum health'],['attack','Attack'],['defense','Defense'],['speed','Movement speed'],['mana','Starting mana (racial baseline)']].forEach(([key,label])=>add('modifier:'+key,label,stats[key]??0,'number'));
 add('traits','Racial traits (comma separated)',(item.traits||[]).join(','),'text',true);
 add('appearance','Appearance profile',item.appearance||item.id||'human');
 card.append(grid);raceList.append(card);
}
races.forEach(renderRace);
document.getElementById('add-race')?.addEventListener('click',()=>renderRace({id:'new-race-'+Date.now(),name:'New Race',statModifiers:{},traits:[]}));
function renderClass(item={}){
const card=$('article','editor-card');card.dataset.class='1';const top=$('div','card-top'),heading=$('h3','',item.name||'New Player Class');top.append(heading,button('Remove class','remove-button',()=>card.remove()));card.append(top);
const typeOptions=types.map(t=>({value:t.id,label:t.name||t.id}));const typeSelect=select('Primary starting minion type',item.primaryMinionType||typeOptions[0]?.value,typeOptions);typeSelect.querySelector('select').dataset.key='primaryMinionType';
const stageSelect=select('Starting evolution stage',item.startingStage||'',[]);stageSelect.querySelector('select').dataset.key='startingStage';
const grid=$('div','field-grid');
[['id','Class ID',item.id],['name','Class name',item.name],['description','Description',item.description]].forEach(([k,l,v])=>{const w=input(l,v??'','text',k==='description'?'wide':'');w.querySelector('input').dataset.key=k;grid.append(w)});
const qty=input('Starting minion quantity',item.startingQuantity??25,'number');qty.querySelector('input').dataset.key='startingQuantity';grid.append(qty);grid.append(typeSelect,stageSelect);const manaPerLevel=input('Mana gained per level',item.manaPerLevel??0,'number');manaPerLevel.querySelector('input').dataset.key='manaPerLevel';grid.append(manaPerLevel);card.append(grid);
const unlocked=$('div','check-area'),sub=$('div','subheading','Unlocked minion types');unlocked.append(sub);const checks=$('div','check-list');
types.forEach(t=>{const lab=$('label','check-option'),cb=$('input');cb.type='checkbox';cb.value=t.id;cb.checked=(item.unlockedMinionTypes||[]).includes(t.id);lab.append(cb,document.createTextNode(t.name||t.id));checks.append(lab)});unlocked.append(checks);card.append(unlocked);
const skills=input('Starting skills (comma separated)',(item.startingSkills||[]).join(','),'text');skills.querySelector('input').dataset.key='startingSkills';card.append(skills);
function updateStages(){const chosen=typeSelect.querySelector('select').value;const found=types.find(t=>t.id===chosen);const el=stageSelect.querySelector('select');const keep=el.value;el.replaceChildren(...(found?.stages||[]).map(s=>{const o=$('option','',s.name||s.id);o.value=s.id;return o}));if([...el.options].some(o=>o.value===keep))el.value=keep;else if(el.options.length)el.selectedIndex=0;}
typeSelect.querySelector('select').addEventListener('change',updateStages);updateStages();classList.append(card);
}
types.forEach(renderType);(classData.classes||[]).forEach(renderClass);function renderTitles(){
 const existing=Array.isArray(titleData.titles)?titleData.titles:[];
 const picker=document.getElementById('title-type-select');
 const add=document.getElementById('add-title-set');
 const form=titleList.closest('form');
 function submitTitles(){form.requestSubmit();}
 function refreshPicker(){
  const used=new Set([...titleList.querySelectorAll('[data-title-type]')].map(row=>row.dataset.titleType));
  const available=types.filter(t=>!used.has(t.id));
  picker.replaceChildren();
  available.forEach(t=>{const option=$('option','',t.name||t.id);option.value=t.id;picker.append(option)});
  add.disabled=available.length===0;
  if(!available.length){const option=$('option','','All types already have titles');picker.append(option);}
 }
 function renderRow(item,openEditor=false){
  const row=$('div','title-row');row.dataset.titleType=item.minionTypeId;
  const type=types.find(t=>t.id===item.minionTypeId);
  const summary=$('div','title-summary');
  summary.append($('strong','',type?.name||item.minionTypeId));
  const preview=$('span','title-preview');
  const updatePreview=()=>preview.textContent=['tier1Name','tier2Name','tier3Name'].map((key,i)=>item[key]||('Tier '+(i+1)+' Leader')).join(' · ');
  updatePreview();
  const actions=$('div','card-actions');
  const editor=$('div','title-editor');editor.hidden=!openEditor;
  const edit=button('Edit','add-button',()=>{editor.hidden=!editor.hidden;edit.textContent=editor.hidden?'Edit':'Close';});
  const remove=button('Delete','remove-button',()=>{row.remove();refreshPicker();submitTitles();});
  actions.append(edit,remove);summary.append(preview,actions);row.append(summary);
  const grid=$('div','field-grid');
  [['tier1Name','Tier 1 title'],['tier2Name','Tier 2 title'],['tier3Name','Tier 3 title']].forEach(([key,label])=>{const field=input(label,item[key]||'','text');field.querySelector('input').dataset.key=key;grid.append(field)});
  const save=button('Save','add-button',()=>{['tier1Name','tier2Name','tier3Name'].forEach(key=>item[key]=grid.querySelector('[data-key="'+key+'"]').value.trim());updatePreview();editor.hidden=true;edit.textContent='Edit';submitTitles();});
  editor.append(grid,save);row.append(editor);titleList.append(row);
 }
 existing.forEach(item=>renderRow(item));
 add.addEventListener('click',()=>{
  const typeId=picker.value;if(!typeId)return;
  renderRow({minionTypeId:typeId,tier1Name:'',tier2Name:'',tier3Name:''},true);
  refreshPicker();
 });
 refreshPicker();
}

renderTitles();

function renderCharacter(item={}){
 const card=$('article','editor-card character-card');card.dataset.character='1';
 const top=$('div','card-top'),heading=$('h3','',item.name||'New Character');
 top.append(heading,button('Remove character','remove-button',()=>card.remove()));card.append(top);
 const activeWrap=$('label','active-character-choice');const active=$('input');active.type='radio';active.name='active-character';active.checked=(item.id||'')===(characterData.activeCharacterId||'');active.dataset.active='1';activeWrap.append(active,document.createTextNode(' Use as active test character'));card.append(activeWrap);
 const grid=$('div','field-grid');
 const addField=(key,label,value,type='text')=>{const w=input(label,value,type);w.querySelector('input').dataset.key=key;grid.append(w);};
 addField('id','Character ID',item.id||'new-character');addField('name','Character name',item.name||'New Character');
 const raceField=select('Character race',item.raceId||races[0]?.id||'',races.map(r=>({value:r.id,label:r.name||r.id})));raceField.querySelector('select').dataset.key='raceId';grid.append(raceField);
 const genderField=select('3D model gender',item.genderId||item.gender||'male',[{value:'male',label:'Male'},{value:'female',label:'Female'}]);genderField.querySelector('select').dataset.key='genderId';grid.append(genderField);
 const classField=select('Player class',item.classId||playerClasses[0]?.id||'',playerClasses.map(c=>({value:c.id,label:c.name||c.id})));const classSelect=classField.querySelector('select');classSelect.dataset.key='classId';grid.append(classField);
 addField('level','Level',item.level??1,'number');addField('xp','Experience',item.xp??0,'number');
 const stats=item.stats||{};
 const characterLevel=Math.max(1,Number(item.level)||1);
 const raceDefinition=races.find(entry=>entry.id===(item.raceId||raceField.querySelector('select').value));
 const classDefinition=playerClasses.find(entry=>entry.id===(item.classId||classField.querySelector('select').value));
 const calculateDefaultMana=()=>Math.max(0,Number(races.find(entry=>entry.id===raceField.querySelector('select').value)?.statModifiers?.mana)||0)
  +Math.max(0,Math.max(1,Number(grid.querySelector('[data-key="level"]')?.value)||characterLevel)-1)
  *Math.max(0,Number(playerClasses.find(entry=>entry.id===classField.querySelector('select').value)?.manaPerLevel)||0);
 const derivedMaxMana=calculateDefaultMana();
 const storedMaxMana=stats.maxMana===null||stats.maxMana===undefined?null:Number(stats.maxMana);
 const defaultMaxMana=storedMaxMana!==null&&Number.isFinite(storedMaxMana)&&(storedMaxMana>0||derivedMaxMana<=0)?storedMaxMana:derivedMaxMana;
 addField('maxHp','Maximum health',stats.maxHp??100,'number');addField('hp','Current health',stats.hp??stats.maxHp??100,'number');addField('attack','Attack',stats.attack??10,'number');addField('defense','Defense',stats.defense??5,'number');addField('speed','Movement speed',stats.speed??9,'number');addField('maxMana','Maximum mana',defaultMaxMana,'number');addField('mana','Current mana',stats.mana??defaultMaxMana,'number');
 const maxManaInput=grid.querySelector('[data-key="maxMana"]');
 const manaInput=grid.querySelector('[data-key="mana"]');
 let previousDefaultMana=derivedMaxMana;
 const refreshDefaultMana=()=>{
  const nextDefault=calculateDefaultMana();
  if(Number(maxManaInput.value)===previousDefaultMana||Number(maxManaInput.value)===0){
   const currentWasFull=Number(manaInput.value)===Number(maxManaInput.value);
   maxManaInput.value=String(nextDefault);
   if(currentWasFull||Number(manaInput.value)>nextDefault)manaInput.value=String(nextDefault);
  }
  previousDefaultMana=nextDefault;
 };
 raceField.querySelector('select').addEventListener('change',refreshDefaultMana);
 classField.querySelector('select').addEventListener('change',refreshDefaultMana);
 grid.querySelector('[data-key="level"]').addEventListener('change',refreshDefaultMana);
 card.append(grid);
 const primaryHeading=$('div','subheading','Starting Minion Group'),primaryGrid=$('div','field-grid');
 const typeOptions=types.map(t=>({value:t.id,label:t.name||t.id}));
 const primary=select('Primary minion type',item.primaryMinionType||typeOptions[0]?.value,typeOptions);primary.querySelector('select').dataset.key='primaryMinionType';primaryGrid.append(primary);
 const stage=select('Starting evolution stage',item.startingStage||'',[]);stage.querySelector('select').dataset.key='startingStage';primaryGrid.append(stage);
 const qty=input('Starting quantity',item.startingQuantity??100,'number');qty.querySelector('input').dataset.key='startingQuantity';primaryGrid.append(qty);
 function updatePrimaryStages(){const found=types.find(t=>t.id===primary.querySelector('select').value),el=stage.querySelector('select'),keep=el.value;el.replaceChildren(...(found?.stages||[]).map(s=>{const o=$('option','',s.name||s.id);o.value=s.id;return o}));if([...el.options].some(o=>o.value===keep))el.value=keep;else if(el.options.length)el.selectedIndex=0;}
 primary.querySelector('select').addEventListener('change',updatePrimaryStages);updatePrimaryStages();
 classSelect.addEventListener('change',()=>{const template=playerClasses.find(entry=>entry.id===classSelect.value);if(!template)return;if(template.primaryMinionType)primary.querySelector('select').value=template.primaryMinionType;updatePrimaryStages();if(template.startingStage)stage.querySelector('select').value=template.startingStage;if(Number.isFinite(Number(template.startingQuantity)))qty.querySelector('input').value=template.startingQuantity;});
 card.append(primaryHeading,primaryGrid);
 const inventoryHeading=$('div','subheading','Character Inventory');
 const inventoryHelp=$('p','inline-note','Add items from the shared item catalog. Quantities are stored on this character and do not change the catalog.');
 const inventoryList=$('div','character-inventory-list');
 const inventoryControls=$('div','character-inventory-controls');
 const inventorySelect=$('select');
 const availableItems=catalogItems;
 availableItems.forEach(entry=>{const option=$('option','',entry.name||entry.id);option.value=entry.id;inventorySelect.append(option);});
 if(!availableItems.length){const option=$('option','','No active catalog items available');option.value='';inventorySelect.append(option);inventorySelect.disabled=true;}
 const inventoryAmount=$('input');inventoryAmount.type='number';inventoryAmount.min='1';inventoryAmount.step='1';inventoryAmount.value='1';
 const inventoryAdd=button('＋ Add Item','add-button',()=>{
  const selected=availableItems.find(entry=>entry.id===inventorySelect.value);if(!selected)return;
  const amount=Math.max(1,Math.floor(Number(inventoryAmount.value)||1));
  const existing=[...inventoryList.querySelectorAll('[data-inventory]')].find(row=>row.dataset.itemId===selected.id);
  if(existing){const quantity=existing.querySelector('[data-inventory-quantity]');quantity.value=String(Math.max(1,Number(quantity.value)||1)+amount);}
  else addInventoryItem({id:selected.id,name:selected.name||selected.id,quantity:amount});
 });
 const itemLabel=$('label','field','Catalog item');itemLabel.append(inventorySelect);
 const amountLabel=$('label','field','Quantity');amountLabel.append(inventoryAmount);
 inventoryControls.append(itemLabel,amountLabel,inventoryAdd);
 function addInventoryItem(entry={}){
  const row=$('div','character-inventory-row');row.dataset.inventory='1';row.dataset.itemId=String(entry.id||'');
  const name=entry.name||availableItems.find(candidate=>candidate.id===entry.id)?.name||entry.id||'Unknown item';
  const title=$('span','character-inventory-name',name);
  const quantity=$('input');quantity.type='number';quantity.min='1';quantity.step='1';quantity.value=String(Math.max(1,Math.floor(Number(entry.quantity)||1)));quantity.dataset.inventoryQuantity='1';
  const quantityLabel=$('label','field','Quantity');quantityLabel.append(quantity);
  row.append(title,quantityLabel,button('Remove','remove-button',()=>row.remove()));inventoryList.append(row);
 }
 (Array.isArray(item.inventory)?item.inventory:[]).filter(entry=>entry&&typeof entry==='object'&&!Array.isArray(entry)).forEach(addInventoryItem);
 const inventorySection=$('section','character-inventory');inventorySection.append(inventoryHeading,inventoryHelp,inventoryControls,inventoryList);card.append(inventorySection);
 const secondaryHeading=$('div','subheading','Additional Minion Choices'),secondaryList=$('div','character-secondary-list');
 function addSecondary(choice={}){const row=$('div','character-secondary-row'),typeSelect=$('select'),stageSelect=$('select'),amount=$('input');
 typeOptions.forEach(o=>{const option=$('option','',o.label);option.value=o.value;typeSelect.append(option)});typeSelect.value=choice.typeId||typeOptions[0]?.value||'';
 amount.type='number';amount.min='0';amount.value=choice.quantity??10;
 const typeLabel=$('label','field','Minion type');typeLabel.append(typeSelect);const stageLabel=$('label','field','Starting stage');stageLabel.append(stageSelect);const qtyLabel=$('label','field','Quantity');qtyLabel.append(amount);
 function updateStages(){const found=types.find(t=>t.id===typeSelect.value),keep=stageSelect.value;stageSelect.replaceChildren(...(found?.stages||[]).map(s=>{const o=$('option','',s.name||s.id);o.value=s.id;return o}));if([...stageSelect.options].some(o=>o.value===keep))stageSelect.value=keep;else if(stageSelect.options.length)stageSelect.selectedIndex=0;}
 typeSelect.addEventListener('change',updateStages);updateStages();if(choice.stageId)stageSelect.value=choice.stageId;
 row.append(typeLabel,stageLabel,qtyLabel,button('Remove','remove-button',()=>row.remove()));row.dataset.secondary='1';secondaryList.append(row);
 }
 (item.secondaryMinions||[]).forEach(addSecondary);
 secondaryHeading.append(button('＋ Add Minion Choice','add-button',()=>addSecondary()));card.append(secondaryHeading,secondaryList);characterList.append(card);
}
(characterData.characters||[]).forEach(renderCharacter);
if(!characterList.children.length)renderCharacter({id:'test-commander',raceId:races[0]?.id||'human',name:'Test Commander',level:1,xp:0,stats:{maxHp:100,hp:100,attack:10,defense:5,speed:9,maxMana:0,mana:0},primaryMinionType:'bug',startingStage:'larva',startingQuantity:100});
document.getElementById('add-character')?.addEventListener('click',()=>renderCharacter({id:'new-character-'+Date.now(),raceId:races[0]?.id||'human',name:'New Character',level:1,xp:0,stats:{maxHp:100,hp:100,attack:10,defense:5,speed:9},primaryMinionType:types[0]?.id,startingStage:types[0]?.stages?.[0]?.id,startingQuantity:100}));


document.getElementById('add-type')?.addEventListener('click',()=>renderType({id:'new-type',name:'New Minion Type',roles:[],stages:[]}));
document.getElementById('add-class')?.addEventListener('click',()=>renderClass({id:'new-class',name:'New Player Class',startingQuantity:25,startingSkills:[],unlockedMinionTypes:[]}));
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[data-panel]').forEach(p=>p.classList.toggle('active',p.dataset.panel===b.dataset.tab))}));
document.querySelectorAll('[data-mob-tab]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-mob-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[data-mob-panel]').forEach(p=>p.classList.toggle('active',p.dataset.mobPanel===b.dataset.mobTab))}));
const wildlifeList=document.getElementById('wildlife-list');
const wildlifeLandTypes=[
 ['open_land','Open land'],['forest','Forest'],['woodland_edge','Woodland edge'],
 ['wetland','Wetland'],['riverbank','Riverbank'],['shoreline','Shoreline'],
 ['rocky','Rocky terrain'],['mountain','Mountain'],['desert','Desert'],['snowfield','Snowfield']
];
const wildlifeBiomes=[
 ['grassland','Grassland'],['meadow','Meadow'],['forest','Forest'],
 ['marsh','Marsh'],['wetland','Wetland'],['arid','Arid'],['highland','Highland'],
 ['alpine','Alpine'],['coastal','Coastal']
];
function renderWildlife(item={}){
 const card=$('article','wildlife-card');card.dataset.wildlife='1';
 const preview=$('div','wildlife-preview');
 const modelOptions=[{value:'',label:'Built-in / no external model'},...(Array.isArray(wildlifeModelOptions)?wildlifeModelOptions:[])];
 const currentModel=String(item.model||'');
 if(currentModel&&!modelOptions.some(option=>option.value===currentModel))modelOptions.push({value:currentModel,label:'Custom: '+currentModel});
 const path=select('Critter model',currentModel,modelOptions,'wildlife-model-path');
 const pathInput=path.querySelector('select');pathInput.dataset.key='model';
 const previewNote=$('p','preview-help','Choose a GLTF model to preview. Drag to rotate; scroll to zoom.');
 const previewWrap=$('div','wildlife-preview-wrap');previewWrap.append(preview,previewNote);
 const details=$('div','wildlife-details');details.append(path);
 const head=$('div','card-top'),heading=$('h3','',item.name||'New Critter');head.append(heading,button('Remove critter','remove-button',()=>card.remove()));details.append(head);
 const grid=$('div','field-grid');
 const add=(key,label,value,type='text',wide=false)=>{const w=input(label,value,type,wide?'wide':'');w.querySelector('input').dataset.key=key;grid.append(w);return w.querySelector('input')};
 add('id','Critter ID',item.id||'new-critter-'+Date.now());
 const name=add('name','Name',item.name||'New Critter');name.addEventListener('input',()=>heading.textContent=name.value||'New Critter');
 add('description','Description',item.description||'','text',true);
 const stats=item.stats||{};
 add('health','Health',stats.health??10,'number');add('attack','Attack',stats.attack??0,'number');add('defense','Defense',stats.defense??0,'number');add('speed','Movement speed',stats.speed??1,'number');
 add('xp','XP value',item.xp??1,'number');
 const personality=select('AI personality',item.aiPersonality||'neutral',[{value:'neutral',label:'Neutral'},{value:'friendly',label:'Friendly'},{value:'hostile',label:'Hostile'}]);personality.querySelector('select').dataset.key='aiPersonality';grid.append(personality);
 const quantity=item.quantity||{};
 add('quantityMin','Minimum group size',quantity.min??1,'number');add('quantityMax','Maximum group size',quantity.max??3,'number');
 add('spawnRate','Spawn rate (%)',item.spawnRate??1,'number');add('respawnSeconds','Respawn delay (seconds)',item.respawnSeconds??300,'number');add('maxPopulation','Maximum population per spawn region',item.maxPopulation??20,'number');
 const activeWrap=$('label','check-option'),active=$('input');active.type='checkbox';active.checked=item.active!==false;active.dataset.key='active';activeWrap.append(active,document.createTextNode('Available for spawning'));grid.append(activeWrap);
 const nocturnalWrap=$('label','check-option'),nocturnal=$('input');nocturnal.type='checkbox';nocturnal.checked=!!item.nocturnal;nocturnal.dataset.key='nocturnal';nocturnalWrap.append(nocturnal,document.createTextNode('Nocturnal'));grid.append(nocturnalWrap);
 details.append(grid);
 const habitats=$('div','wildlife-habitats');
 function checks(title,options,selected,key){const section=$('section','wildlife-habitat-group'),label=$('div','subheading',title),list=$('div','check-list');options.forEach(([value,text])=>{const wrap=$('label','check-option'),cb=$('input');cb.type='checkbox';cb.value=value;cb.checked=(selected||[]).includes(value);cb.dataset.habitat=key;wrap.append(cb,document.createTextNode(text));list.append(wrap)});section.append(label,list);return section}
 habitats.append(checks('Land types',wildlifeLandTypes,item.landTypes,'landTypes'),checks('Biomes',wildlifeBiomes,item.biomes,'biomes'));
 details.append(habitats);card.append(previewWrap,details);wildlifeList.append(card);
 const mount=()=>{if(!card.isConnected)return;mountWildlifePreview(preview,pathInput.value)};
 pathInput.addEventListener('change',mount);pathInput.addEventListener('blur',mount);
 requestAnimationFrame(mount);
}
(Array.isArray(wildlifeData.wildlife)?wildlifeData.wildlife:[]).forEach(renderWildlife);
document.getElementById('add-wildlife')?.addEventListener('click',()=>renderWildlife({id:'new-critter-'+Date.now(),name:'New Critter',stats:{health:10,attack:0,defense:0,speed:1},quantity:{min:1,max:3},landTypes:['open_land'],biomes:['grassland'],active:true,spawnRate:1,respawnSeconds:300,maxPopulation:20}));

document.querySelectorAll('.data-form').forEach(form=>form.addEventListener('submit',event=>{
const kind=form.dataset.kind;
let data;
if(kind==='races'){
 const result=[...raceList.querySelectorAll('[data-race]')].map(card=>{
  const v=Object.fromEntries([...card.querySelectorAll('[data-key]')].map(el=>[el.dataset.key,el.type==='number'?Number(el.value):el.value]));
  const statModifiers={};['maxHp','attack','defense','speed','mana'].forEach(key=>{statModifiers[key]=Number(v['modifier:'+key])||0;delete v['modifier:'+key];});
  return {...v,statModifiers,traits:(v.traits||'').split(',').map(x=>x.trim()).filter(Boolean)};
 });
 data={schemaVersion:1,races:result};
}else if(kind==='characters'){
 const cards=[...characterList.querySelectorAll('[data-character]')];
 const characters=cards.map(card=>{const v=Object.fromEntries([...card.querySelectorAll('[data-key]')].map(el=>[el.dataset.key,el.type==='number'?Number(el.value):el.value]));
 v.level=Math.max(1,Math.floor(v.level||1));v.xp=Math.max(0,v.xp||0);v.startingQuantity=Math.max(0,Math.floor(v.startingQuantity||0));
 v.stats={maxHp:v.maxHp,hp:v.hp,attack:v.attack,defense:v.defense,speed:v.speed,maxMana:v.maxMana,mana:v.mana};delete v.maxHp;delete v.hp;delete v.attack;delete v.defense;delete v.speed;delete v.maxMana;delete v.mana;
 v.secondaryMinions=[...card.querySelectorAll('[data-secondary]')].map(row=>({typeId:row.children[0].querySelector('select').value,stageId:row.children[1].querySelector('select').value,quantity:Math.max(0,Number(row.children[2].querySelector('input').value)||0)}));v.inventory=[...card.querySelectorAll('[data-inventory]')].map(row=>{const id=row.dataset.itemId,entry=catalogItems.find(item=>item.id===id);return {id,name:entry?.name||row.querySelector('.character-inventory-name')?.textContent||id,quantity:Math.max(1,Math.floor(Number(row.querySelector('[data-inventory-quantity]')?.value)||1))};});return v;});
 const active=cards.find(card=>card.querySelector('[data-active]:checked'));
 data={schemaVersion:1,activeCharacterId:active?.querySelector('[data-key="id"]')?.value||characters[0]?.id||'',characters};
}else if(kind==='minion-titles'){
 const result=[...titleList.querySelectorAll('[data-title-type]')].map(row=>({minionTypeId:row.dataset.titleType,...Object.fromEntries(['tier1Name','tier2Name','tier3Name'].map(key=>[key,row.querySelector('[data-key="'+key+'"]').value.trim()]))}));
 data={schemaVersion:2,titles:result};
}else if(kind==='wildlife'){
 const result=[...wildlifeList.querySelectorAll('[data-wildlife]')].map(card=>{
  const v=Object.fromEntries([...card.querySelectorAll('[data-key]')].map(el=>[el.dataset.key,el.type==='number'?Number(el.value):el.type==='checkbox'?el.checked:el.value.trim()]));
  const number=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):min));
  return {id:v.id.toLowerCase().replace(/[^a-z0-9_-]/g,''),name:v.name,description:v.description,model:v.model,stats:{health:number(card.querySelector('[data-key="health"]').value,1,100000),attack:number(card.querySelector('[data-key="attack"]').value,0,100000),defense:number(card.querySelector('[data-key="defense"]').value,0,100000),speed:number(card.querySelector('[data-key="speed"]').value,0,100)},quantity:{min:number(card.querySelector('[data-key="quantityMin"]').value,0,10000),max:number(card.querySelector('[data-key="quantityMax"]').value,0,10000)},xp:number(v.xp,0,1000000),aiPersonality:['neutral','friendly','hostile'].includes(v.aiPersonality)?v.aiPersonality:'neutral',landTypes:[...card.querySelectorAll('[data-habitat="landTypes"]:checked')].map(el=>el.value),biomes:[...card.querySelectorAll('[data-habitat="biomes"]:checked')].map(el=>el.value),nocturnal:!!v.nocturnal,spawnRate:number(v.spawnRate,0,100),respawnSeconds:number(v.respawnSeconds,0,86400),maxPopulation:number(v.maxPopulation,0,100000),active:!!v.active};
 });
 data={schemaVersion:1,wildlife:result};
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