"""Build offline flag artwork and verify Telegram's actual compressed HTML budget."""
import base64, io, json, subprocess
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
positions={key:i for i,(key,_) in enumerate(valid)}
accepted=False
for size in (18,16,14,12):
    if accepted: break
    sprite=Image.new('RGBA',(max(1,18*len(valid)),18),(0,0,0,0))
    for i,(_,original) in enumerate(valid):
        image=original.copy();image.thumbnail((size,size),Image.Resampling.LANCZOS)
        sprite.alpha_composite(image,(18*i+(18-image.width)//2,(18-image.height)//2))
    for colors in (None,64,32,16):
        if accepted: break
        pixels=sprite if colors is None else sprite.quantize(colors=colors,method=Image.Quantize.FASTOCTREE,dither=Image.Dither.NONE).convert('RGBA')
        for quality in (65,40,20):
            out=io.BytesIO();pixels.save(out,'WEBP',quality=quality,method=6)
            data={'image':'data:image/webp;base64,'+base64.b64encode(out.getvalue()).decode(),'positions':positions,'width':18*len(valid)} if valid else {}
            (root/'selector-icons.generated.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
            # Measure the complete selector in both languages, not an estimated image budget.
            check=subprocess.run(['node','ui-fixtures.mjs'],cwd=root,capture_output=True,text=True)
            if check.returncode==0:
                accepted=True
                print('Prepared selector artwork:',len(valid),'flags;',size,'px;',len(out.getvalue()),'image bytes')
                print(check.stdout.strip())
                break
if not accepted:
    raise ValueError('Flag selector exceeds Telegram widget limits in all bounded encodings')
