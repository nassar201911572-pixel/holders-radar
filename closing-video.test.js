import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {closingVideo,deliverCard,reelFor} from './closing-video.js';
import {card,artwork} from './close-report.js';
test('15-second MP4 with matching full-length audio across all fifteen backgrounds',async()=>{
 assert.equal(new Set(Array.from({length:15},(_,i)=>JSON.stringify(reelFor(i+1)))).size,15);
 assert.equal(reelFor(1).scene,reelFor(16).scene);
 for(const sequence of Array.from({length:15},(_,i)=>i+1)){
  const png=await card({sequence,usd:sequence===5?59.19:-2.5,started:1000,ended:1180,symbol:'DEMO'});
  const input=await closingVideo(png,sequence);
  const dir=mkdtempSync(tmpdir()+'/check-film-');const path=dir+'/test.mp4';
  writeFileSync(path,input);
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path]));
  rmSync(dir,{recursive:true});
  assert.equal(streams.length,2);
  assert.equal(streams[1].codec_name,'aac');
  assert.ok(Math.abs(Number(streams[1].duration)-15)<0.05);
  assert.ok(artwork({sequence}).endsWith('luxe-'+(reelFor(sequence).scene-1)+'.jpg'));
  const s=streams[0];
  assert.deepEqual([s.codec_name,s.width,s.height,Number(s.nb_frames),Number(s.duration)],['h264',1120,560,360,15]);
 }
});
test('video success, fallback after bad media, no second send on network timeout',async()=>{
 for(const code of [200,400,429]){
  const calls=[];
  const send=async(_,type)=>{calls.push(type);return {ok:code===200||type==='image/png',error_code:code}};
  const job=deliverCard('png',1,send,async()=>'mp4');
  if(code===429)await assert.rejects(job);else assert.ok((await job).ok);
  assert.deepEqual(calls,code===400?['video/mp4','image/png']:['video/mp4']);
 }
 let sent=0;
 await assert.rejects(deliverCard('png',1,async()=>{sent++;throw Error('timeout')},async()=>'mp4'));
 assert.equal(sent,1);
});
test('preserve existing pairs and cycle four new audio clips across six new scenes',()=>{
 const all=Array.from({length:30},(_,i)=>reelFor(i+1));
 const added=all.filter(x=>x.scene>=10);
 assert.deepEqual(added.map(x=>x.track),[10,11,12,13,10,11,12,13,10,11,12,13]);
 assert.equal(new Set(all.map(x=>x.track)).size,13);
 for(const {scene,track} of all)if(scene<=9)assert.equal(track,scene);
 for(let i=0;i<15;i++)assert.equal(all[i].scene,all[i+15].scene);
});
