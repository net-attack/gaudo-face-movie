"""Use the local snapshot only when it agrees with the signed-in DSM album."""
import json
import sqlite3
import sys
import tomllib
from pathlib import Path
from urllib.parse import urlsplit

data = Path("/home/don/repos/synopticon/data")

def catalog(request):
    with (data / "config.toml").open("rb") as config:
        host = urlsplit(tomllib.load(config)["nas"]["url"]).hostname
    if host != request["nas_host"] or not request["live"]:
        return None
    key = request["space"], request["person"]
    with sqlite3.connect((data / "synopticon.db").as_uri() + "?mode=ro", uri=True) as db:
        db.execute("BEGIN")
        person = db.execute("SELECT item_count,synced_at FROM persons WHERE space=? AND id=? AND deleted=0", key).fetchone()
        if not person:
            return None
        source = """
            FROM person_photos m JOIN photos p ON p.space=m.space AND p.id=m.photo_id
            WHERE m.space=? AND m.person_id=? AND m.source='synology' AND p.deleted=0
              AND p.type IN ('photo','live','motion_photo','photo360')
        """
        count, invalid = db.execute("SELECT COUNT(*), SUM(CASE WHEN NOT p.time OR p.time IS NULL OR COALESCE(p.cache_key,'')='' THEN 1 ELSE 0 END) "+source,key).fetchone()
        if invalid or count != (request["expected"] if request["expected"] is not None else person[0]):
            return None
        live_rows = {row["id"]:row for row in request["live"]}
        placeholders = ",".join("?" for _ in live_rows)
        sample = db.execute("SELECT p.id,p.filename,p.time,p.cache_key "+source+
                            f" AND p.id IN ({placeholders})",(*key,*live_rows)).fetchall()
        if len(sample)!=len(live_rows):
            return None
        for pid,name,stamp,cache in sample:
            row = live_rows[pid]
            if (name,stamp,str(cache)) != (row.get("filename"),row.get("time"),str(row.get("additional",{}).get("thumbnail",{}).get("cache_key"))):
                return None
        args = list(key)
        for field,operator in [("from",">="),("to","<=")]:
            if request.get(field) is not None:
                source += " AND p.time "+operator+" ?"
                args.append(request[field])
        query = "SELECT p.id,p.filename,p.time,p.unit_id,p.cache_key "+source
        limit = request.get("limit")
        if request.get("recent") and limit:
            query += " ORDER BY p.time DESC,p.id DESC LIMIT ?"
            args.append(limit)
        else:
            query += " ORDER BY p.time,p.id"
        rows = db.execute(query,args).fetchall()
        if limit and len(rows)>limit and limit>=2:
            rows = [rows[(2*i*(len(rows)-1)+limit-1)//(2*(limit-1))] for i in range(limit)]
    items = {i:dict(id=i,filename=name,time=stamp,additional=live_rows[i]["additional"] if i in live_rows else
                    dict(thumbnail=dict(unit_id=unit or i,cache_key=cache))) for i,name,stamp,unit,cache in rows}
    return dict(indexed=True, synced=person[1], list=list(items.values()))

try:
    print(json.dumps(catalog(json.load(sys.stdin))))
except (OSError, sqlite3.Error, KeyError, ValueError, TypeError):
    print("null")
