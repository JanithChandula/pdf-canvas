import '../video/upgrade-attribution.js';
// Keep feature messaging and advertised subscription prices in one place.
// Checkout remains the authority for price, currency and applicable taxes.
export const PRO_PRICING_URL='https://jotlayer.com/sidepdf/pricing';
const TRACKED_FEATURES={sharedNotebooks:'notebook_library',videoNotes:'video_notes',editableProjects:'editable_projects',pageLayouts:'page_layouts',favoriteColors:'favourite_colours',favoriteSizes:'favourite_sizes'};
export function proUpgradeUrl(feature='general',placement='toolbar') {
 const key=feature==='general'?'general':TRACKED_FEATURES[proFeatureKey(feature)];
 return globalThis.sidePDFUpgrade.pricingUrl(key,placement);
}
export const PRO_FEATURES=[
 ['Notebook Library','Bring videos, PDF pages and your notes into one organised workspace.'],
 ['Video Notes','Capture video moments into pages you can annotate.'],
 ['Editable Projects','Keep text, images and drawings editable after PDF export.'],
 ['Reusable Layouts','Use Cornell, lined and graph layouts, or save your own.'],
];
export const PRO_PITCHES={
 sharedNotebooks:{
  name:'Notebook library',title:'Create an editable PDF notebook like this from a YouTube video or Udemy course',
  description:'One home for every course, project and idea in your Notebook library.',
  benefits:['Collect videos, PDF pages and your notes in one notebook.','Find any course or topic in your library.','Import .sidepdf notebooks and keep building on your work.'],
  extra:'Also included: video capture and slide scanning, editable project export, and reusable page layouts.',
 },
 videoNotes:{
  name:'Video Notes',title:'Turn this video into your own notebook',
  description:'Keep the moments that matter, with room to explain them in your own words.',
  benefits:['Capture video screenshots or scan distinct slides into pages.','Add notes, drawings and highlights beside each capture.','Collect videos and PDFs by topic in your Notebook library.'],
  extra:'Also included: editable project export and reusable Cornell, lined and graph layouts.',
 },
 editableProjects:{
  name:'Editable projects',title:'Keep building on these notes',
  description:'Save a .sidepdf project to reopen your work with every layer still editable.',
  benefits:['Move screenshots, revise typed notes and change drawings after reopening.','Keep the source PDF, annotations and images together in one portable file.','Export a PDF to share, then return to your editable original.'],
  extra:'Also included: Notebook library, video capture and slide scanning, and reusable page layouts.',
 },
 pageLayouts:{
  illustration:'page-layouts-pro-hero.png',
  name:'Page layouts',title:'Make this layout yours',
  description:'Use the layout you just explored on your own pages.',
  benefits:['Apply Cornell, lined or graph guides to selected pages.','Adjust spacing, colour and margins to suit the way you study.','Save custom templates and reuse them across your notes.'],
  extra:'Also included: Notebook library, video capture and slide scanning, and editable project export.',
 },
 favoriteColors:{
  illustration:'drawing-favourites-pro-hero.png',
  name:'Favourite colours',title:'Keep every favourite colour at hand',
  description:'Free includes red, blue, green and one custom favourite. Upgrade to Pro to save unlimited favourite colours in your toolbar.',
  benefits:['Save every custom colour you use, with no favourite limit.','Switch between your saved colours in one click.','Keep your palette available across the pen, arrow, box and text tools.'],
  extra:'Also included: unlimited favourite sizes, Notebook library, video capture and slide scanning, editable projects, and reusable page layouts.',
 },
 favoriteSizes:{
  illustration:'drawing-favourites-pro-hero.png',
  name:'Favourite sizes',title:'Save every size you draw with',
  description:'Free includes the basic sizes and one custom favourite per drawing tool. Upgrade to Pro to save unlimited favourite sizes.',
  benefits:['Keep every favourite pen, arrow and box size in your toolbar.','Switch sizes in one click without adjusting the slider.','Save separate size favourites for each drawing tool.'],
  extra:'Also included: unlimited favourite colours, Notebook library, video capture and slide scanning, editable projects, and reusable page layouts.',
 },
};
export function proFeatureKey(feature){
 return ({'Shared notebooks':'sharedNotebooks','Notebook library':'sharedNotebooks','Page layouts':'pageLayouts','Video Notes':'videoNotes','Editable projects':'editableProjects','Favourite colours':'favoriteColors','Favourite sizes':'favoriteSizes'})[feature] || (PRO_PITCHES[feature]?feature:'editableProjects');
}
export const PRO_PLANS=[['Monthly','US$0.99','per month'],['Yearly','US$9.99','billed yearly'],['Lifetime','US$29.99','one-time purchase']];
export const PRO_TOUR_BODY=PRO_FEATURES.map(([name,description])=>name+': '+description).join('\n\n');
