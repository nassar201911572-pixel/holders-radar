// A scene number selects the JPEG, light pass and soundtrack together.
// Interleave the three additions so each group of three closes includes one.
export const rotation=Object.freeze([7,1,2,8,3,4,9,5,6]);
export function sceneNumber(sequence=1){
  return rotation[Math.max(0,sequence-1)%rotation.length];
}
