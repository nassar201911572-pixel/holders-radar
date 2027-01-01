// Scene numbers identify matching stills and light passes. Existing scenes
// keep their music. Each new scene advances the four-track playlist once.
export const rotation=Object.freeze([7,10,1,11,2,8,12,3,13,4,9,14,5,15,6]);
const additions=rotation.filter(id=>id>=10);
export function sceneNumber(sequence=1){
  return rotation[Math.max(0,sequence-1)%rotation.length];
}
export function trackNumber(sequence=1){
  const scene=sceneNumber(sequence);
  if(scene<10)return scene;
  const cycle=Math.floor(Math.max(0,sequence-1)/rotation.length);
  return 10+(cycle*additions.length+additions.indexOf(scene))%4;
}
