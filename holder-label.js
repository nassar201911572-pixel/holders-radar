const featuredWallet='Fh93kdaxrTNHTv5HYvKgNNRynKBqhKqDZdDJBV2cmjPN';
// This is a display preference, never an authorization check. Keep the full
// second address out of the public source and match the entire address.
const secondId='37492d94a028fd917e6a66b3245c14e26b95781925a42f65b4aeb8155ad588c7';
const checked=new Set();
let secondWallet=null;

export function walletAlias(owner,refresh){
  if(owner===featuredWallet)return 'BIG money';
  if(!owner || owner.length!==44 || !owner.startsWith('C8gF'))return null;
  if(secondWallet)return owner===secondWallet?'bdr':null;
  if(checked.has(owner))return null;
  if(checked.size>=64)checked.clear();
  checked.add(owner);
  const nodeCrypto=globalThis.process?.getBuiltinModule?.('node:crypto');
  if(nodeCrypto){
    if(nodeCrypto.createHash('sha256').update(owner).digest('hex')===secondId){
      secondWallet=owner;
      return 'bdr';
    }
  }else if(globalThis.crypto?.subtle){
    // WebCrypto is asynchronous. Repaint the map after the first match.
    crypto.subtle.digest('SHA-256',new TextEncoder().encode(owner)).then(bytes=>{
      const hex=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      if(hex===secondId){secondWallet=owner;refresh?.();}
    }).catch(()=>checked.delete(owner));
  }
  return null;
}

export function holderLabel(owner,fallback,refresh){
  return walletAlias(owner,refresh)||fallback||(owner.length>10?owner.slice(0,4)+'…'+owner.slice(-4):owner);
}
