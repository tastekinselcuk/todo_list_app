"""Reproducible application asset generator (requires Pillow). Graphite palette."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
res = root / "android/app/src/main/res"
ios = root / "ios/App/App/Assets.xcassets"
BG = "#465668"
FG = "#FAFBFC"
CHECK = "#DDEBE2"

def symbol(size):
    """Transparent vector-like mark, supersampled with pixel-invariant geometry."""
    s = size * 4
    im = Image.new("RGBA", (s, s))
    draw = ImageDraw.Draw(im)
    sc = s / 1024
    def pts(seq): return [(round(x*sc), round(y*sc)) for x,y in seq]
    def stroke(seq, color, width):
        xy=pts(seq); w=max(1,round(width*sc))
        draw.line(xy, fill=color, width=w, joint="curve")
        for x,y in xy:
            draw.ellipse((x-w/2,y-w/2,x+w/2,y+w/2),fill=color)
    draw.ellipse((round(236*sc),round(253*sc),round(788*sc),round(805*sc)),outline=FG,width=round(49*sc))
    stroke([(445,204),(579,204)],FG,49)
    stroke([(512,204),(512,253)],FG,49)
    stroke([(393,529),(472,608),(630,450)],CHECK,58)
    return im.resize((size,size), Image.Resampling.LANCZOS)

def icon(size):
    im=Image.new("RGB",(size,size),BG)
    mark=symbol(size)
    im.paste(mark,(0,0),mark)
    return im

def foreground(size):
    im=Image.new("RGBA",(size,size))
    mark=symbol(round(size*.70))
    im.paste(mark,((size-mark.width)//2,(size-mark.height)//2),mark)
    return im

def splash(width,height):
    im=Image.new("RGB",(width,height),BG)
    # Maintain a restrained centered brand mark across crop/aspect ratios.
    mark=symbol(round(min(width,height)*.27))
    im.paste(mark,((width-mark.width)//2,(height-mark.height)//2),mark)
    return im

for p in res.rglob("*.png"):
    with Image.open(p) as original: w,h=original.size
    if p.name=="splash.png": splash(w,h).save(p,optimize=True)
    elif p.name=="ic_launcher_foreground.png": foreground(w).save(p,optimize=True)
    elif p.name in ("ic_launcher.png","ic_launcher_round.png"): icon(w).save(p,optimize=True)

for p in ios.rglob("*.png"):
    with Image.open(p) as original: w,h=original.size
    if p.parent.name=="AppIcon.appiconset": icon(w).save(p,optimize=True)
    elif p.parent.name=="Splash.imageset": splash(w,h).save(p,optimize=True)
