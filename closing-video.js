import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);

export function reelFor(sequence=1){
 const index=(sequence-1)%6;
 return {track:index+1,group:index%2,offset:2*Math.floor(index/2)};
}
export async function closingVideo(photo,sequence){
 const {group,offset,track}=reelFor(sequence);
 const music=fileURLToPath(new URL('./music/'+track+'.m4a',import.meta.url));
 const reel=fileURLToPath(new URL('./reel-'+group+'.mp4',import.meta.url));
 const dir=await mkdtemp(join(tmpdir(),'close-'));
 try{
  const still=join(dir,'card.png'),out=join(dir,'result.mp4');
  await writeFile(still,photo);
  await run('ffmpeg',['-nostdin','-loglevel','error','-stream_loop','1','-i',reel,'-i',still,'-i',music,
    '-filter_complex','[0:v]trim=start='+offset+',setpts=PTS-STARTPTS[right];[1:v]crop=500:560:0:0,format=yuv420p,tpad=stop_mode=clone:stop_duration=7[l];[l][right]hstack=shortest=1[v]',
    '-map','[v]','-map','2:a:0','-c:a','copy','-t','6','-r','30','-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-preset','ultrafast','-crf','18','-movflags','+faststart',out],
    {timeout:15000,killSignal:'SIGKILL'});
  return await readFile(out);
 }finally{await rm(dir,{recursive:true,force:true})}
}
export async function deliverCard(photo,sequence,send,render=closingVideo){
 let video;
 try{video=await render(photo,sequence)}
 catch(e){console.warn('Closing video unavailable; using photo',e.code||'render')}
 if(video){
  const r=await send(video,'video/mp4','result.mp4');
  if(r.ok)return r;
  // Retry later on transient errors. Never send two formats on an ambiguous timeout.
  if(![400,413].includes(r.error_code))throw Error('Closing video pending');
 }
 return send(photo,'image/png','result.png');
}
