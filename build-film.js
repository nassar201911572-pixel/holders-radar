import {rotation} from './closing-scenes.js';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {card} from './close-report.js';
const W=1120,H=560,TAU=2*Math.PI;
const track=Number(process.argv[2]);
if(!rotation.includes(track))throw Error('Invalid track');
// Render one looping light pass on the matching artwork. No wallet or trade data.
const input=await card({sequence:rotation.indexOf(track)+1,started:1,ended:2,symbol:'',sol:0,usdc:0,usd:null});
const frame=execFileSync('magick',['png:-','-depth','8','rgb:-'],{input,maxBuffer:3e6});
let gold=[[884,213],[941,310],[709,427],[1020,41]],car=[[873,330],[970,259],[1070,315],[806,106]],boat=[[881,271],[964,163],[992,369],[791,244]]
const highlights=[gold,car,boat,gold,car,boat,
  [[659,319],[773,188],[902,147],[1079,270]], // jet
  [[649,106],[759,269],[893,191],[1026,83]], // bull
  [[695,145],[829,227],[943,149],[1047,271]],  // watch
  [[625,360],[771,387],[946,361],[1027,276]], // coupe
  [[741,171],[977,159],[873,505],[1035,391]], // panther
  [[688,179],[785,87],[645,209],[800,463]], // chess king
  [[751,338],[945,181],[1055,129],[807,412]], // helicopter
  [[699,385],[820,184],[916,189],[964,475]], // diamond portrait
  [[754,242],[923,278],[974,139],[1040,491]] // terrace
][track-1];
for(let f=0;f<120;f++){
 const u=f/120;
 const buf=Buffer.from(frame);
 for(let y=0;y<H;y++){
  let center=280+u*1270-y*.42
  for(let x=500;x<W;x++){
   let j=3*(y*W+x),bright=Math.exp(-((x-center)**2)/3300)*.28*Math.min(1,(x-500)/180)
   for(let k=0;k<3;k++)buf[j+k]=Math.min(255,buf[j+k]*(1+bright)+bright*(62-k*16))
  }
 }
 function flare(X,Y,r,h,p){
  X=Math.round(X);Y=Math.round(Y)
  for(let y=Math.max(0,Y-r);y<Math.min(Y+r,H);y++)for(let x=Math.max(0,X-r);x<Math.min(W,X+r);x++){
   let a=(x-X)/r,b=(y-Y)/r,g=a*a+b*b
   let v=h*(Math.exp(-g*14)+(p?Math.exp(-Math.abs(a*b)*145-g*4)*2:0))
   let j=3*(y*W+x)
   for(let k=0;k<3;k++)buf[j+k]=Math.min(255,buf[j+k]+v*(1-k*.17))
  }
 }
 ;highlights.forEach(([x,y],i)=>flare(x,y,48,160*Math.exp(-((u-.14-.17*i)**2)*170),true))
 for(let i=0;i<84;i++){
  let t=(i*.618+u)%1
  flare(492+((i*193)%615)+18*Math.sin(TAU*t+i),H*(1-t),4+i%11,(45+70*Math.cos(i*2)**2)*Math.sin(t*Math.PI)**2,false)
 }
 const right=Buffer.alloc(620*560*3);for(let y=0;y<H;y++)buf.copy(right,y*620*3,(y*W+500)*3,(y+1)*W*3);if(!process.stdout.write(right))await once(process.stdout,'drain');
}
