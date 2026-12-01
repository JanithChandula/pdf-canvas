// Stable source-page numbers survive insertions, removals, drafts and projects.
export function pageOrder(proxies,doc) {
 const removed=new Set(doc?.removedPages||[]),inserts=doc?.inserts||[],out=[];
 const emit=after=>{for(const blank of inserts)if(blank.after===after)out.push({blank});};
 emit(0);
 for(const page of proxies){if(!removed.has(page.pageNumber))out.push({page});emit(page.pageNumber);}
 return out;
}
export function initialDocumentMode(source) {return source==='disk'?'view':'edit';}
export function removeSourcePages(pdf,removedPages=[],blankCount=0) {
 const count=pdf.getPageCount();
 if(!Array.isArray(removedPages) || removedPages.some(n=>!Number.isSafeInteger(n)||n<1||n>count))throw Error('Invalid deleted page list.');
 const removed=[...new Set(removedPages)].sort((a,b)=>b-a);
 if(count-removed.length+blankCount<1)throw Error('A PDF must contain at least one page.');
 for(const num of removed)pdf.removePage(num-1);
}
