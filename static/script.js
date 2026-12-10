'use strict';
const $ = id => document.getElementById(id);
const canvas = $('cropCanvas'), ctx = canvas.getContext('2d');
const ratios = {'35x45':35/45,'2x2':1,'25x35':25/35};
let bitmap=null, box=null, drag=null, uploadUrl=null, outputUrl=null, beforeUrl=null, version=0, busy=false;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function step(n){
  document.querySelectorAll('[data-step]').forEach(el=>el.hidden=Number(el.dataset.step)!==n);
  document.querySelectorAll('.steps span').forEach((el,i)=>{
    el.classList.toggle('active',i+1===n); el.classList.toggle('done',i+1<n);
    if(i+1===n)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
  });
  window.scrollTo({top:0,behavior:'auto'});
}
function clearOutput(){
  if(beforeUrl)URL.revokeObjectURL(beforeUrl);
  beforeUrl=null;$('beforeResult').removeAttribute('src');$('beforeResult').hidden=true;
  if(outputUrl)URL.revokeObjectURL(outputUrl);
  outputUrl=null; $('result').removeAttribute('src'); $('result').hidden=true;
  $('download').removeAttribute('href');
}
function clearUpload(){
  if(bitmap)bitmap.close();
  bitmap=null;box=null;drag=null;
  if(uploadUrl)URL.revokeObjectURL(uploadUrl);
  uploadUrl=null;$('uploadPreview').removeAttribute('src');$('uploadPreview').hidden=true;
  $('uploadNext').disabled=true;clearOutput();
}
function resetBox(){
  if(!bitmap)return;
  const ratio=ratios[$('size').value],w=Math.min(canvas.width*.82,canvas.height*.82*ratio),h=w/ratio;
  box={x:(canvas.width-w)/2,y:(canvas.height-h)/2,w,h};draw();
}
function draw(){
  if(!bitmap||!box)return;
  const {width:w,height:h}=canvas;
  ctx.clearRect(0,0,w,h);ctx.drawImage(bitmap,0,0,w,h);
  ctx.fillStyle='rgba(7,20,40,.55)';
  ctx.fillRect(0,0,w,box.y);ctx.fillRect(0,box.y,box.x,box.h);
  ctx.fillRect(box.x+box.w,box.y,w-box.x-box.w,box.h);
  ctx.fillRect(0,box.y+box.h,w,h-box.y-box.h);
  ctx.strokeStyle='white';ctx.lineWidth=3;ctx.strokeRect(box.x,box.y,box.w,box.h);
  ctx.fillStyle='#267cf6';
  const handle=Math.max(12,canvas.width*.035);
  ctx.fillRect(box.x+box.w-handle,box.y+box.h-handle,handle,handle);
}
function pointer(e){
  const r=canvas.getBoundingClientRect();
  return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};
}
function resize(b,w){
  const ratio=ratios[$('size').value],maxW=Math.min(canvas.width-b.x,(canvas.height-b.y)*ratio);
  box.w=clamp(w,Math.min(40,maxW),maxW);box.h=box.w/ratio;
}
canvas.addEventListener('pointerdown',e=>{
  if(!box||drag)return;
  const p=pointer(e),b=box;
  const handle=Math.max(30,canvas.width*.07);
  const corner=Math.hypot(p.x-b.x-b.w,p.y-b.y-b.h)<handle;
  if(!corner&&!(p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h))return;
  drag={p,b:{...b},corner,id:e.pointerId};canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const p=pointer(e),b=drag.b,dx=p.x-drag.p.x,dy=p.y-drag.p.y;
  if(drag.corner)resize(b,b.w+(dx+dy*ratios[$('size').value])/2);
  else{box.x=clamp(b.x+dx,0,canvas.width-b.w);box.y=clamp(b.y+dy,0,canvas.height-b.h);}
  draw();
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])
  canvas.addEventListener(type,e=>{if(drag?.id===e.pointerId)drag=null;});
canvas.addEventListener('keydown',e=>{
  if(!box)return;
  const delta=e.shiftKey?20:5;
  if(e.key==='ArrowLeft')box.x=clamp(box.x-delta,0,canvas.width-box.w);
  else if(e.key==='ArrowRight')box.x=clamp(box.x+delta,0,canvas.width-box.w);
  else if(e.key==='ArrowUp')box.y=clamp(box.y-delta,0,canvas.height-box.h);
  else if(e.key==='ArrowDown')box.y=clamp(box.y+delta,0,canvas.height-box.h);
  else if(e.key==='+'||e.key==='=')resize(box,box.w+delta);
  else if(e.key==='-')resize(box,box.w-delta);
  else return;
  e.preventDefault();draw();
});
async function loadFile(file){
  if(!file||busy)return;
  const current=++version;clearUpload();$('autoStatus').textContent='';$('retryAuto').hidden=true;
  $('fileName').textContent='Opening photo…';
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){
    $('fileName').textContent='Choose a JPG, PNG or WEBP image up to 12 MB.';return;
  }
  try{
    const next=await createImageBitmap(file,{imageOrientation:'from-image'});
    if(current!==version){next.close();return;}
    if(next.width*next.height>25000000){next.close();throw Error('Choose an image under 25 megapixels.');}
    bitmap=next;
    const scale=Math.min(1,900/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    resetBox();uploadUrl=URL.createObjectURL(file);
    $('uploadPreview').src=uploadUrl;$('uploadPreview').hidden=false;
    $('fileName').textContent=file.name;$('uploadNext').disabled=false;
    await generatePhoto(true);
  }catch(err){if(current===version){clearUpload();$('fileName').textContent=err.message||'Could not open photo.';}}
}
$('photoInput').addEventListener('change',e=>loadFile(e.target.files[0]));
for(const type of ['dragenter','dragover'])$('dropzone').addEventListener(type,e=>{e.preventDefault();$('dropzone').classList.add('dragging');});
for(const type of ['dragleave','drop'])$('dropzone').addEventListener(type,e=>{e.preventDefault();$('dropzone').classList.remove('dragging');if(type==='drop'){ $('photoInput').value='';loadFile(e.dataTransfer.files[0]); }});
$('uploadNext').addEventListener('click',()=>{if(bitmap)step(2);});
$('cropNext').addEventListener('click',()=>{if(box)step(3);});
$('backgroundNext').addEventListener('click',()=>step(4));
document.querySelectorAll('[data-back]').forEach(el=>el.addEventListener('click',()=>{if(!busy){clearOutput();step(Number(el.dataset.back));}}));
$('size').addEventListener('change',resetBox);
$('resetCrop').addEventListener('click',resetBox);
for(const id of ['smooth','brightness','beauty'])$(id).addEventListener('input',()=>{$(id+'Value').textContent=$(id).value+'%';});
async function generatePhoto(automatic=false){
  if(!bitmap||!box||busy)return;
  busy=true;clearOutput();
  const button=$('generate'),backs=document.querySelectorAll('[data-back]');
  const status=automatic?$('autoStatus'):$('processStatus');
  $('photoInput').disabled=true;$('uploadNext').disabled=true;$('retryAuto').hidden=true;
  button.disabled=true;backs.forEach(el=>el.disabled=true);
  status.textContent='AI is preparing your portrait: framing, background and lighting. First request may take longer…';
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),150000);
  try{
    const sx=bitmap.width/canvas.width,sy=bitmap.height/canvas.height;
    const w=automatic?bitmap.width:box.w*sx,h=automatic?bitmap.height:box.h*sy,scale=Math.min(1,1600/Math.max(w,h));
    const cropped=document.createElement('canvas');
    cropped.width=Math.max(1,Math.round(w*scale));cropped.height=Math.max(1,Math.round(h*scale));
    const cropCtx=cropped.getContext('2d');cropCtx.fillStyle='white';cropCtx.fillRect(0,0,cropped.width,cropped.height);
    cropCtx.drawImage(bitmap,automatic?0:box.x*sx,automatic?0:box.y*sy,w,h,0,0,cropped.width,cropped.height);
    const blob=await new Promise(resolve=>cropped.toBlob(resolve,'image/jpeg',.94));
    if(!blob)throw Error('Could not export the crop.');
    beforeUrl=URL.createObjectURL(blob);$('beforeResult').src=beforeUrl;
    const body=new FormData();
    const background=document.querySelector('input[name="background"]:checked').value,size=$('size').value;
    body.append('photo',blob,'cropped.jpg');body.append('manual_crop',String(!automatic));
    body.append('background',background);body.append('size',size);
    body.append('smooth',$('smooth').value);body.append('brightness',$('brightness').value);
    body.append('auto_enhance',String($('autoEnhance').checked));
    body.append('beauty',$('beauty').value);
    const response=await fetch('/api/process',{method:'POST',body,signal:controller.signal});
    if(!response.ok){const error=await response.json().catch(()=>({}));throw Error(error.error||'Processing failed (HTTP '+response.status+'). Try again.');}
    if(!response.headers.get('content-type')?.includes('image/jpeg'))throw Error('Server did not return a JPEG.');
    outputUrl=URL.createObjectURL(await response.blob());
    $('result').src=outputUrl;await $('result').decode();
    showComparison(false);$('download').href=outputUrl;
    $('download').download='passport-'+background+'-'+size+'.jpg';
    status.textContent='';step(5);
  }catch(err){clearOutput();status.textContent=err.name==='AbortError'?'Server timed out. Please retry.':err.message||'Photo processing failed.';if(automatic)$('retryAuto').hidden=false;}
  finally{clearTimeout(timer);busy=false;button.disabled=false;backs.forEach(el=>el.disabled=false);$('photoInput').disabled=false;$('uploadNext').disabled=!bitmap;}
}
$('generate').addEventListener('click',()=>generatePhoto(false));
$('retryAuto').addEventListener('click',()=>generatePhoto(true));
function showComparison(before){
  if(!outputUrl||!beforeUrl)return;
  $('result').hidden=before;$('beforeResult').hidden=!before;
  for(const [id,active] of [['showBefore',before],['showAfter',!before]]){
    $(id).setAttribute('aria-pressed',String(active));
    $(id).classList.toggle('primary',active);$(id).classList.toggle('secondary',!active);
  }
  $('compareLabel').textContent=(before?'Original input, before background removal.':'Generated result.')+' Download always saves the generated JPEG.';
}
$('showBefore').addEventListener('click',()=>showComparison(true));
$('showAfter').addEventListener('click',()=>showComparison(false));
$('startOver').addEventListener('click',()=>{
  if(busy)return;
  version++;clearUpload();$('photoInput').value='';$('fileName').textContent='';$('autoStatus').textContent='';$('retryAuto').hidden=true;
  $('size').value='35x45';document.querySelector('input[name="background"][value="blue"]').checked=true;
  for(const id of ['smooth','brightness']){$(id).value=0;$(id+'Value').textContent='0%';}
  $('beauty').value=65;$('beautyValue').textContent='65%';$('autoEnhance').checked=true;$('processStatus').textContent='';step(1);
});
step(1);
