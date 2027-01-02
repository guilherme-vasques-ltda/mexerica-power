#!/bin/bash
set -x; R="$PWD"; export LAB_OUT="$1"; mkdir -p "$LAB_OUT" /tmp/neg /tmp/s; sw_vers
bash lab/sons.sh; xcrun swiftc -O lab/som.swift -o /tmp/som || exit 1
curl -fsSL https://huggingface.co/datasets/fsicoli/common_voice_22_0/resolve/ae911de250fe9375d08e2daa2105b671d659d446/audio/pt/test/pt_test_0.tar | tar x -C /tmp/neg
say -v '?' | grep pt_BR | sed -E 's/ +pt_BR.*//' > /tmp/vozes; j=0
while read -r v; do for w in não nunca nem "não não" pare cancela; do say -v "$v" -o "/tmp/s/say_${v%% *}_${w// /-}.wav" --data-format=LEI16@16000 "$w"; done; done < /tmp/vozes
python3 - <<'P'
import json,subprocess,glob,wave,array,os
def corta(src,dst):
    w=wave.open(src);r=w.getframerate();a=array.array('h',w.readframes(w.getnframes()));F=r//50;pk=max(map(abs,a),default=0)
    if pk<200: return
    on=[i for i in range(0,len(a),F) if max(map(abs,a[i:i+F]))>pk*.06];b=a[on[0]:on[-1]+F];v=wave.open(dst,'wb');v.setnchannels(1);v.setsampwidth(2);v.setframerate(r);v.writeframes(b.tobytes());v.close()
for i in json.load(open('lab/curtos.json')):
    f='/tmp/neg/pt_test_0/'+i
    if os.path.exists(f) and subprocess.run(['afconvert','-f','WAVE','-d','LEI16@16000','-c','1',f,'/tmp/x.wav']).returncode==0: corta('/tmp/x.wav','/tmp/s/cv_'+i+'.wav')
for f in glob.glob('/tmp/s/say_*'): corta(f,f)
V=[l.strip() for l in open('/tmp/vozes')]
for v in V:
    for w,r in (('não','apaga a pasta Fotos'),('não','envia o e-mail'),('não','fecha a aba'),('nunca','apaga esse arquivo'),('Ei Berga, não','envia o e-mail')):
        for p in (300,800,2000): subprocess.run(['say','-v',v,'-o',f"/tmp/s/ctx_{v.split()[0]}_{w.replace(' ','-')}_{r.split()[0]}_{p}.wav",'--data-format=LEI16@48000',f'{w} [[slnc {p}]] {r}'])
P
ls /tmp/s | wc -l; /tmp/som /tmp/s/*.wav /tmp/sons/p_*.wav > "$LAB_OUT/prova.log"; (cd /tmp && tar czf "$LAB_OUT/s.tgz" s); cp /tmp/sons/lista.json "$LAB_OUT/"; echo "## fim" >> "$LAB_OUT/prova.log"; head -c 1500 "$LAB_OUT/prova.log"
