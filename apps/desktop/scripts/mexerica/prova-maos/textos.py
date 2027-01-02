import plistlib, os, glob
roots=["/System/Applications/Safari.app","/Applications/Safari.app","/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app","/System/Cryptexes/App/System/Applications/Safari.app","/System/Library/PrivateFrameworks","/System/Cryptexes/App/System/Library/PrivateFrameworks","/System/Cryptexes/OS/System/Library/PrivateFrameworks","/System/Library/Frameworks/WebKit.framework","/System/Cryptexes/OS/System/Library/Frameworks/WebKit.framework","/System/Cryptexes/OS/System/Library/Frameworks/SafariServices.framework"]
seen=set()
for root in roots:
  print("RAIZ",root,os.path.exists(root))
  for d,_,fs in os.walk(root):
    if root.endswith("PrivateFrameworks") and "Safari" not in d and "WebKit" not in d and "WebUI" not in d: continue
    for f in fs:
      if not f.endswith((".loctable",".strings")): continue
      if f.endswith(".strings") and "/en" not in d and "/Base" not in d and "pt" not in d: continue
      p=os.path.realpath(os.path.join(d,f))
      if p in seen: continue
      seen.add(p)
      try: t=plistlib.load(open(p,"rb"))
      except Exception as e: continue
      en=t.get("en") if f.endswith(".loctable") else t
      if not isinstance(en,dict): continue
      br=t.get("pt_BR") or t.get("pt") or {} if f.endswith(".loctable") else {}
      for k,v in en.items():
        if not isinstance(v,str): continue
        l=v.lower()
        if "download" in l and "allow" in l or v=="Allow" or ("%@" in v and ("would like to" in l or "wants to" in l)):
          b=br.get(k); print("TXT",p.split("/System/")[-1],"|",k[:160],"|",v[:160],"|",str(b)[:160],"|",len(t) if f.endswith(".loctable") else "-")
