'use strict';
$('closeMap').onclick=()=>$('map').close();
$('locate').onclick=()=>{
 const r=current,links=rows.filter(q=>q.type==='Member'),c=r.center,parts=[];
 $('mapName').textContent=r.title;
 const accent='#ff8856';
 function segment(a,b,w,color,id){
   return '<line x1="'+a[0]+'" y1="'+(-a[1])+'" x2="'+b[0]+'" y2="'+(-b[1])+'" stroke="'+color+'" stroke-width="'+w+'" stroke-linecap="round" data-pick="'+id+'"/>'
 }
 for(const q of rows.filter(t=>t.part==='Wheel')){
   const [x,y]=q.center;
   parts.push('<rect x="'+(x-268)+'" y="'+(-y-105)+'" width="536" height="210" rx="45" fill="#192c3c" stroke="'+(q===r?accent:'#567184')+'" stroke-width="14" data-pick="'+q.id+'"/>')
 }
 for(const q of links)parts.push(segment(...q.ends,Math.max(14,q.diameter*.48),'#57798e',q.id));
 for(const q of rows.filter(t=>t.type==='Joint')){
   parts.push('<circle cx="'+q.center[0]+'" cy="'+(-q.center[1])+'" r="'+Math.max(20,q.radius)+'" fill="#9cc2cf" data-pick="'+q.id+'"/>')
 }
 for(const q of links.filter(q=>q===r||r.type==='Body'&&q.body===r.body))parts.push(segment(...q.ends,40,accent,q.id));
 if(c&&r.type!=='Member')parts.push('<g pointer-events="none"><circle cx="'+c[0]+'" cy="'+(-c[1])+'" r="100" stroke="'+accent+'" fill="#ff88562e" stroke-width="14"/><circle cx="'+c[0]+'" cy="'+(-c[1])+'" r="36" fill="'+accent+'"/></g>');
 $('plan').innerHTML=parts.join('');
 $('mapHint').textContent='Orange marks the selected location. Choose a rail, joint or wheel to open its results. '+(r.type==='Gear'?'Running gear markers use the nearest analysis hardpoint.':r.type==='Fixture'?'The marker shows the object’s vertex average.':'');
 $('map').showModal()
};
$('plan').onclick=e=>{
 const id=e.target.dataset.pick;if(id){$('map').close();location.hash=id}
};
