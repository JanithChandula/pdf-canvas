import {buildSlidesPdf} from './slide-export.js';
self.onmessage=async({data})=>{
 try {
  const bytes=await buildSlidesPdf(data.captures,data.title,(done,total)=>self.postMessage({progress:done/total}));
  self.postMessage({bytes},[bytes.buffer]);
 }catch(error){self.postMessage({error:error.message});}
};
