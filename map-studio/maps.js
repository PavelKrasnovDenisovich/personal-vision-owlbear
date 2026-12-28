// Procedural previews use a 32 px play cell, without a baked-in grid.
function sketch(w,h,seed,text,light,base) {
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const g=c.getContext('2d'), r=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function rect(x,y,a,b,color){g.fillStyle=color;g.fillRect(x,y,a,b)}
  function oval(x,y,a,b,color){g.fillStyle=color;g.beginPath();g.ellipse(x,y,a,b,0,0,Math.PI*2);g.fill()}
  function glow(x,y,r,color){const grad=g.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,color);grad.addColorStop(1,'#ffb15600');oval(x,y,r,r,grad)}
  function stroke(points,color,size){g.beginPath();for(const [x,y] of points)g.lineTo(x,y);g.strokeStyle=color;g.lineWidth=size;g.stroke()}
  function tree(x,y,a){
    oval(x+5,y+7,a*1.12,a,'#11271fb0');
    const hue=80+r()*75;
    for(let i=0;i<4;i++){
      const n=a*(1-i*.19);
      g.beginPath();
      for(let j=0;j<24;j++){
        const t=j*Math.PI/12,k=n*((j%2?.6:.9)+r()*.24);
        g.lineTo(x+Math.cos(t)*k-i,y+Math.sin(t)*k-i);
      }
      g.closePath();g.fillStyle='hsl('+hue+',33%,'+(14+i*7+r()*5)+'%)';g.fill();
      g.lineWidth=.9;g.strokeStyle='#bdce793e';g.stroke();
    }
  }
  if(base){
    g.filter=['sepia(.46) saturate(1.3)','brightness(.76) saturate(.8) hue-rotate(15deg)','saturate(1.5) contrast(1.1)','grayscale(.8) contrast(1.15)'][light];
    g.drawImage(base,0,0,w,h);g.filter='none';
  } else if(/лес|мост|forest|river|рек[аиу]|bridge|woods/i.test(text)){
    rect(0,0,w,h,'#788052');
    const phase=r()*6, cx=w*(.36+r()*.28),cy=h*(.3+r()*.4);
    const river=y=>cx+Math.sin((y-cy)/h*6)*w*.098, road=x=>cy+Math.sin((x-cx)/w*7)*h*.062;
    for(let i=0;i<2800;i++)oval(r()*w,r()*h,2+r()*13,1+r()*10,r()>.5?'#293f2d14':'#e9c87816');
    const water=Array.from({length:h+2},(_,y)=>[river(y),y]);
    const trail=Array.from({length:w+2},(_,x)=>[x,road(x)]);
    stroke(trail,'#92764c',65);stroke(trail,'#b49964',57);stroke(trail,'#c7ab73',43);
    for(const [color,a] of [['#554f36',120],['#ac9f77',112],['#87b6a4',103],['#407f80',92],['#2d666d',69]])stroke(water,color,a);
    for(let i=0;i<1500;i++){
      let y=r()*h,dx=(r()-.5)*95;
      stroke([[river(y)+dx,y],[river(y+6)+dx,y+6]],r()>.5?'#c5ecdb42':'#123f523b',.5+r()*1.7)
    }
    for(let i=0;i<h*.46;i++){
      const y=r()*h, x=river(y)+(r()>.5?1:-1)*(47+r()*19),a=2+r()*8;
      oval(x+1,y+2,a,a*.7,'#424437');oval(x,y,a*.9,a*.6,'#a8a485');
    }
    for(let i=0;i<w*h/510;i++){
      const x=r()*w,y=r()*h,a=8+r()*27;
      if(Math.abs(x-river(y))>73+a && Math.abs(y-road(x))>a+36+Math.sin(x*.024+phase)*18)tree(x,y,a);
    }
    g.save();g.translate(cx,cy);g.rotate(Math.atan(h*.434/w));
    rect(-92,-36,184,80,'#1222259c');
    for(let j=-9;j<9;j++){rect(j*10,-34+r()*3,9.3,67,'hsl(32,40%,'+(35+r()*19)+'%)');rect(j*10,-32,1,62,'#f3d99688')}
    for(const side of [-31,31]){rect(-94,side-4,188,7,'#493522');rect(-94,side-4,188,2,'#dab685');for(let i=-90;i<=90;i+=45){oval(i,side,6,6,'#312c23');oval(i-1,side-1,4,4,'#d7a271')}}
    g.restore();
  } else {
    const stone=/склеп|храм|подзем|crypt|dungeon|stone|temple/i.test(text);
    rect(0,0,w,h,'#252426');
    const cols=w>h?3:2,rows=h>w?3:2;
    const rooms=[];
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const a=w/cols,b=h/rows,l=24+Math.floor(r()*22),m=19+Math.floor(r()*24);
      rooms.push([x*a+l,y*b+m,a-2*l,b-2*m]);
    }
    const floor=stone?'#77756b':'#986338';
    for(const [x,y,a,b] of rooms){
      rect(x-12,y-12,a+24,b+24,'#171519');rect(x-9,y-9,a+18,b+18,'#877968');rect(x-5,y-5,a+10,b+10,'#48382e');
      g.save();g.beginPath();g.rect(x,y,a,b);g.clip();
      for(let j=0;j<b;j+=stone?28:14)for(let k=-r()*42;k<a;k+=stone?32:72){
        rect(x+k,y+j,stone?31:71,stone?27:13,stone?'hsl(35,8%,'+(36+r()*15)+'%)':'hsl(28,38%,'+(31+r()*14)+'%)');
      }
      g.restore();
      const u=x+a/2,v=y+b/2;
      if(stone){
        for(const z of [-1,1])for(const q of [-1,1]){
          const tx=u+z*(a/2-29),ty=v+q*(b/2-29);
          oval(tx+4,ty+5,16,16,'#282421bb');oval(tx,ty,14,14,'#413e39');oval(tx,ty,11,11,'#aba08b');oval(tx,ty,8,8,'#777366');
        }
        if(r()>.3){rect(u-23,v-37,46,74,'#34302b');rect(u-19,v-33,38,64,'#aea486');rect(u-15,v-29,30,56,'#746e61');rect(u-1,v-19,2,36,'#ccbd95');rect(u-9,v-9,18,2,'#ccbd95')}
      }else{
        rect(u-50,v-47,100,94,'#76392c');g.strokeStyle='#daaa64';g.lineWidth=2;g.strokeRect(u-45,v-42,90,84);
        for(let i=0;i<6;i++)oval(u+Math.cos(i*Math.PI/3)*36,v+Math.sin(i*Math.PI/3)*34,8,8,'#442d20');
        oval(u+2,v+3,28,28,'#321f18');oval(u,v,26,26,'#c0884c');oval(u-12,v,7,7,'#ded1a6');oval(u+9,v-7,5,5,'#673521');
        for(let j=0;j<3;j++){oval(x+17+23*j,y+16,12,12,'#332922');oval(x+17+23*j,y+16,9,9,'#a47646')}
      }
      glow(x+a-12,y+13,88,'#ffb942ca');oval(x+a-12,y+13,4,4,'#fff3ba');
    }
    for(let i=0;i<rooms.length;i++){
      const [x,y,a,b]=rooms[i];
      if(i%cols<cols-1)rect(x+a-1,y+b/2-20,rooms[i+1][0]-x-a+2,40,floor);
      if(i+cols<rooms.length)rect(x+a/2-20,y+b-1,40,rooms[i+cols][1]-y-b+2,floor)
    }
    const [x,y,a,b]=rooms[0];rect(0,y+b/2-20,x+1,40,floor);
  }
  if(!base)for(let i=0;i<w*h/12;i++)rect(r()*w,r()*h,1+r()*3,1,r()>.5?'#ffebc329':'#1314252c');
  rect(0,0,w,h,['#ffbd5911','#10327352','#ff73152a','#0d403434'][light]);
  const shade=g.createRadialGradient(w/2,h/2,Math.min(w,h)*.22,w/2,h/2,Math.hypot(w,h)*.51);
  shade.addColorStop(0,'#00000000');shade.addColorStop(1,'#06111694');rect(0,0,w,h,shade);
  return c.toDataURL();
}
