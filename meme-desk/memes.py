import hashlib
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont

def poster(coin,variant):
    seed=hashlib.sha256(coin['mint'].encode()).digest()[0]
    colors=[('#ffe797','#ef7945'),('#b5f3dc','#58a4ba'),('#f7bfdb','#8e89dc')]
    bg,fur=colors[(seed+variant)%len(colors)]
    img=Image.new('RGB',(720,720),bg)
    d=ImageDraw.Draw(img)
    ink='#1a202d'
    def font(n):return ImageFont.truetype('DejaVuSans-Bold.ttf',n)
    def ellipse(box,fill,outline=ink,width=6):d.ellipse(box,fill,outline,width)
    captions=[('JUST ONE MORE','CHART CHECK.'),('I CAME FOR THE MEME.','I STAYED FOR THE VOLUME.'),('MY SCREEN TIME?','CLASSIFIED.')]
    top,bottom=captions[variant%3]
    d.text((36,27),'MEME DESK    /    '+coin['symbol'][:20],font=font(22),fill=ink)
    d.line((34,74,686,74),fill=ink,width=4)
    d.text((360,135),top,anchor='mm',font=font(44),fill=ink)
    # Original wide-eyed desk cat clutching a phone.
    for pts in [[(164,317),(171,192),(282,270)],[(430,260),(542,187),(551,330)]]:
        d.polygon(pts,fill=fur,outline=ink,width=7)
    ellipse((146,241,566,567),fur)
    for x in (280,432):
        ellipse((x-49,314,x+49,413),'#fffbed')
        ellipse((x-6+variant*5,351,x+24+variant*5,390),ink)
    d.polygon([(338,419),(376,419),(357,439)],fill=ink)
    d.arc((313,423,358,464),0,140,fill=ink,width=5)
    d.arc((357,423,402,464),40,180,fill=ink,width=5)
    d.rounded_rectangle((370,455,486,576),radius=13,fill=ink)
    ellipse((384,468,403,487),'#9dcce0',ink,2)
    ellipse((440,502,507,546),fur)
    d.rounded_rectangle((24,602,696,692),radius=21,fill=ink)
    d.text((360,647),bottom,anchor='mm',font=font(34),fill='#fff9e8')
    buf=BytesIO();img.save(buf,format='PNG');return buf.getvalue()
