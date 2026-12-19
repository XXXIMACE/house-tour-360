'use strict';
(()=>{
const $=s=>document.getElementById(s), PI=Math.PI, DEG=PI/180, clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const file=src=>window.TOUR_FILES?.[src]||src;
const rooms=[["living","客厅",-14,-7,84],["lounge","沙发区",-171,-6,84],["balcony","景观阳台",61,-10,79],["dining","餐厅",-98,-7,85],["kitchen","厨房",90,-12,88],["laundry","生活阳台",-15,-13,82],["wash","洗手台",107,-13,87],["shower","淋浴房",57,-14,91],["wc","马桶间",9,-21,87],["foyer","玄关",-74,-6,83],["store","800 库",-27,-8,86],["hall","过道",-91,-7,84],["bed","主卧",51,-11,84],["closet","衣帽间",178,-11,86],["study","双人书房",5,-12,84],["spare","预留房",-119,-7,80],["passage","卫浴过道",93,-10,86]];
const byId=Object.fromEntries(rooms.map(([id,name,yaw,pitch,fov])=>[id,{id,name,yaw,pitch,fov}]));
Object.assign(byId.living,{yaw:-10,pitch:-4,fov:96});
Object.assign(byId.lounge,{yaw:-154,pitch:-5,fov:95});
Object.assign(byId.dining,{yaw:-78,pitch:-8,fov:94});
Object.assign(byId.kitchen,{pitch:-9,fov:96});
Object.assign(byId.wash,{yaw:99,pitch:-9,fov:94});
Object.assign(byId.shower,{pitch:-23,fov:100});
Object.assign(byId.wc,{pitch:-29,fov:95});
Object.assign(byId.hall,{yaw:-79,fov:97});
Object.assign(byId.bed,{pitch:-8,fov:95});
Object.assign(byId.passage,{yaw:22,pitch:-6,fov:94});
const routes={
  living:[['balcony',-9,-14],['lounge',-24,-31],['spare',-37,-5,1],['dining',-143,-19],['wash',164,-13],['hall',124,-16]],
  lounge:[['living',175,-21],['dining',-172,-9],['balcony',-12,-28],['spare',-88,-12,1],['hall',148,-10]],
  balcony:[['lounge',166,-28],['living',-166,-15]],
  spare:[['lounge',57,-12,1]],
  dining:[['living',-23,-20],['balcony',-10,-9],['hall',99,-23],['wash',176,-17],['foyer',-133,-11]],
  hall:[['bed',8,-10,1],['study',171,-11,1],['kitchen',137,-12,1],['dining',-86,-19],['living',-58,-13]],
  kitchen:[['hall',-89,-17,1],['laundry',90,-12,1]],laundry:[['kitchen',-116,-12,1]],
  bed:[['closet',106,-14],['hall',-173,-13,1]],
  closet:[['bed',-13,-15]],study:[['hall',-36,-12,1]],
  wash:[['dining',-30,-20],['hall',55,-14],['passage',179,-21],['shower',156,-10,1]],
  passage:[['wc',154,-11,1],['shower',39,-11,1],['foyer',-160,-22],['wash',1,-18],['dining',-14,-7]],
  shower:[['passage',-59,-15,1]],wc:[['passage',-44,-15,1]],
  foyer:[['store',-44,-10,1],['passage',10,-23],['wc',76,-13,1],['dining',4,-9]],
  store:[['foyer',-179,-13,1]]
};
const order=['living','dining','kitchen','wash','shower','wc','bed','study','balcony','lounge','laundry','closet','foyer','store','passage','hall','spare'];
const canvas=$('pano'),world=$('world'),viewer=$('viewer'),rail=$('rail'),atlas=$('atlas'),linkbox=$('linkbox');
let yaw=-10,pitch=-4,fov=96,room=null,night=false,spin=false,busy=false,frame=0,last=0,job=0,srcImg=null,toastTimer,loadRetry;
let w=0,h=0,spreadX=1,spreadY=1,pins=[],points=new Map(),gesture=null,vx=0,vy=0,dragged=false,activeDrag=false;
const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function notify(s){clearTimeout(toastTimer);$('toast').textContent=s;$('toast').classList.add('on');toastTimer=setTimeout(()=>$('toast').classList.remove('on'),2100)}
function hideTip(){$('tip').classList.add('gone')}
const wrap=x=>((x+180)%360+360)%360-180;

// Each pixel is a ray from a rectilinear camera. The unwrapped texture faces +Y at its center.
function shaderView(c){
  const gl=c.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power'});
  if(!gl) return null;
  const program=gl.createProgram();
  function shader(type,text){
    const sh=gl.createShader(type);gl.shaderSource(sh,text);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program,sh);gl.deleteShader(sh)
  }
  shader(gl.VERTEX_SHADER,'attribute vec2 a; varying vec2 uv; void main(){uv=a;gl_Position=vec4(a,0.,1.);}');
  shader(gl.FRAGMENT_SHADER,`precision highp float;
    varying vec2 uv; uniform vec2 spread; uniform vec4 ang; uniform sampler2D pano;
    void main(){
      vec2 xy=uv*spread;
      float f=ang.w-xy.y*ang.z;
      vec3 r=normalize(vec3(ang.x*f+ang.y*xy.x,ang.y*f-ang.x*xy.x,ang.z+ang.w*xy.y));
      float u=0.5+atan(r.x,r.y)*0.15915494309;
      float v=0.5-asin(clamp(r.z,-1.,1.))*0.31830988618;
      gl_FragColor=texture2D(pano,vec2(u,v));
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('WebGL shader');
  gl.useProgram(program);
  const a=gl.getAttribLocation(program,'a');
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
  const spread=gl.getUniformLocation(program,'spread'),ang=gl.getUniformLocation(program,'ang');
  const top=gl.getParameter(gl.MAX_TEXTURE_SIZE),tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  for(const [key,val] of [[gl.TEXTURE_WRAP_S,gl.REPEAT],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR]])gl.texParameteri(gl.TEXTURE_2D,key,val);
  return {
    upload(img){
      if(img.width>top){
        const q=document.createElement('canvas');q.width=top;q.height=top/2;
        q.getContext('2d').drawImage(img,0,0,q.width,q.height);img=q
      }
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img)
    },
    draw(sy,cy,sp,cp){
      const ratio=Math.min(window.devicePixelRatio||1,2.25,2680/Math.max(w,h));
      const W=Math.round(w*ratio),H=Math.round(h*ratio);
      if(c.width!==W||c.height!==H){c.width=W;c.height=H;gl.viewport(0,0,W,H)}
      gl.uniform2f(spread,spreadX,spreadY);gl.uniform4f(ang,sy,cy,sp,cp);gl.drawArrays(gl.TRIANGLES,0,3)
    }
  }
}
// Software projection keeps the tour interactive in browsers without WebGL.
function canvasView(c){
  const ctx=c.getContext('2d',{alpha:false}); let tex,iw,ih,im,out;
  const lut=new Float64Array(4097);
  for(let i=0;i<lut.length;i++)lut[i]=Math.atan(i/4096);
  function angle(a,b){
    const x=Math.abs(a),y=Math.abs(b);
    let z=x>y?PI/2-lut[0|y/x*4096]:lut[0|x/y*4096];
    if(b<0)z=PI-z;return a<0?-z:z;
  }
  return {
    upload(img){
      const q=document.createElement('canvas');iw=q.width=img.width;ih=q.height=img.height;
      const t=q.getContext('2d',{willReadFrequently:true});t.drawImage(img,0,0);
      tex=new Uint32Array(t.getImageData(0,0,iw,ih).data.buffer);
      q.width=q.height=1;
    },
    draw(sy,cy,sp,cp){
      let ratio=Math.min(devicePixelRatio||1,(spin||activeDrag||Math.abs(vx)+Math.abs(vy)>.006?720:1900)/Math.max(w,h));
      const W=Math.round(w*ratio),H=Math.round(h*ratio);
      if(!im||W!==c.width||H!==c.height){c.width=W;c.height=H;im=ctx.createImageData(W,H);out=new Uint32Array(im.data.buffer)}
      const unit=iw/(2*PI),kx=2*spreadX/W,ky=2*spreadY/H;
      let j=0;
      for(let y=0;y<H;y++){
        const d=spreadY-(y+.5)*ky,f=cp-d*sp,v=sp+d*cp;
        for(let x=0;x<W;x++){
          const p=(x+.5)*kx-spreadX;
          const u=((iw*.5+angle(f*sy+p*cy,f*cy-p*sy)*unit)|0)&(iw-1);
          const z=clamp(0|(ih*.5-angle(v,Math.sqrt(p*p+f*f))*unit),0,ih-1);
          out[j++]=tex[z*iw+u]
        }
      }
      ctx.putImageData(im,0,0)
    }
  }
}
let renderer;
function initRender(){
  try{renderer=shaderView(canvas)}catch(e){renderer=null}
  if(!renderer){
    const c=document.createElement('canvas');c.id='pano';canvas.replaceWith(c);
    renderer=canvasView(c)
  }
}
initRender();
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();setSpin(false)});
canvas.addEventListener('webglcontextrestored',()=>{initRender();if(srcImg)renderer.upload(srcImg);paint()});
function size(){
  w=Math.max(1,world.clientWidth);h=Math.max(1,world.clientHeight);
  const factor=Math.tan(fov*DEG/2);
  spreadX=factor*Math.min(1.13,Math.max(1,w/h/1.94))*Math.min(1,Math.pow(w/h,.74));
  spreadY=spreadX*h/w;
}
function draw(){
  if(!srcImg||document.hidden)return;
  size();
  const sy=Math.sin(yaw*DEG),cy=Math.cos(yaw*DEG),sp=Math.sin(pitch*DEG),cp=Math.cos(pitch*DEG);
  renderer.draw(sy,cy,sp,cp);
  const taken=[];
  for(const hit of pins){
    const {el,theta,phi}=hit;
    const dx=Math.sin(theta-yaw*DEG)*Math.cos(phi),dot=Math.cos(theta-yaw*DEG)*Math.cos(phi);
    const depth=cp*dot+sp*Math.sin(phi),dh=-sp*dot+cp*Math.sin(phi);
    const x=w*.5*(1+dx/(depth*spreadX)),y=h*.5*(1-dh/(depth*spreadY));
    const show=depth>.035&&x>48&&x<w-48&&y>(h<500?80:105)&&y<h-(h<500?73:w<650?103:127)
      &&!(x>w-85&&Math.abs(y-h*.47)<(w<650?63:116))
      &&!taken.some(([a,b])=>Math.abs(a-x)<(w<650?86:100)&&Math.abs(b-y)<64);
    el.hidden=!show;
    if(show){taken.push([x,y]);el.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0) translate(-50%,-50%)'}
  }
}
function tick(time){
  frame=0;const dt=Math.min(40,time-last||16);last=time;
  if(spin)yaw+=dt*.0068;
  if(!points.size&&!spin){
    yaw+=vx*dt;pitch+=vy*dt;
    const decay=Math.exp(-dt/162);vx*=decay;vy*=decay;
    if(Math.abs(vx)+Math.abs(vy)<.003)vx=vy=0
  }
  pitch=clamp(pitch,-89.5,89.5);yaw=wrap(yaw);
  draw();
  if(!document.hidden&&(spin||vx||vy))paint()
}
function paint(){if(!frame)frame=requestAnimationFrame(tick)}
function reset(){vx=vy=0;setSpin(false);if(room)({yaw,pitch,fov}=room);paint()}
function zoom(delta){if(!room)return;fov=clamp(fov+delta,36,110);hideTip();paint()}
function setSpin(v){
  spin=v;vx=vy=0;$('auto').setAttribute('aria-pressed',String(v));
  $('auto').title=$('auto').ariaLabel=v?'暂停环视':'自动环视';
  $('auto').firstElementChild.firstElementChild.setAttribute('href',v?'#pause':'#spin');
  paint()
}
function setClean(clean){
  viewer.classList.toggle('clean',clean);$('restore').hidden=!clean;
  for(let el of document.querySelectorAll('.ui'))el.inert=clean;
  hideTip()
}
function spotList(){
  pins=[];$('spots').replaceChildren();
  for(const [id,y,p,door] of routes[room.id]){
    const el=document.createElement('button');el.className='spot'+(door?' passage':'');
    el.innerHTML='<span>'+byId[id].name+'</span><i></i>';el.ariaLabel='进入'+byId[id].name;el.hidden=true;
    el.onclick=()=>load(id,night);$('spots').append(el);
    pins.push({el,theta:y*DEG,phi:p*DEG});
  }
}


function card(id,el){
  const btn=document.createElement('button');
  btn.className='card';btn.dataset.id=id;btn.ariaLabel=byId[id].name;
  const im=new Image();im.src=file('thumb-'+id+'.webp');im.alt='';im.draggable=false;
  const lbl=document.createElement('span');lbl.textContent=byId[id].name;
  btn.append(im,lbl);el.append(btn);
  btn.onclick=()=>{if(atlas.open)atlas.close();load(id,night)}
}
for(const id of order){card(id,rail);card(id,$('rooms'))}
$('count').textContent=order.length+' 个视点 · 日间与夜间';
const scrollShading=()=>rail.classList.toggle('end',rail.scrollWidth-rail.clientWidth-rail.scrollLeft<5);
rail.addEventListener('scroll',scrollShading,{passive:true});
rail.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();rail.scrollLeft+=e.deltaY}},{passive:false});
function showCurrent(behavior='auto'){
  if(!room)return;
  for(const el of document.querySelectorAll('.card'))el.setAttribute('aria-current',String(el.dataset.id===room.id));
  const el=rail.querySelector('[aria-current=true]');
  if(!el)return;
  let left=el.getBoundingClientRect().left-rail.getBoundingClientRect().left;
  if(left<3||left+el.offsetWidth>rail.clientWidth-15)
    rail.scrollBy({left:left+(el.offsetWidth-rail.clientWidth)/2,behavior:reduce?'auto':behavior});
  scrollShading();
}
function hash(exact=false){
  if(!room)return '';
  return '#'+room.id+(night?'/night':'/day')+(exact?'/'+[yaw,pitch,fov].map(v=>Math.round(v*10)/10).join(','):'')
}
async function load(id,dim=false,start=null,fromLink=false){
  if(!Object.prototype.hasOwnProperty.call(byId,id))id='living';
  if(room&&room.id===id&&night===dim&&!busy&&!start){reset();return}
  const keep=room?.id===id&&!start,token=++job,first=!room;
  if(!first){setSpin(false);hideTip()}
  busy=true;$('fail').hidden=true;viewer.classList.add('loading');
  loadRetry=()=>load(id,dim,start,fromLink);
  const img=new Image();
  img.decoding='async';
  try{
    await new Promise((ok,no)=>{img.onload=ok;img.onerror=no;img.src=file('pano-'+id+(dim?'-night':'')+'.webp')});
    if(token!==job)return;
    if(img.width!==img.height*2)throw Error('Incorrect panorama aspect');
    renderer.upload(img);srcImg=img;
    room=byId[id];night=dim;
    if(!keep)({yaw,pitch,fov}=room);
    if(start){[yaw,pitch,fov]=start;fov=clamp(fov,36,110);pitch=clamp(pitch,-89.5,89.5);yaw=wrap(yaw)}
    $('day').setAttribute('aria-pressed',String(!dim));$('night').setAttribute('aria-pressed',String(dim));
    $('roomTitle').textContent=room.name;document.title=room.name+' · '+(dim?'夜间':'日间')+' | 中古之家 360° 漫游';
    if(!fromLink)try{history.replaceState(null,'',hash())}catch{}
    showCurrent(first?'auto':'smooth');spotList();draw();
    if(!first&&!reduce&&typeof world.animate==='function')world.animate([{opacity:.48},{opacity:1}],{duration:285,easing:'ease-out'});
    if(first)setTimeout(hideTip,4800);
  }catch(e){
    if(token===job){$('fail').hidden=false;console.warn('Panorama unavailable',id,e)}
  }finally{if(token===job){busy=false;viewer.classList.remove('loading')}}
}
function navigate(){
  let [id,mode,dir]=location.hash.slice(1).split('/'),values=dir?.split(',').map(Number);
  load(id||'living',mode==='night',values?.length===3&&values.every(Number.isFinite)?values:null,true)
}
function pointerState(){
  const [a,b]=[...points.values()];
  if(!a)return null;
  return {x:a.x,y:a.y,d:b?Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)):0,t:performance.now()}
}
world.addEventListener('pointerdown',e=>{
  if(!room||e.button!==0)return;
  e.preventDefault();hideTip();setSpin(false);world.setPointerCapture(e.pointerId);
  points.set(e.pointerId,{x:e.clientX,y:e.clientY});
  gesture=pointerState();dragged=points.size>1;activeDrag=true;
  world.classList.add('grab')
});
world.addEventListener('pointermove',e=>{
  if(!points.has(e.pointerId))return;
  const a=gesture;points.set(e.pointerId,{x:e.clientX,y:e.clientY});const b=pointerState();
  if(points.size>1){
    if(a.d>0)zoom((1-b.d/a.d)*fov*.85);vx=vy=0;dragged=true
  }else{
    if(!dragged&&Math.abs(b.x-a.x)+Math.abs(b.y-a.y)<4)return;
    dragged=true;
    const dx=(a.x-b.x)*Math.atan(spreadX)*2/w/DEG,dy=(b.y-a.y)*Math.atan(spreadY)*2/h/DEG;
    yaw+=dx;pitch+=dy;const dt=Math.max(9,b.t-a.t);
    if(!reduce){vx=clamp(vx*.43+.57*dx/dt,-.17,.17);vy=clamp(vy*.43+.57*dy/dt,-.13,.13)}
  }
  gesture=b;paint();
});
function end(e){
  if(!points.has(e.pointerId))return;
  points.delete(e.pointerId);
  if(!points.size){
    if(e.type==='pointerup'&&!dragged)setClean(!viewer.classList.contains('clean'));
    if(!gesture||performance.now()-gesture.t>68||e.type!=='pointerup')vx=vy=0;
    world.classList.remove('grab');activeDrag=false
  }else{vx=vy=0;dragged=true}
  gesture=pointerState();paint()
}
for(const ev of ['pointerup','pointercancel','lostpointercapture'])world.addEventListener(ev,end);
world.addEventListener('wheel',e=>{e.preventDefault();zoom(clamp(e.deltaY*(e.deltaMode===1?2.45:.062),-12,12))},{passive:false});
$('zoomIn').onclick=()=>zoom(-10);$('zoomOut').onclick=()=>zoom(10);$('home').onclick=reset;
$('auto').onclick=()=>{hideTip();setSpin(!spin)};
$('day').onclick=()=>{if(night||busy)load(room?.id||'living',false)};
$('night').onclick=()=>{if(!night||busy)load(room?.id||'living',true)};
$('hide').onclick=()=>setClean(true);$('restore').onclick=()=>setClean(false);
$('again').onclick=()=>loadRetry?.();
$('all').onclick=()=>{
  setSpin(false);hideTip();atlas.showModal();
  $('rooms').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
};
$('close').onclick=()=>atlas.close();linkbox.querySelector('button').onclick=()=>linkbox.close();
for(const d of [linkbox,atlas]){
  if(typeof d.showModal!=='function'){
    d.showModal=()=>{d.open=true;d.setAttribute('open','');d.style.display='block';d.style.position='fixed';d.style.zIndex='100';d.style.top='7%';d.style.left='0';d.style.right='0'};
    d.close=()=>{d.open=false;d.removeAttribute('open');d.style.display='none'};
    d.close()
  }
}
for(const d of [linkbox,atlas])d.onclick=e=>{if(e.target===d){const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()}};
$('copy').hidden=location.protocol==='file:';
$('copy').onclick=async()=>{
  if(!room)return;
  const link=location.href.split('#')[0]+hash(true);
  try{await navigator.clipboard.writeText(link);notify('已复制当前视角链接')}
  catch{linkbox.showModal();$('url').value=link;$('url').select();try{if(document.execCommand('copy')){linkbox.close();notify('已复制当前视角链接')}}catch{}}
};
const fullscreen=()=>document.fullscreenElement||document.webkitFullscreenElement;
function fsText(){
  const active=!!fullscreen();
  $('fullBtn').title=$('fullBtn').ariaLabel=active?'退出全屏':'全屏';
  $('fullBtn').firstElementChild.firstElementChild.setAttribute('href',active?'#min':'#full');paint()
}
$('fullBtn').onclick=async()=>{
  try{
    if(fullscreen())await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else if(viewer.requestFullscreen||viewer.webkitRequestFullscreen)await (viewer.requestFullscreen||viewer.webkitRequestFullscreen).call(viewer);
    else setClean(true)
  }catch{setClean(true)}
};
['fullscreenchange','webkitfullscreenchange'].forEach(ev=>document.addEventListener(ev,fsText));
document.addEventListener('keydown',e=>{
  if(atlas.open||linkbox.open||e.altKey||e.ctrlKey||e.metaKey||!room)return;
  switch(e.key){
    case 'ArrowLeft':setSpin(false);yaw-=7;break;
    case 'ArrowRight':setSpin(false);yaw+=7;break;
    case 'ArrowUp':setSpin(false);pitch+=6;break;
    case 'ArrowDown':setSpin(false);pitch-=6;break;
    case '=':case '+':zoom(-6);break;
    case '-':zoom(6);break;
    case 'Home':case '0':reset();break;
    case 'Escape':setClean(false);setSpin(false);break;
    default:return
  }
  e.preventDefault();hideTip();paint()
});
window.addEventListener('hashchange',navigate);
window.addEventListener('resize',()=>{paint();showCurrent()});
document.addEventListener('visibilitychange',()=>{last=0;paint()});
window.addEventListener('blur',()=>{points.clear();vx=vy=0;activeDrag=false;world.classList.remove('grab');paint()});
navigate()
})();


