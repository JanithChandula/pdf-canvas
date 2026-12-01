// Shared label defaults and sizing keep editable links and PDF exports readable.
export function linkText(record) {
  return (typeof record.label==='string' && record.label.trim() ? record.label.trim() : record.url).replace(/[\r\n\t]/g,' ');
}

export function linkTextMetrics(width,height) {
  const padding=Math.min(2,width/8,height/8);
  const size=Math.min(12,(height-2*padding)/1.2);
  return {padding,size,maxWidth:Math.max(0,width-2*padding),baseline:height/2+size*.3};
}

export function fitLinkText(text,maxWidth,measure,ellipsis='…') {
  if(measure(text)<=maxWidth)return text;
  if(measure(ellipsis)>maxWidth)return '';
  const chars=Array.from(text);let low=0,high=chars.length;
  while(low<high){const mid=Math.ceil((low+high)/2);if(measure(chars.slice(0,mid).join('')+ellipsis)<=maxWidth)low=mid;else high=mid-1;}
  return chars.slice(0,low).join('')+ellipsis;
}

export function linkTextHitRect(rect,rotation,textWidth) {
  const [x1,y1,x2,y2]=rect;
  const width=rotation%180?y2-y1:x2-x1,height=rotation%180?x2-x1:y2-y1;
  const {padding,size,maxWidth}=linkTextMetrics(width,height);
  const length=Math.min(maxWidth,textWidth);
  if(!(length>0))return null;
  const origin=({0:[x1,y2],90:[x1,y1],180:[x2,y1],270:[x2,y2]})[rotation];
  const [dx,dy]=({0:[0,-1],90:[1,0],180:[0,1],270:[-1,0]})[rotation],rx=-dy,ry=dx;
  const top=(height-size*1.2)/2,bottom=top+size*1.2;
  const points=[[padding,top],[padding+length,top],[padding,bottom],[padding+length,bottom]]
    .map(([right,down])=>[origin[0]+rx*right+dx*down,origin[1]+ry*right+dy*down]);
  return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
}
