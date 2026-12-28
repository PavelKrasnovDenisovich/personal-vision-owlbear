async function resizeReference(src,w,h){
if(!src)return null;
const im=new Image();im.src=src;await im.decode();
const c=document.createElement('canvas');c.width=w;c.height=h;
const ctx=c.getContext('2d');ctx.fillStyle='#777';ctx.fillRect(0,0,w,h);
const scale=Math.min(w/im.width,h/im.height);
ctx.drawImage(im,(w-im.width*scale)/2,(h-im.height*scale)/2,im.width*scale,im.height*scale);
return c.toDataURL('image/png');
}
async function edgesOf(src){
const im=new Image();im.src=src;await im.decode();
const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
const {width:w,height:h}=c, image=ctx.getImageData(0,0,w,h), d=image.data;
const gray=new Float32Array(w*h);
for(let i=0;i<gray.length;i++)gray[i]=d[4*i]*.299+d[4*i+1]*.587+d[4*i+2]*.114;
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
const i=y*w+x;let v=0;
if(x>0&&y>0&&x<w-1&&y<h-1){
const gx=-gray[i-w-1]+gray[i-w+1]-2*gray[i-1]+2*gray[i+1]-gray[i+w-1]+gray[i+w+1];
const gy=-gray[i-w-1]-2*gray[i-w]-gray[i-w+1]+gray[i+w-1]+2*gray[i+w]+gray[i+w+1];
v=Math.hypot(gx,gy)>100?255:0;
}
d[i*4]=d[i*4+1]=d[i*4+2]=v;d[i*4+3]=255;
}
ctx.putImageData(image,0,0);return c.toDataURL('image/png');
}
const $=id=>document.getElementById(id);
const local=['127.0.0.1','localhost'].includes(location.hostname);
const examples=['Лесная река, деревянный мост и тропа среди старых деревьев','Таверна, деревянный пол, круглые столы и бочки','Каменный склеп, колонны и древние саркофаги'];
const english=['forest, winding river, wooden bridge, narrow path, old trees','fantasy tavern, wooden floors, round tables and barrels','stone crypt, columns, ancient sarcophagi'];
const names=['Лесная переправа','У старого очага','Подземный склеп'];
let ai=false,ref=null,selected=null,items=[],busy=false;
function say(s,err=false){$('message').textContent=s;$('message').classList.toggle('error',err)}
const error=e=>say(e?.message||String(e),true);
function bind(id,action){$(id).onclick=async()=>{try{await action()}catch(e){error(e)}}}
function ready(){if(window.mapStudioOBR){$('host').textContent='Owlbear Rodeo';$('upload').hidden=$('fromObr').hidden=false}}
addEventListener('map-ready',ready);ready();
$('codeLabel').hidden=local;
async function api(path,body){
  const headers={'Content-Type':'application/json'};
  if(!local)headers['X-Map-Key']=$('code').value.trim();
  let r;
  try{r=await fetch((local?'':'http://127.0.0.1:8765')+'/api/'+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body)})}
  catch{throw Error('Нет связи с Map Studio. Запусти START.cmd или используй локальный манифест из инструкции.')}
  if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Запусти локальную программу через START.cmd.');
  const result=await r.json();if(!r.ok)throw Error(result.error||r.statusText);return result
}
async function connect(){
  $('checkpoint').replaceChildren(new Option('Нет моделей',''));
  const s=await api('status');
  if(!s.online)throw Error('Запусти ComfyUI на порту 8188 и повтори проверку.');
  for(const [id,list] of [['control',s.controls],['lora',s.loras],['checkpoint',s.checkpoints]]){
    $(id).replaceChildren();
    if(id!=='checkpoint')$(id).add(new Option('Без модели',''));
    for(const n of list||[])$(id).add(new Option(n,n))
  }
  say(s.checkpoints.length?'ComfyUI подключён. Проверь выбранную модель.':'Добавь модель в ComfyUI/models/checkpoints.')
}
bind('connect',connect);
function mode(value){
  ai=value;
  $('demo').classList.toggle('on',!ai);$('ai').classList.toggle('on',ai);
  $('connection').hidden=$('settings').hidden=!ai;
  $('info').textContent=ai?'Четыре прохода по очереди. Для SD 1.5 пиши по-английски или выбери готовый сюжет.':'Без нейросети. Выбери локацию или загрузи карту для четырёх вариантов освещения.';
  const i=(ai?examples:english).indexOf($('prompt').value);
  if(i>=0)$('prompt').value=(ai?english:examples)[i];
  if(ai&&local)connect().catch(error);
}
bind('demo',()=>mode(false));bind('ai',()=>mode(true));
document.querySelectorAll('.chips button').forEach((b,i)=>b.onclick=()=>{$('prompt').value=(ai?english:examples)[i]});
$('denoise').oninput=()=>$('strength').value=$('denoise').value+'%';
async function template(blob){
 if(!blob)return;
 if(blob.size>15*1024*1024)throw Error('Размер шаблона ограничен 15 МБ.');
 const bitmap=await createImageBitmap(blob),c=document.createElement('canvas');
 const scale=Math.min(1,1536/Math.max(bitmap.width,bitmap.height));
 c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));
 c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);bitmap.close();
 ref=c.toDataURL();$('thumb').src=ref;$('ref').hidden=false;
 const ratio=c.width/c.height;
 $('size').value=[...$('size').options].map(o=>o.value).sort((a,b)=>{
 const dist=s=>{const [w,h]=s.split('x');return Math.abs(Math.log(w/h/ratio))};return dist(a)-dist(b)})[0];
 say('Шаблон загружен. Создай новые варианты.')
}
bind('fileBtn',()=>$('file').click());$('file').onchange=()=>{template($('file').files[0]).catch(error);$('file').value=''};
bind('fromObr',async()=>template(await mapStudioOBR.choose()));
bind('clear',()=>{ref=null;$('ref').hidden=true;$('thumb').removeAttribute('src');say('Шаблон убран.')});
function tile(item,fn,caption){
 const b=document.createElement('button');b.className='tile';const img=new Image();img.src=item.src;img.alt=caption;
 const span=document.createElement('span');span.textContent=caption;b.append(img,span);b.onclick=fn;return b
}
function pick(item){
 if(selected)selected.name=$('name').value.trim()||selected.name;
 selected=item;$('name').value=item?.name||'';
 for(const id of ['tools','actions'])$(id).hidden=!item;
 [...$('variants').children].forEach((el,i)=>{
 const active=items[i]===item;el.classList.toggle('active',active);el.setAttribute('aria-pressed',String(active))});
}
function showVariants(){
 $('variants').replaceChildren();
 items.forEach((v,i)=>{
 const b=tile(v,()=>{pick(v);say('Выбран вариант '+(i+1)+'.')},'0'+(i+1)+' · '+v.label);
 $('variants').append(b);
 });
 pick(selected||items[0]);
}
async function withGrid(src){
 const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
 const g=c.getContext('2d');g.drawImage(im,0,0);g.fillStyle='#fffae751';
 for(let i=32;i<c.width;i+=32)g.fillRect(i,0,1,c.height);
 for(let i=32;i<c.height;i+=32)g.fillRect(0,i,c.width,1);
 return c.toDataURL()
}
async function refreshGrid(){
 for(const [i,b] of [...$('variants').children].entries()){
   const v=items[i];if(!v)continue;
   if($('grid').checked&&!v.grid)v.grid=await withGrid(v.src);
   b.querySelector('img').src=$('grid').checked?v.grid:v.src
 }
}
$('grid').onchange=()=>refreshGrid().catch(error);
async function generate(initial=false){
 if(busy)return;
 const prompt=$('prompt').value.trim();
 if(!prompt)throw Error('Добавь описание карты.');
 const [width,height]=$('size').value.split('x').map(Number);
 const options={width,height,steps:+$('steps').value,denoise:+$('denoise').value/100,checkpoint:$('checkpoint').value,controlModel:$('control').value,lora:$('lora').value};
 if(ai&&!options.checkpoint)throw Error('Проверь подключение к ComfyUI и выбери модель.');
 if(ai&&options.controlModel&&!ref)throw Error('Для ControlNet нужен шаблон.');
 busy=true;
 for(const id of ['fields','generate','ai','demo','shelf'])$(id).disabled=true;
 try{
  const reference=await resizeReference(ref,width,height);
  let base=null;
  if(reference){base=new Image();base.src=reference;await base.decode()}
  const edges=ai&&options.controlModel?await edgesOf(reference):null;
  const n=examples.indexOf(prompt)>=0?examples.indexOf(prompt):english.indexOf(prompt);
  const title=ref?'По шаблону':names[n]||prompt.slice(0,35);
  const seed=initial?5830:crypto.getRandomValues(new Uint32Array(1))[0];
  const start=performance.now();
  items=[];pick(null);$('variants').replaceChildren();
  for(let i=0;i<4;i++){
    say('Готово '+i+' из 4. Создаю вариант '+(i+1)+'…');
    const src=ai?(await api('generate',{...options,prompt:'top-down tabletop battlemap, orthographic, no grid, '+prompt,reference,edges})).image:sketch(width,height,seed+i*31337,prompt,i,base);
    const label=ai?'ComfyUI':['День','Сумерки','Закат','Туман'][i];
    items.push({src,name:title+' · '+(ai?i+1:label),label});
    showVariants();if($('grid').checked)await refreshGrid();
    await new Promise(resolve=>setTimeout(resolve,15));
  }
  say(initial?'Показаны примеры. Выбери карту или создай свои варианты.':'Готово за '+((performance.now()-start)/1000).toFixed(1)+' с. Сетка видна только в предпросмотре.');
 }finally{busy=false;for(const id of ['fields','generate','ai','demo','shelf'])$(id).disabled=false}
}
bind('generate',()=>generate());
const getName=()=>$('name').value.trim()||selected.name;
bind('download',()=>{const a=document.createElement('a');a.href=selected.src;a.download=getName()+'.png';a.click()});
bind('upload',async()=>{
 $('upload').disabled=true;
 try{await mapStudioOBR.upload(selected.src,getName(),32);say('Выбери папку в окне импорта Owlbear.')}
 finally{$('upload').disabled=false}
});
function modal(title){$('caption').textContent=title;$('contents').replaceChildren();$('contents').className='';$('modal').showModal()}
bind('close',()=>$('modal').close());
bind('zoom',async()=>{modal(getName());const img=new Image();img.src=$('grid').checked?(selected.grid||await withGrid(selected.src)):selected.src;$('contents').append(img)});
function db(action){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('owlbear-map-studio-v2',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('maps',{autoIncrement:true});
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const con=req.result,tx=con.transaction('maps','readwrite'),request=action(tx.objectStore('maps'));
   tx.oncomplete=()=>{con.close();resolve(request.result)};
   tx.onabort=()=>{con.close();reject(tx.error)}
  }
 })
}
async function count(){ $('shelf').textContent='Коллекция · '+await db(s=>s.count()) }
bind('save',async()=>{
 const v={src:selected.src,name:getName(),label:selected.label};
 await db(s=>s.add(v));await count();say('Карта сохранена в этом браузере.')
});
bind('shelf',async()=>{
 const list=await db(s=>s.getAll());modal('Моя коллекция');
 const box=$('contents');box.className='gallery';
 if(!list.length)box.textContent='Выбери карту и нажми «В коллекцию».';
 for(const v of list.reverse())box.append(tile(v,()=>{
  $('modal').close();pick(v);say('Открыта карта из коллекции. Для возврата нажми на один из вариантов.')
 },v.name))
});
count().catch(()=>$('shelf').textContent='Коллекция');
generate(true).catch(error);
