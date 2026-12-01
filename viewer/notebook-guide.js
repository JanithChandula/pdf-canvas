// Vector walkthroughs stay sharp in the example notebook and its PDF export.
export function drawVideoGuides({frame,text,rect,color,font,bold}) {
 const INK='#1e314a',BLUE='#315dd8',RED='#f04438',MUTED='#68788f';
 const line=(page,x1,y1,x2,y2,ink=BLUE,width=1.2)=>page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},color:color(ink),thickness:width});
 const arrow=(page,x1,y1,x2,y2,ink=BLUE)=>{
  line(page,x1,y1,x2,y2,ink,1.5);
  const angle=Math.atan2(y2-y1,x2-x1);
  for(const offset of [-.5,.5])line(page,x2,y2,x2-7*Math.cos(angle+offset),y2-7*Math.sin(angle+offset),ink,1.5);
 };
 const wrap=(page,value,x,y,width,size=11,ink=INK,weight=false)=>{
  // Leave room for standard-font substitution in other PDF readers.
  let row='',offset=0;
  for(const word of value.split(' ')){
   const next=row?row+' '+word:word;
   if(row && (weight?bold:font).widthOfTextAtSize(next,size)>width*.92){text(page,row,x,y-offset,size,ink,weight);offset+=size*1.4;row=word;}
   else row=next;
  }
  if(row)text(page,row,x,y-offset,size,ink,weight);
 };
 const numbered=(page,n,x,y)=>{
  page.drawCircle({x,y:y+3,size:10,color:color(BLUE)});
  text(page,String(n),x-3,y,10,'#ffffff',true);
 };
 const camera=(page,x,y,size=20)=>{
  page.drawSvgPath('M14.5 4h-5L7.5 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.5z',
   {x,y:y+size,scale:size/24,borderColor:color('#5ca8f7'),borderWidth:1.8});
  page.drawCircle({x:x+size/2,y:y+size*11/24,size:size/6,borderColor:color('#5ca8f7'),borderWidth:1.2});
 };
 const slides=(page,x,y,size=20)=>{
  page.drawSvgPath('M5 3h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M7 20h14V8 M7 12l3-4 4 5',
   {x,y:y+size,scale:size/24,borderColor:color('#5ca8f7'),borderWidth:1.8});
 };
 const play=(page,x,y,size,ink='#ffffff')=>page.drawSvgPath('M0 0L0 10L8 5Z',{x,y:y+size,scale:size/10,color:color(ink)});
 const tinyButton=(page,label,x,y,w,primary=false)=>{
  rect(page,x,y,w,24,primary?BLUE:'#f0f4fa',primary?BLUE:'#cbd8eb');
  const face=primary?bold:font,size=Math.min(8.5,(w-20)/face.widthOfTextAtSize(label,1));
  text(page,label,x+(w-face.widthOfTextAtSize(label,size))/2,y+8,size,primary?'#ffffff':INK,primary);
 };
 const cards=(page,items)=>items.forEach(([title,body],i)=>{
  const x=36+i*222;rect(page,x,105,204,91,'#f5f8fd','#dce4ef');
  numbered(page,i+1,x+19,174);text(page,title,x+36,175,12,INK,true);
  wrap(page,body,x+14,151,176,10.5);
 });
 const row=(page,n,title,body,y)=>{
  numbered(page,n,48,y);text(page,title,70,y,12,INK,true);
  wrap(page,body,70,y-18,600,11);
 };

 const capture=frame(1,'Capture a YouTube moment','Find SidePDF in the bottom-right playback controls.','YOUTUBE CAPTURE GUIDE');
 // A simplified watch page with the real SidePDF icon order ahead of CC/settings.
 rect(capture,36,396,648,24,'#f3f5f8','#dce4ef');
 rect(capture,49,402,22,13,RED);play(capture,57,405,7);
 text(capture,'YouTube',78,404,11,INK,true);
 rect(capture,250,402,215,12,'#ffffff','#dce4ef');
 rect(capture,36,258,648,138,'#142c49');
 text(capture,'A short lesson on better notes',58,365,19,'#ffffff',true);
 text(capture,'Pause at the moment you want to remember.',58,340,12,'#c4d4ea');
 rect(capture,48,294,624,3,'#6b788b');rect(capture,48,294,172,3,RED);
 play(capture,53,269,11);text(capture,'2:14 / 8:30',80,269,10,'#ffffff');
 camera(capture,484,264,23);slides(capture,526,264,23);
 text(capture,'CC',574,270,11,'#ffffff',true);
 capture.drawCircle({x:618,y:275,size:6,borderColor:color('#ffffff'),borderWidth:1.2});
 capture.drawCircle({x:618,y:275,size:2,borderColor:color('#ffffff'),borderWidth:1});
 for(const [dx,dy] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
  line(capture,655+dx*8,275+dy*7,655+dx*3,275+dy*7,'#ffffff');
  line(capture,655+dx*8,275+dy*7,655+dx*8,275+dy*2,'#ffffff');
 }
 for(const x of [495.5,537.5])capture.drawCircle({x,y:275,size:17,borderColor:color('#5ca8f7'),borderWidth:1.3});
 rect(capture,36,211,312,26,'#eef4ff');rect(capture,372,211,312,26,'#f5efff');
 numbered(capture,1,54,220);text(capture,'Camera: capture one moment',72,220,11,INK,true);
 numbered(capture,2,390,220);text(capture,'Slides: scan the lesson',408,220,11,INK,true);
 line(capture,495,258,495,248);line(capture,495,248,192,248);arrow(capture,192,248,192,237);
 line(capture,538,258,538,237);
 cards(capture,[
  ['Open a lesson','Move over the video to show its controls. Keep the whole player visible.'],
  ['Click the camera','Choose an existing notebook or create one. The frame becomes a page.'],
  ['Keep watching','Capture again to append pages. Each capture keeps its source timestamp.'],
 ]);
 text(capture,'Right-click the camera to choose or open a notebook. Capturing requires SidePDF Pro.',36,87,9,MUTED);
 text(capture,'MY CAPTURE PLAN / CLICK THE NOTE TO EDIT',36,69,9,BLUE,true);

 const scan=frame(2,'Turn a lesson into study pages','Use the slides icon when you want more than one screenshot.','SLIDE SCANNING GUIDE');
 rect(scan,36,267,288,148,'#f7faff','#cbd8eb');
 text(scan,'Video to slide PDF',52,389,16,INK,true);
 text(scan,'Sample every',52,360,11);rect(scan,133,350,37,24,'#ffffff','#cbd8eb');
 text(scan,'5',147,358,12,INK,true);text(scan,'seconds',180,358,11);
 wrap(scan,'Keep the video visible and this tab active during the scan.',52,332,250,10,MUTED);
 tinyButton(scan,'Scan video',52,279,100,true);tinyButton(scan,'Cancel',162,279,67);
 arrow(scan,330,340,348,340);
 rect(scan,354,267,330,148,'#ffffff','#cbd8eb');
 text(scan,'Choose the slides to keep',367,393,14,INK,true);
 for(let i=0;i<3;i++){
  const x=367+i*103;rect(scan,x,324,95,53,i===1?'#27415f':'#eef4ff',BLUE);
  text(scan,['Key idea','Example','Summary'][i],x+8,348,10,i===1?'#ffffff':INK,true);
  rect(scan,x+4,328,9,9,BLUE);line(scan,x+6,332,x+8,330,'#ffffff',1);line(scan,x+8,330,x+11,335,'#ffffff',1);
  text(scan,['0:00','0:30','1:00'][i],x+20,329,8,i===1?'#ffffff':BLUE);
 }
 tinyButton(scan,'Open in SidePDF for editing',367,281,106,true);
 tinyButton(scan,'Add to existing notebook',479,281,112);
 tinyButton(scan,'Save PDF',597,281,74);
 row(scan,1,'Click the slides icon','Choose a sampling interval, then select Scan video.',234);
 row(scan,2,'Review the results','Untick frames you do not want. Each selected slide becomes one page.',180);
 row(scan,3,'Choose where the slides go','Open in SidePDF for editing, add to an existing notebook, or save a PDF copy.',126);
 text(scan,'Brief slides may be missed and animations can add frames. Review before keeping them.',36,87,9,MUTED);
 text(scan,'MY SLIDE SELECTION / CLICK THE NOTE TO EDIT',36,69,9,BLUE,true);

 const annotate=frame(3,'Make the capture your own','Add space for your thinking, then write beside the captured frame.','NOTEBOOK EDITING GUIDE');
 rect(annotate,36,190,648,226,'#ffffff','#cbd8eb');
 rect(annotate,36,393,648,23,'#173d48');
 text(annotate,'SidePDF',48,400,10,'#ffffff',true);
 text(annotate,'Pen   Arrow   Highlighter   Text',130,400,9,'#ffffff');
 text(annotate,'Save',644,400,9,'#ffffff',true);
 rect(annotate,50,237,398,142,'#142c49');
 text(annotate,'A better way to review',68,350,16,'#ffffff',true);
 for(const [i,label] of ['Watch','Recall','Review'].entries()){
  rect(annotate,68+i*120,271,108,54,i===1?BLUE:'#27415f');
  text(annotate,label,80+i*120,294,13,'#ffffff',true);
 }
 rect(annotate,42,376,40,13,'#52667f');text(annotate,'+   -',51,380,9,'#ffffff',true);
 line(annotate,466,203,466,380,'#cbd8eb',.7);
 text(annotate,'My explanation',485,357,12,INK,true);
 text(annotate,'The idea in my words.',485,335,11,BLUE);
 for(const y of [320,299,278,257,236])line(annotate,481,y,668,y,'#e2e9f3',.6);
 arrow(annotate,499,330,431,311,RED);
 text(annotate,'2:14',50,213,11,BLUE);line(annotate,50,211,71,211,BLUE,.7);
 rect(annotate,347,184,26,13,'#52667f');text(annotate,'+',357,188,9,'#ffffff',true);
 text(annotate,'In your own notebook, click a timestamp to return to the source video.',82,213,9,MUTED);
 // Three concise actions, with room below for a genuinely editable practice note.
 for(const [i,[title,body]] of [
  ['Add space','Use + at a page edge to widen a notes margin.'],
  ['Explain the idea','Use Text, Pen, Arrow or Highlighter to make it yours.'],
  ['Save your work','Save a PDF, or keep an editable .sidepdf project with Pro.'],
 ].entries()){
  const x=36+i*222;numbered(annotate,i+1,x+11,157);text(annotate,title,x+29,158,11,INK,true);
  wrap(annotate,body,x,135,204,10.5);
 }
 text(annotate,'TRY IT BELOW / THIS NOTE IS EDITABLE',36,76,9,BLUE,true);
}
