#!/bin/bash
# ESC-50, fetched on the machine and never kept in the branch.
mkdir -p /tmp/sons; cd /tmp/sons; B=https://raw.githubusercontent.com/karolpiczak/ESC-50/master; curl -fsSL $B/meta/esc50.csv -o esc50.csv
for c in coughing sneezing door_wood_knock keyboard_typing mouse_click laughing breathing clapping footsteps dog glass_breaking drinking_sipping door_wood_creaks clock_alarm crying_baby; do grep ",$c," esc50.csv | cut -d, -f1 | head -10; done > nomes; xargs -P 8 -I{} curl -fsSL --retry 3 $B/audio/{} -o {} < nomes
python3 - <<'E'
import csv,json,os,wave,array
c={r['filename']:r['category'] for r in csv.DictReader(open('esc50.csv'))};L=[l.strip() for l in open('nomes')];o=[]
for f in L:
    if not os.path.exists(f): continue
    w=wave.open(f);a=array.array('h',w.readframes(w.getnframes()));r=w.getframerate();pk=max(1,max(map(abs,a)))
    on=[i for i in range(0,len(a),441) if max(map(abs,a[i:i+441]))>pk*.05]
    if not on: continue
    b=a[max(0,on[0]-441):min(len(a),on[0]+int(1.6*r))];g=.4*32767/pk;q='/tmp/sons/p_'+f;v=wave.open(q,'wb');v.setnchannels(1);v.setsampwidth(2);v.setframerate(r);v.writeframes(array.array('h',[int(x*g) for x in b]).tobytes());v.close();o.append([c[f],q])
# One of each kind after the other, so a part of the list has all kinds.
k={};[k.setdefault(x[0],[]).append(x) for x in o];json.dump([v[i] for i in range(10) for v in k.values() if i<len(v)],open('lista.json','w'));print('sons',len(o))
E
