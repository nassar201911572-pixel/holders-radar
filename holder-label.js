const featuredWallet='Fh93kdaxrTNHTv5HYvKgNNRynKBqhKqDZdDJBV2cmjPN';

export function holderLabel(owner){
  if(owner===featuredWallet)return 'BIG money';
  return owner.length>10?owner.slice(0,4)+'…'+owner.slice(-4):owner;
}
