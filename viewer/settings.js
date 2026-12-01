import { openNotebookManager } from './notebook-manager.js';
import { proUpgradeUrl } from './pro-promotion.js';
import { openProSample } from './project-ui.js';
const FEATURES = [
  ['toolbarThemes','Toolbar Themes','Custom colours, patterns and seasonal themes for your toolbar and buttons.'],
  ['videoNotes','Video Notes','Capture video moments or scan slides into pages you can annotate.'],
  ['editableProjects','Editable Projects','Save .sidepdf projects and keep notes, images and drawings editable.'],
  ['pageLayouts','Reusable Page Layouts','Use Cornell, lined and graph layouts, or save your own templates.'],
  ['sharedNotebooks','Notebook Library','Keep videos, PDFs and notes together. Explore a sample or import .sidepdf notebooks.'],
];
export function initSettings() {
  const project = document.getElementById('btn-project');
  const shared = document.getElementById('btn-notebooks');
  const layouts=document.getElementById('btn-layouts');
  const upgrade=document.getElementById('btn-upgrade');
  upgrade.href=proUpgradeUrl('general','toolbar');
  const themes=document.getElementById('btn-themes');
  const proControls = [[project,'editableProjects'],[shared,'sharedNotebooks'],[layouts,'pageLayouts']];
  function paintControls(state) {
    const pro=!!state?.pro;
    upgrade.hidden=pro;
    themes.hidden=state?.features?.toolbarThemes===false;themes.classList.remove('pro-locked');
    for(const [button,feature] of proControls){
      button.hidden=pro && !state.features?.[feature];
      button.classList.toggle('pro-locked',!pro);
      if(!pro)button.title=feature==='sharedNotebooks'?'Explore Notebook library':feature==='pageLayouts'?'Explore page layouts':'Save an editable project · Pro';
    }
  }
  paintControls(null);
  async function refreshControls() {
    try { paintControls(await chrome.runtime.sendMessage({type:'video-settings-get'})); }
    catch { paintControls(null); }
  }
  shared.onclick = openNotebookManager;
  void refreshControls();
  const timer=setInterval(refreshControls,3000);
  window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
  document.getElementById('btn-settings').addEventListener('click', async () => {
    if(document.querySelector('.sidepdf-settings[open]'))return;
    const box=document.createElement('dialog'); box.className='sidepdf-settings settings-panel';
    box.setAttribute('aria-labelledby','sidepdf-settings-title');
    box.innerHTML=`<div class="settings-heading"><h2 id="sidepdf-settings-title">Settings</h2><button class="settings-close" aria-label="Close settings">×</button></div><div class="settings-account-slot"></div>
      <div class="settings-features" role="group" aria-label="Extension features">${FEATURES.map(([id,title,description])=>`<div class="settings-feature"><span><strong>${title} <small>${id==='toolbarThemes'?'FREE':'PRO'}</small></strong><p>${description}</p></span><div class="settings-feature-actions">${id==='toolbarThemes'?'':`<button class="settings-ok settings-explore" data-explore="${id}" aria-label="Explore ${title}" hidden>Explore</button>`}<input data-feature="${id}" type="checkbox" role="switch" aria-label="Enable ${title}" disabled></div></div>`).join('')}</div>
      <div class="settings-footer"><label class="settings-testing" hidden><input type="checkbox"> Enable Pro for local testing</label>
      <p class="settings-status" role="status">Checking access…</p><a class="settings-upgrade" href="${proUpgradeUrl('general','settings')}" target="_blank" rel="noopener noreferrer" hidden>View Pro Plans</a></div>`;
    const status=box.querySelector('.settings-status');
    const toggles=[...box.querySelectorAll('input[data-feature]')];
    async function explore(feature){
      if(feature==='sharedNotebooks'){box.close();await openNotebookManager();}
      else if(feature==='pageLayouts'){box.close();layouts.click();}
      else {await openProSample();box.close();}
    }
    box.querySelectorAll('[data-explore]').forEach(button=>button.onclick=async()=>{try{await explore(button.dataset.explore);}catch(err){status.textContent=err.message;}});
    const testingRow=box.querySelector('.settings-testing'), testingToggle=testingRow.querySelector('input');
    box.querySelector('.settings-close').onclick=()=>box.close();
    box.addEventListener('keydown',e=>e.stopPropagation());
    box.addEventListener('close',()=>box.remove(),{once:true});
    document.body.append(box);box.showModal();
    document.dispatchEvent(new CustomEvent('sidepdf-settings-opened',{detail:box}));
    const paint=state=>{
      testingRow.hidden=!state?.testingAvailable;
      testingRow.style.display=state?.testingAvailable?'flex':'none';
      testingToggle.checked=!!state?.testing;testingToggle.disabled=!state?.ok;
      toggles.forEach(toggle=>{toggle.checked=!!state?.features?.[toggle.dataset.feature];toggle.disabled=!state?.ok;toggle.hidden=!!state?.ok && !state?.pro && toggle.dataset.feature!=='toolbarThemes';});
      box.querySelectorAll('[data-explore]').forEach(button=>button.hidden=!state?.ok || !!state.pro);
      box.querySelector('.settings-upgrade').hidden=!!state?.pro;
      status.textContent=!state?.ok ? 'Could not load settings. Close and try again.' : state.pro ? 'SidePDF Pro · Your preferences are saved automatically.' : '';
    };
    try{paint(await chrome.runtime.sendMessage({type:'video-settings-get'}));}catch{paint(null);}
    testingToggle.addEventListener('change',async()=>{
      testingToggle.disabled=true;
      try {
        paint(await chrome.runtime.sendMessage({type:'video-testing-set',enabled:testingToggle.checked}));
        await refreshControls();document.dispatchEvent(new Event('sidepdf-pro-settings-changed'));
      } catch { paint(null); }
    });
    for(const toggle of toggles) toggle.addEventListener('change',async()=>{
      const enabled=toggle.checked;
      toggles.forEach(t=>t.disabled=true);
      try{
        const result=await chrome.runtime.sendMessage({type:'video-settings-set',feature:toggle.dataset.feature,enabled});
        paint(result);await refreshControls();document.dispatchEvent(new Event('sidepdf-pro-settings-changed'));
        if(result?.requiresPro)await explore(toggle.dataset.feature);
      }catch{paint(null);}
    });
  });
}
