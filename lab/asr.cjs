#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const lines = require('node:readline').createInterface({input:process.stdin})
const emit = packet => process.stdout.write(JSON.stringify(packet)+'\n')
lines.on('line',line=>{
  const {op}=JSON.parse(line)
  if(op==='start')emit({type:'ready'})
  if(op==='stop'){
    const text=fs.readFileSync(path.join(__dirname,'phrase.txt'),'utf8')
    emit({type:'final',text})
    setTimeout(()=>emit({type:'end'}),150)
  }
  if(op==='cancel')lines.close()
})
