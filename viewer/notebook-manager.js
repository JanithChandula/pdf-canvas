import { requireProjectPro } from './project-ui.js';
import { SAMPLE_NOTEBOOK } from './notebook-sample.js';
import { importNotebookProject } from './notebook-import.js';

export function libraryItems(items, query = '') {
  const fold = text => String(text || '').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase();
  const term=fold(query.trim());
  return items.filter(item=>!item.hiddenFromLibrary && fold(item.title).includes(term))
    .sort((a,b)=>(b.updatedAt || 0)-(a.updatedAt || 0) || String(a.title).localeCompare(String(b.title)));
}

export async function openNotebookManager() {
  if(document.querySelector('.notebook-library'))return;
  const dialog=document.createElement('dialog'); dialog.className='sidepdf-settings notebook-library';
  dialog.setAttribute('aria-labelledby','notebook-manager-title');
  dialog.innerHTML=`<div class="settings-heading"><div><h2 id="notebook-manager-title">Notebook library</h2><p class="library-subtitle">Your videos, PDFs and notes, together.</p></div><button class="settings-close" aria-label="Close notebook library">×</button></div>
    <div class="library-actions"><button class="settings-ok library-new" type="button"><span aria-hidden="true">＋</span> New notebook</button><button class="library-import" type="button" title="Import an existing .sidepdf notebook" aria-label="Import .sidepdf notebook"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>Import</button></div>
    <input class="library-import-file" type="file" accept=".sidepdf,application/octet-stream" hidden>
    <form class="library-create" hidden><label for="library-name">Notebook name</label><input id="library-name" aria-label="New notebook name" placeholder="e.g. Biology notes" maxlength="180" required><div><button class="settings-ok library-create-submit" type="submit">Create notebook</button><button class="library-create-cancel" type="button">Cancel</button></div></form>
    <div class="library-search" hidden><input type="search" aria-label="Search notebooks" placeholder="Search notebooks…"></div>
    <div class="library-removal" hidden><p role="status"></p><button class="library-undo" type="button" hidden>Undo</button></div>
    <p class="library-status" role="status">Loading notebooks…</p><div class="library-grid"></div>
    <p class="library-footer">Saved on this device.</p>`;
  const grid=dialog.querySelector('.library-grid'), search=dialog.querySelector('[type="search"]');
  const form=dialog.querySelector('form'), name=form.querySelector('input'), create=form.querySelector('.library-create-submit');
  const actions=dialog.querySelector('.library-actions'), newButton=dialog.querySelector('.library-new');
  const status=dialog.querySelector('.library-status');
  const removal=dialog.querySelector('.library-removal');
  const removalStatus=removal.querySelector('p'), undo=removal.querySelector('button');
  let items=[SAMPLE_NOTEBOOK], loading=true, opening=false, importing=false;
  let lastRemoved=null, changingListing=false;
  function render() {
    const visible=libraryItems(items,search.value);grid.replaceChildren();
    dialog.querySelector('.library-search').hidden=!items.some(item=>!item.sample && !item.hiddenFromLibrary) && !search.value;
    status.textContent=loading ? 'Loading notebooks…' : '';
    if(!visible.length && !loading){
      const empty=document.createElement('div');empty.className='library-empty';
      empty.textContent='No notebooks found. Try another name.';
      grid.append(empty);return;
    }
    for(const item of visible){
      const card=document.createElement('article');card.className='library-card';
      if(item.sample)card.classList.add('library-sample');
      const icon=document.createElement('div');icon.className='library-icon';icon.setAttribute('aria-hidden','true');
      icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M3 7h4M3 12h4M3 17h4M12 8h4M12 12h4"/></svg>';
      const copy=document.createElement('div');copy.className='library-card-copy';
      const heading=document.createElement('div');heading.className='library-card-heading';
      const title=document.createElement('h3');title.textContent=item.sample ? 'Example notebook' : item.title || 'Untitled notebook';
      heading.append(title);
      if(item.sample){const badge=document.createElement('span');badge.className='library-badge';badge.textContent='Free';heading.append(badge);}
      const detail=document.createElement('p');
      detail.textContent=item.sample ? 'See how videos, PDFs and notes come together.' : [item.imported ? 'Imported notebook' : '',item.updatedAt ? 'Updated '+new Date(item.updatedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}) : 'Ready for your notes'].filter(Boolean).join(' · ');
      copy.append(heading,detail);
      const button=document.createElement('button');button.className='library-open'+(item.sample ? ' library-explore' : '');button.textContent=item.sample ? 'Explore' : 'Open';
      button.setAttribute('aria-label',item.sample ? 'Explore example notebook' : 'Open '+(item.title || 'Untitled notebook'));
      if(item.sample)button.title='Try editing this free sample. It resets when reopened.';
      button.onclick=()=>open(item.id).catch(err=>status.textContent=err.message);
      card.append(icon,copy,button);
      if(!item.sample) {
        const remove=document.createElement('button');remove.className='library-remove';remove.type='button';
        remove.textContent='×';remove.title='Remove from library';
        remove.setAttribute('aria-label','Remove '+(item.title || 'Untitled notebook')+' from library');
        remove.onclick=()=>changeListing(item.id,true,remove);
        card.append(remove);
      }
      grid.append(card);
    }
  }
  async function changeListing(id, hidden, button) {
    if(changingListing)return;
    changingListing=true;
    button.disabled=true;
    try {
      const result=await chrome.runtime.sendMessage({type:'notebook-library-visibility',id,hidden});
      if(!result?.ok)throw Error(result?.error || 'Could not update the library.');
      items=items.map(item=>item.id===id ? {...item,hiddenFromLibrary:hidden} : item);
      lastRemoved=hidden ? id : null;
      render();
      removal.hidden=false;
      removalStatus.textContent=hidden ? 'Removed from the library. Your saved files are untouched.' : 'Restored to the library.';
      undo.hidden=!hidden;
      if(hidden) undo.focus();
      else search.focus();
    } catch(err) {
      status.textContent=err.message;
    } finally {
      changingListing=false;
      button.disabled=false;
    }
  }
  undo.onclick=()=>{if(lastRemoved) return changeListing(lastRemoved,false,undo);};
  async function reload(){
    loading=true;render();
    try{
      if(!globalThis.chrome?.runtime?.sendMessage){loading=false;render();return;}
      const result=await chrome.runtime.sendMessage({type:'notebook-list'});
      if(!result?.ok)throw Error(result?.error || 'Could not load notebooks');
      items=[SAMPLE_NOTEBOOK,...result.items];loading=false;render();
    }catch(err){loading=false;render();status.textContent=err.message;}
  }
  async function open(id){
    if(!id || opening)return;
    opening=true;status.textContent='Opening notebook…';
    try{
      if(id==='sample' && !globalThis.chrome?.runtime?.getURL){
        const url=new URL('./viewer.html?videoNotebook=sample',location.href);
        if(location.href!==url.href)window.open(url.href,'_blank','noopener');
        dialog.close();return;
      }
      const url=chrome.runtime.getURL('viewer/viewer.html')+'?videoNotebook='+id;
      const tabs=await chrome.tabs.query({url:chrome.runtime.getURL('viewer/viewer.html')+'*'});
      const found=tabs.find(t=>t.url?.split('#')[0]===url);
      if(found){await chrome.tabs.update(found.id,{active:true});await chrome.windows.update(found.windowId,{focused:true});}
      else await chrome.tabs.create({url,active:true});
      dialog.close();
    }finally{opening=false;}
  }
  newButton.onclick=async()=>{
    newButton.disabled=true;
    try{
      if(!await requireProjectPro('Shared notebooks'))return;
      form.hidden=false;actions.hidden=true;status.textContent='';name.focus();
    }finally{newButton.disabled=false;}
  };
  form.querySelector('.library-create-cancel').onclick=()=>{
    form.hidden=true;actions.hidden=false;name.value='';status.textContent='';newButton.focus();
  };
  form.addEventListener('submit',async event=>{
    event.preventDefault();create.disabled=true;
    try{
      if(!await requireProjectPro('Shared notebooks'))return;
      if(!name.value.trim()){status.textContent='Enter a name for your notebook.';name.focus();return;}
      const result=await chrome.runtime.sendMessage({type:'notebook-create',title:name.value});
      if(!result?.ok)throw Error(result?.error || 'Could not create notebook');
      await open(result.selected);
    }catch(err){status.textContent=err.message;}
    finally{create.disabled=false;}
  });
  const importInput=dialog.querySelector('.library-import-file'), importButton=dialog.querySelector('.library-import');
  // Let users choose a project before pitching the action that adds it to their library.
  importButton.onclick=()=>{if(!importing)importInput.click();};
  importInput.onchange=async()=>{
    const file=importInput.files[0];if(!file || importing)return;
    importing=true;importButton.disabled=true;status.textContent='Checking notebook…';
    try{
      if(!await requireProjectPro('Shared notebooks')){status.textContent='Explore the free example while you decide.';return;}
      const result=await importNotebookProject(file);
      await reload();status.textContent='Imported '+result.title+'. Your original file is unchanged.';
    }catch(err){status.textContent='Could not import notebook: '+err.message;}
    finally{importing=false;importButton.disabled=false;importInput.value='';}
  };
  search.addEventListener('input',render);
  dialog.querySelector('.settings-close').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();await reload();
}
