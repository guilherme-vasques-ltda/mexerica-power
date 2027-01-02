# Cuts a recording as the app's ear would: a request ends 1.5 s after the last sound, or 15 s after it began.
import sys,wave,array,math,json
src,out,id,de,ate=sys.argv[1],sys.argv[2],sys.argv[3],float(sys.argv[4]),float(sys.argv[5])
w=wave.open(src);r=w.getframerate();w.setpos(min(w.getnframes(),int(de*r)));a=array.array('h',w.readframes(int((ate-de)*r)));F=r//50
floor=None;ini=None;last=0;n=0;L=[]
def fecha(i,f):
    global n
    p=f'{out}/{id}-{n}.wav';v=wave.open(p,'wb');v.setnchannels(1);v.setsampwidth(2);v.setframerate(r);v.writeframes(a[max(0,i):f].tobytes());v.close();L.append(dict(id=f'{id}-{n}',file=p,locale='pt-BR',speed=12,hints=['Skyberga','Berga','Ei Berga','Hey Berga'],model='novo'));n+=1
for k in range(0,len(a)-F,F):
    b=a[k:k+F];l=10*math.log10(sum(x*x for x in b)/F/32768**2+1e-12);old=max(floor if floor is not None else l,-75);floor=l if l<old else min(l,old+3*.02)
    if l>-75 and l>old+5:
        if ini is None: ini=k-int(.6*r)
        last=k
    if ini is not None and (k-last>1.5*r or k-ini>15.6*r): fecha(ini,k); ini=k if k-last<=1.5*r else None
print(json.dumps(dict(s=len(a)/r,casos=L)))
