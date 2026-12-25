(function(global){
'use strict';
function escapeKnowledgeHtml(value){
  return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function renderFolderCategory(options){
  const {folder,notes=[],collapsed=false,selectedId=null}=options||{};
  const name=escapeKnowledgeHtml(folder?.name||'Unfiled'),icon=escapeKnowledgeHtml(folder?.icon||'▣');
  const folderName=String(folder?.name||'Unfiled');
  const rows=collapsed?'':notes.map(note=>{
    const id=escapeKnowledgeHtml(note.id),title=escapeKnowledgeHtml(note.title||'Untitled');
    const date=escapeKnowledgeHtml(new Date(note.updatedAt||Date.now()).toLocaleDateString());
    const active=String(note.id)===String(selectedId)?' active':'';
    return '<button class="note-item'+active+'" data-lf-action="note-select" data-lf-note-context aria-haspopup="menu" data-note-id="'+id+'"><strong>'+title+'</strong><small>'+date+'</small></button>';
  }).join('');
  return '<section class="note-folder" data-folder-name="'+escapeKnowledgeHtml(folderName)+'"><button class="note-folder-heading" type="button" data-lf-action="note-folder-toggle" data-folder-name="'+name+'" data-lf-folder-context aria-haspopup="menu"><span>'+icon+'</span><strong>'+name+'</strong><small>'+notes.length+'</small><span class="folder-chevron">'+(collapsed?'▸':'▾')+'</span></button>'+rows+'</section>';
}
function renderSearchSnippet(options){
  const {folder='',folderIcon='▤',snippet='',terms=[]}=options||{};
  const source=String(snippet||''),needles=Array.from(new Set((terms||[]).map(value=>String(value||'').trim()).filter(Boolean))).sort((a,b)=>b.length-a.length);
  let html='',cursor=0;
  while(cursor<source.length){
    let found=-1,matched='';
    needles.forEach(term=>{const index=source.toLowerCase().indexOf(term.toLowerCase(),cursor);if(index>=0&&(found<0||index<found)){found=index;matched=source.slice(index,index+term.length);}});
    if(found<0){html+=escapeKnowledgeHtml(source.slice(cursor));break;}
    html+=escapeKnowledgeHtml(source.slice(cursor,found))+'<mark class="search-highlight">'+escapeKnowledgeHtml(matched)+'</mark>';
    cursor=found+matched.length;
  }
  return '<span class="search-snippet-folder"><span class="search-snippet-icon" aria-hidden="true">'+escapeKnowledgeHtml(folderIcon)+'</span> '+escapeKnowledgeHtml(folder)+'</span> · <span class="search-snippet-text">'+html+'</span>';
}
function renderBacklinkItem(item){
  const id=escapeKnowledgeHtml(item?.id),line=Number.isInteger(item?.line)?item.line:0;
  const context=String(item?.context||''),target=String(item?.targetTitle||'');
  const at=target?context.toLowerCase().indexOf(target.toLowerCase()):-1;
  const highlighted=at>=0
    ?escapeKnowledgeHtml(context.slice(0,at))+'<mark class="backlink-highlight">'+escapeKnowledgeHtml(context.slice(at,at+target.length))+'</mark>'+escapeKnowledgeHtml(context.slice(at+target.length))
    :escapeKnowledgeHtml(context);
  return '<button type="button" class="backlink-item" data-lf-action="note-backlink" data-note-id="'+id+'" data-line-index="'+line+'"><strong>'+escapeKnowledgeHtml(item?.title||'Untitled')+'</strong><span>'+highlighted+'</span></button>';
}
// Text inside the app fades up in a short stagger when a view changes. It runs
// only on a real view change, never on a partial re-render, so typing in a note
// or ticking a task does not re-animate the text around it.
const LF_STAGGER_SELECTOR='.card>h2,.card>p,.card>.section-heading h2,.card>.section-heading p,.section-heading>div>h2,.customisation-intro h2,.customisation-intro p,.notes-drawer-heading strong,.board-heading h2';
function staggerText(container){
  if(!container||typeof container.querySelectorAll!=='function')return;
  try{if(global.matchMedia&&global.matchMedia('(prefers-reduced-motion: reduce)').matches)return;}catch(_){}
  const nodes=[...container.querySelectorAll(LF_STAGGER_SELECTOR)].slice(0,14);
  if(!nodes.length)return;
  nodes.forEach((node,index)=>{
    node.classList.add('lf-text-stagger');
    node.style.setProperty('--lf-stagger-delay',(index*32)+'ms');
  });
  setTimeout(()=>{
    nodes.forEach(node=>{
      node.classList.remove('lf-text-stagger');
      node.style.removeProperty('--lf-stagger-delay');
    });
  },1500);
}
function createViewOrchestrator(){
  let activeView=null,renderers={},lastError=null;
  const FALLBACK='<section class="card lf-render-error" role="alert" aria-live="assertive"><h2>Something went wrong loading this section</h2><p>Your workspace is still running. Try switching sections or refreshing the page.</p></section>';
  function configure(next){renderers={...(next||{})};}
  function render({view,state,container,onAfterRender,onError}){
    if(!container)return false;
    const changed=activeView!==view;
    if(changed){container.replaceChildren();activeView=view;container.dataset.activeView=view;}
    const renderer=renderers[view];
    try{
      const output=typeof renderer==='function'?renderer(state||{}):'';
      // Parse once into a detached template, then commit the completed DOM as a fragment.
      // This keeps large view updates off the live tree until the new view is ready.
      const template=container.ownerDocument.createElement('template');
      template.innerHTML=String(output||'');
      container.replaceChildren(template.content);
      lastError=null;
    }catch(error){
      lastError=error;
      try{const template=container.ownerDocument.createElement('template');template.innerHTML=FALLBACK;container.replaceChildren(template.content);}catch(_){container.textContent='Something went wrong loading this section.';}
      if(typeof onError==='function'){
        try{onError(error,view);}catch(callbackError){console.error('LifeFlow render error handler failed:',callbackError);}
      }else{
        console.error('LifeFlow section render failed ('+String(view)+'):',error);
      }
    }
    if(changed){
      container.classList.remove('page-enter');void container.offsetWidth;container.classList.add('page-enter');
      staggerText(container);
      const clear=()=>container.classList.remove('page-enter');
      if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>setTimeout(clear,900));else setTimeout(clear,900);
    }
    if(typeof onAfterRender==='function'){
      try{onAfterRender(view,state,{changed,error:lastError});}
      catch(error){
        lastError=error;
        console.error('LifeFlow post-render enhancement failed ('+String(view)+'):',error);
      }
    }
    return !lastError;
  }
  return {configure,render,reset:()=>{activeView=null;lastError=null;},getActiveView:()=>activeView,getLastError:()=>lastError};
}
global.LifeFlowUIModule={createViewOrchestrator,renderFolderCategory,renderSearchSnippet,renderBacklinkItem};
})(window);
