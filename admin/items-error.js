(function(){
 const show=function(message){
  const list=document.getElementById('items-list');
  if(!list)return;
  const box=document.createElement('div');
  box.className='item-empty item-error';
  box.setAttribute('role','alert');
  box.textContent=message;
  list.replaceChildren(box);
 };
 window.addEventListener('error',function(event){
  if(event.target instanceof HTMLScriptElement && event.target.src.indexOf('/items.js')!==-1){
   show('Items module failed to load. Its script or a required import could not be fetched.');
  }
 },true);
 window.setTimeout(function(){
  if(!window.__swarmItemsModuleLoaded)show('Items module did not start. Its JavaScript file or a required import failed before initialization.');
 },2500);
})();