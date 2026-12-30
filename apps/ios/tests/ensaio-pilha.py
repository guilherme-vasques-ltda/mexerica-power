import sys,struct
p,k=sys.argv[1],int(sys.argv[2]); b=bytearray(open(p,'rb').read()); assert struct.unpack('<I',b[:4])[0]==0xfeedfacf
o=32
for _ in range(struct.unpack('<I',b[16:20])[0]):
    c,s=struct.unpack('<II',b[o:o+8])
    if c==0x80000028: b[o+16:o+24]=struct.pack('<Q',k*1024); open(p,'wb').write(b); print('pilha pedida',k,'K'); sys.exit()
    o+=s
sys.exit('sem LC_MAIN')
