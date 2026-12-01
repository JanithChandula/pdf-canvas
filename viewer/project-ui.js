import { PRO_PITCHES, proUpgradeUrl, proFeatureKey } from './pro-promotion.js';

export async function openProSample() {
  const result=await chrome.runtime.sendMessage({type:'notebook-sample-open'});
  if(!result?.ok)throw Error(result?.error || 'Could not open the sample notebook.');
}

export function showProPitch(feature = 'Editable projects') {
  const existing=document.querySelector('.pro-pitch');
  if(existing){existing.querySelector('.settings-upgrade').focus();return;}
  const pitch=PRO_PITCHES[proFeatureKey(feature)];
  const illustration=pitch.illustration || 'notebook-pro-hero-centered-arrow.png';
  const title=pitch.title
    .replace(/\bYouTube\b/g,'<span class="pro-pitch-youtube">YouTube</span>')
    .replace(/\bUdemy\b/g,'<span class="pro-pitch-udemy">Udemy</span>');
  const dialog=document.createElement('dialog');dialog.className='sidepdf-settings pro-pitch';
  dialog.setAttribute('aria-labelledby','project-pro-title');
  dialog.innerHTML=`<button class="settings-close" aria-label="Close upgrade details">×</button>
    <p class="pro-pitch-eyebrow">${pitch.name} <span aria-hidden="true">/</span> SidePDF Pro</p>
    <div class="pro-pitch-hero"><div class="pro-pitch-intro"><h2 id="project-pro-title">${title}</h2><p class="pro-pitch-description">${pitch.description}</p></div><img class="pro-pitch-art" src="./assets/${illustration}" alt="" width="280" height="280"></div>
    <ul class="pro-pitch-benefits">${pitch.benefits.map(value=>`<li>${value}</li>`).join('')}</ul>
    <p class="pro-pitch-extras">${pitch.extra}</p>
    <div class="settings-actions"><a class="settings-upgrade pro-pitch-upgrade" href="${proUpgradeUrl(feature,'feature_pitch')}" target="_blank" rel="noopener noreferrer">Upgrade to Pro <span aria-hidden="true">↗</span></a><button class="settings-ok pro-pitch-dismiss">Not now</button></div>`;
  dialog.querySelector('.settings-close').onclick=()=>dialog.close();
  dialog.querySelector('.pro-pitch-dismiss').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
}

export async function requireProjectPro(feature = 'Editable projects') {
  if(feature==='Toolbar themes')return true;
  let state;
  try { state = await chrome.runtime.sendMessage({type:'video-settings-get'}); } catch { /* Fail closed when access cannot be checked. */ }
  const key=proFeatureKey(feature);
  if (state?.pro && (['favoriteColors','favoriteSizes'].includes(key) || state.features?.[key])) return true;
  if (state?.pro) {
    alert('Enable ' + PRO_PITCHES[key].name + ' in Settings first.');
    return false;
  }
  showProPitch(feature);
  return false;
}

export function showDocumentRequired(feature) {
  const existing=document.querySelector('.document-required');
  if(existing){existing.querySelector('.document-open').focus();return;}
  const dialog=document.createElement('dialog');
  dialog.className='sidepdf-settings document-required';
  dialog.setAttribute('aria-labelledby','document-required-title');
  dialog.innerHTML='<button type="button" class="settings-close document-dismiss" aria-label="Close dialog">×</button><h2 id="document-required-title">Open a PDF first</h2><p></p><div class="settings-actions"><button class="settings-ok document-open" autofocus>Open PDF</button></div>';
  dialog.querySelector('p').textContent=feature==='Page layouts'
    ? 'Open a PDF to choose a layout and apply it to your pages.'
    : feature==='Editable projects'
      ? 'Open a PDF or an existing SidePDF project before saving an editable project.'
      : feature==='Saving'
        ? 'Open a PDF or an existing SidePDF project before saving your work.'
        : 'Open a PDF or an existing SidePDF project to start editing and annotating.';
  dialog.querySelector('.document-open').onclick=()=>{
    dialog.close();
    document.getElementById('btn-open').click();
  };
  if(feature==='Editable projects'){
    const sample=document.createElement('button');sample.className='settings-ok';sample.textContent='Explore editable sample';
    sample.onclick=async()=>{try{await openProSample();dialog.close();}catch(err){dialog.querySelector('p').textContent=err.message;}};
    dialog.querySelector('.settings-actions').append(sample);
  }
  dialog.querySelector('.document-dismiss').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
}
