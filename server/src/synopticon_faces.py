import json,sqlite3,sys,struct
try:
    from synopticon.web.inspect_routes import resolve_frame,rotate_box
except ImportError:
    resolve_frame=None
r=json.load(sys.stdin)
ids=r['photo_ids']
if not ids: print('{}'); raise SystemExit
p='/home/don/repos/synopticon/data/synopticon.db'
c=sqlite3.connect('file:'+p+'?mode=ro',uri=True)
c.row_factory=sqlite3.Row
marks=','.join('?' for _ in ids)
rows=c.execute('SELECT photo_id,x1,y1,x2,y2 FROM syno_faces WHERE space=? AND person_id=? AND photo_id IN ('+marks+') ORDER BY photo_id', [r['space'],r['person_id'],*ids]).fetchall()
out={}
for photo,x1,y1,x2,y2 in rows:
    if not (0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1): continue
    entry={'box':[x1,y1,x2-x1,y2-y1]}
    out[str(photo)]=entry
    if not resolve_frame: continue
    key=(r['space'], photo)
    meta=c.execute('SELECT width,height FROM photos WHERE space=? AND id=?',key).fetchone()
    faces=c.execute('SELECT x,y,w,h,landmarks FROM faces WHERE space=? AND photo_id=?',key).fetchall()
    boxes=c.execute('SELECT x1,y1,x2,y2 FROM syno_faces WHERE space=? AND photo_id=?',key).fetchall()
    if not meta or not faces: continue
    (W,H),turn,source=resolve_frame(meta,faces,boxes)
    if source=='none' or not W or not H: continue
    best=0.3
    for face in faces:
        blob=face['landmarks']
        if not blob or len(blob)!=40: continue
        def display(u,v):
            point=rotate_box(dict(x=u/W,y=v/H,w=0,h=0),turn)
            return [point['x'],point['y']]
        x,y,w,h=(face[k] for k in ('x','y','w','h'))
        box=rotate_box(dict(x=x/W,y=y/H,w=w/W,h=h/H),turn)
        x,y,w,h=(box[k] for k in ('x','y','w','h'))
        inter=max(0,min(x2,x+w)-max(x1,x))*max(0,min(y2,y+h)-max(y1,y))
        area=(x2-x1)*(y2-y1)+w*h-inter
        score=inter/area if area>0 else 0
        if score<=best: continue
        a,b,d,e,n,m,l,k,q,t=struct.unpack('<10f',blob)
        eyes=sorted([display(a,b),display(d,e)])
        points=[*eyes,display(n,m),display((l+q)/2,(k+t)/2)]
        if all(x1<=u<=x2 and y1<=v<=y2 for u,v in points):
            entry['points']=points
            best=score
print(json.dumps(out))
