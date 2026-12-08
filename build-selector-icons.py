"""Build a tiny, offline flag sprite for Telegram's network-free widget."""
import base64, io, json
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parent
manifest=root/'.flags-build/manifest.json'
items=json.loads(manifest.read_text()) if manifest.exists() else {}
items['raffles']='assets/raff-flag.webp'
valid=[]
for key,path in items.items():
    try:
        with Image.open(root/path) as image:
            image.seek(0)
            image=image.convert('RGBA')
            image.thumbnail((18,18),Image.Resampling.LANCZOS)
            valid.append((key,image.copy()))
    except (OSError,ValueError):
        pass
if valid:
    sprite=Image.new('RGBA',(18*len(valid),18),(0,0,0,0))
    positions={}
    for i,(key,image) in enumerate(valid):
        sprite.alpha_composite(image,(18*i+(18-image.width)//2,(18-image.height)//2))
        positions[key]=i
    out=io.BytesIO()
    for quality in (60,45,30,15):
        out=io.BytesIO();sprite.save(out,'WEBP',quality=quality,method=6)
        if len(out.getvalue())<=1700:
            break
    if len(out.getvalue())>1800:
        raise ValueError('Selector sprite exceeds widget budget')
    data={'image':'data:image/webp;base64,'+base64.b64encode(out.getvalue()).decode(),'positions':positions,'width':18*len(valid)}
else:
    data={}
(root/'selector-icons.generated.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
print('Prepared selector artwork:',len(valid),'flags')
