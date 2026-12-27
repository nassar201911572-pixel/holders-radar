import unittest
from unittest.mock import patch
import app
from radar import rank
from memes import poster
mint='A'*40
coin=dict(mint=mint,symbol='TEST',volume=2000,buys=4,sells=2)
class BotTests(unittest.TestCase):
 def test_ranking_and_origin(self):
    def pool(dex,volume):
        return {'relationships':{'dex':{'data':{'id':dex}},'base_token':{'data':{'id':'t'}}},'attributes':{'volume_usd':{'m5':volume},'transactions':{'m5':{'buys':4,'sells':2}}}}
    feed={'included':[{'id':'t','type':'token','attributes':{'address':mint,'symbol':'TEST'}}],'data':[pool('other',5000),pool('pump-fun',2000),pool('pump-fun',1500)]}
    self.assertEqual(rank([feed]),[coin])
 def test_render(self):
    pngs=[poster(coin,i) for i in range(3)]
    self.assertEqual(len(set(pngs)),3)
    self.assertTrue(all(x.startswith(b'\x89PNG') for x in pngs))
 @patch('app.snapshot',return_value={'coins':[coin],'ts':1,'sources':3})
 @patch('app.telegram')
 def test_chat(self,tg,_):
    msg={'chat':{'type':'private','id':12},'from':{'id':12},'text':'/trend'}
    app.telegram_event({'message':msg});self.assertIn('2,000',tg.call_args.args[1]['text'])
    app.telegram_event({'callback_query':{'from':{'id':12},'id':'1','message':msg,'data':'m:'+mint}})
    self.assertEqual(tg.call_args.args[0],'sendPhoto')
    tg.reset_mock();msg['chat']['type']='group';app.telegram_event({'message':msg});tg.assert_not_called()
