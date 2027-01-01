import {sceneNumber,trackNumber} from './closing-scenes.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);

const seconds=15;
export function reelFor(sequence=1){
 return {scene:sceneNumber(sequence),track:trackNumber(sequence)};
}
export async function closingVideo(photo,sequence){
 const {track,scene}=reelFor(sequence);
 const music=fileURLToPath(new URL('./music/'+track+'.m4a',import.meta.url));
 const reel=fileURLToPath(new URL('./reel-'+scene+'.mp4',import.meta.url));
 const dir=await mkdtemp(join(tmpdir(),'close-'));
 try{
  const still=join(dir,'card.png'),out=join(dir,'result.mp4');
  await writeFile(still,photo);
  await run('ffmpeg',['-nostdin','-loglevel','error','-stream_loop','-1','-i',reel,'-framerate','24','-i',still,'-i',music,
    '-filter_complex','[1:v]crop=500:560:0:0,format=yuv420p,tpad=stop_mode=clone:stop=-1[l];[l][0:v]hstack=shortest=1[v]',
    '-map','[v]','-map','2:a:0','-c:a','copy','-t',String(seconds),'-r','24','-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-preset','ultrafast','-crf','19','-movflags','+faststart',out],
    {timeout:28000,killSignal:'SIGKILL'});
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
