import concurrent.futures
import json
import math
import re
import threading
import time
import urllib.request

ROOT = 'https://api.geckoterminal.com/api/v2/networks/solana/'
ADDRESS = re.compile(r'[1-9A-HJ-NP-Za-km-z]{32,44}')
lock = threading.Lock()
cache = None

def read(path):
    req = urllib.request.Request(ROOT + path, headers={'Accept':'application/json','User-Agent':'MemeDesk/1.0'})
    with urllib.request.urlopen(req, timeout=9) as r:
        return json.load(r)

def number(value):
    try:
        x = float(value)
        return x if math.isfinite(x) else None
    except (ValueError, TypeError):
        return None

def rank(feeds):
    best = {}
    for feed in feeds:
        tokens = {x['id']: x['attributes'] for x in feed.get('included', []) if x['type']=='token'}
        for pool in feed['data']:
            attr, rel = pool['attributes'], pool['relationships']
            if rel['dex']['data']['id'] != 'pump-fun':
                continue
            token = tokens.get(rel['base_token']['data']['id'], {})
            mint = token.get('address', '')
            tx = attr.get('transactions', {}).get('m5', {})
            buys, sells = number(tx.get('buys')), number(tx.get('sells'))
            volume = number(attr.get('volume_usd', {}).get('m5'))
            if not ADDRESS.fullmatch(mint) or None in (buys,sells,volume) or min(buys,sells,volume)<0 or buys+sells<1 or volume<=0:
                continue
            item = dict(mint=mint,symbol=str(token.get('symbol') or mint[:6])[:32],volume=volume,buys=int(buys),sells=int(sells))
            if mint not in best or best[mint]['volume']<volume:
                best[mint]=item
    return sorted(best.values(),key=lambda i:(-i['volume'],-i['buys']-i['sells'],i['mint']))[:8]

def snapshot():
    global cache
    with lock:
        if cache and time.time()-cache['ts']<60:
            return cache
        paths=['dexes/pump-fun/pools?include=base_token','dexes/pump-fun/pools?include=base_token&page=2','trending_pools?duration=1h&include=base_token']
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            futures=[pool.submit(read,p) for p in paths]
            feeds=[]
            for f in futures:
                try: feeds.append(f.result())
                except (OSError,ValueError): pass
        if not feeds:
            raise RuntimeError('unavailable')
        cache=dict(ts=int(time.time()),coins=rank(feeds),sources=len(feeds))
        return cache
