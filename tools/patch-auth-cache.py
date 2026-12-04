"""Patch inline auth check in all HTML pages to use sessionStorage cache (60 s TTL).
This avoids a cloud-function round-trip on every page navigation within the same tab.
"""
import re
from pathlib import Path

ROOT = Path(__file__).parent.parent / "docs"

PAGES = [
    ROOT / "index.html",
    ROOT / "experience.html",
    ROOT / "projects.html",
    ROOT / "resources.html",
    ROOT / "record.html",
    ROOT / "editor" / "index.html",
]

OLD = (
    '  document.documentElement.style.visibility="hidden";\n'
    '  fetch("/auth/me.node.js",{credentials:"include"}).then(function(r){return r.ok?r.json():{user:null}}).then(function(d){\n'
    '    if(!d.user){location.replace("/login.html?next="+encodeURIComponent(location.pathname+location.search));}\n'
    '    else{document.documentElement.style.visibility="";}\n'
    '  }).catch(function(){document.documentElement.style.visibility="";});'
)

# Cached auth: check sessionStorage first (60s TTL), only fetch when stale.
NEW = (
    '  document.documentElement.style.visibility="hidden";\n'
    '  var _AK="rfn.auth",_AT=60000;\n'
    '  function _ap(d){\n'
    '    if(!d.user){location.replace("/login.html?next="+encodeURIComponent(location.pathname+location.search));}\n'
    '    else{document.documentElement.style.visibility="";}\n'
    '  }\n'
    '  try{\n'
    '    var _ac=JSON.parse(sessionStorage.getItem(_AK)||"null");\n'
    '    if(_ac&&Date.now()-_ac.t<_AT){_ap(_ac.d);return;}\n'
    '  }catch(e){}\n'
    '  fetch("/auth/me.node.js",{credentials:"include"})\n'
    '    .then(function(r){return r.ok?r.json():{user:null};})\n'
    '    .then(function(d){\n'
    '      try{sessionStorage.setItem(_AK,JSON.stringify({d:d,t:Date.now()}));}catch(e){}\n'
    '      _ap(d);\n'
    '    })\n'
    '    .catch(function(){document.documentElement.style.visibility="";});'
)

changed = 0
for path in PAGES:
    text = path.read_text(encoding="utf-8")
    if OLD not in text:
        print(f"  SKIP (no match): {path.relative_to(ROOT.parent)}")
        continue
    path.write_text(text.replace(OLD, NEW), encoding="utf-8")
    print(f"  patched: {path.relative_to(ROOT.parent)}")
    changed += 1

print(f"\n{changed}/{len(PAGES)} files updated.")
