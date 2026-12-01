import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import '../video/video-sites.js';
const policy=globalThis.sidePDFVideoSites;

test('capture is limited to supported course platforms and video hosts, including their subdomains',()=>{
 for(const url of ['https://www.youtube.com/watch?v=abc','https://www.udemy.com/course/test/learn/lecture/123','https://company.udemy.com/lecture','https://www.coursera.org/learn/course','https://learning.edx.org/course','https://www.linkedin.com/learning/course/video','https://vimeo.com/123','https://university.panopto.com/Panopto/Pages/Viewer.aspx','https://player.vimeo.com/video/123','https://ocw.mit.edu/courses/'])assert.equal(policy.supportsPage(url),true,url);
 for(const url of ['https://www.opera.com/download/thanks','https://example.com/','https://www.linkedin.com/feed/','https://youtube.com.attacker.test/watch?v=abc','https://notudemy.com/','https://udemy.com.example.com/','https://www.linkedin.com/learning-fake/video','file:///tmp/video.html'])assert.equal(policy.supportsPage(url),false,url);
});
function video(width,height,extra={}){return {videoWidth:1280,videoHeight:720,getBoundingClientRect:()=>({width,height}),closest:()=>null,...extra};}
test('small, decorative and preview videos cannot show capture controls',()=>{
 for(const [w,h] of [[180,100],[320,180],[399,225],[400,224]])assert.equal(policy.eligibleVideo(video(w,h)),false);
 assert.equal(policy.eligibleVideo(video(400,225)),true);assert.equal(policy.eligibleVideo(video(800,450)),true);
 assert.equal(policy.eligibleVideo(video(800,450,{loop:true,muted:true,controls:false})),false);
 assert.equal(policy.eligibleVideo(video(800,450,{loop:true,defaultMuted:true,controls:false})),false);
 assert.equal(policy.eligibleVideo(video(800,450,{muted:true,loop:false})),true);
 assert.equal(policy.eligibleVideo(video(800,450,{closest:()=>({})})),false);
 assert.equal(policy.eligibleVideo(video(800,450,{videoWidth:0})),false);
});
test('manifest injection matches the same supported-site list and loads the policy before controls',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../manifest.json',import.meta.url),'utf8'));
 const content=manifest.content_scripts.find(entry=>entry.js.includes('video/capture.js'));
 assert.deepEqual(content.matches,policy.matches);assert(!content.matches.includes('http://*/*'));assert(!content.matches.includes('https://*/*'));
 assert(content.js.indexOf('video/video-sites.js')<content.js.indexOf('video/capture.js'));
});
