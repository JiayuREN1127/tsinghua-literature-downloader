#!/usr/bin/env node
import {history} from "./route-history.mjs";
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {proxyGet,DEFAULT_PROXY} from './cdp-client.mjs';
import {schedule} from './scheduler.mjs';
import {browserQueue} from './browser-queue.mjs';

export function validate(rows,out) {
  if (!Array.isArray(rows) || !rows.length) throw Error('nonempty JSON array required');
  const ids=new Set(), names=new Set();
  return rows.map(({id,title,doi,year,author,journal,path:filename,pii})=>{
    if (typeof id!=='string' || !id.trim() || ids.has(id) ||
        typeof title!=='string' || !title.trim() || typeof doi!=='string' ||
        !/^10\.\d{4,9}\/\S+$/i.test(doi) ||
        (year!=null && !/^\d{4}$/.test(year))) throw Error('invalid or duplicate paper: '+id);
    if ([author,journal,pii].some(x=>x!=null && (typeof x!=='string'||x.length>300))) throw Error('invalid metadata: '+id);
    const name=filename ?? id+'.pdf';
    if (!/^[^/\\\x00-\x1f]+\.pdf$/i.test(name) || names.has(name.normalize().toLowerCase()))
      throw Error('invalid or duplicate output: '+name);
    const file=path.join(out,name);
    if (fs.existsSync(file) || fs.existsSync(file+'.partial')) throw Error('output exists: '+name);
    ids.add(id); names.add(name.normalize().toLowerCase());
    return {id,title,doi,year,author,journal,pii,path:name};
  });
}

async function main() {
  const {values:a}=parseArgs({options:{
    manifest:{type:'string'},out:{type:'string'},parallel:{type:'string',default:'10'},
    'download-dir':{type:'string'},help:{type:'boolean'}
  }});
  if (a.help) return console.log('node scripts/download-queue.mjs --manifest papers.json --out NEW_DIRECTORY [--parallel 10] [--download-dir DIR]');
  const parallel=Number(a.parallel);
  if (!a.manifest || !a.out || !Number.isInteger(parallel) || parallel<1 || parallel>20)
    throw Error('manifest and output directory required; parallel must be 1..20');
  const out=path.resolve(a.out);
  const papers=validate(JSON.parse(fs.readFileSync(a.manifest,'utf8')),out);
  if (fs.existsSync(out)) throw Error('use a fresh output directory');
  const python=process.env.PYTHON || 'python3';
  execFileSync(python,['-c','import fitz; assert hasattr(fitz,"open")']);
  const health=await proxyGet(DEFAULT_PROXY,'/health',{},3000);
  if (!health.connected || !health.queueV51) throw Error('start the local v5.1 proxy before running the queue');
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.mkdirSync(out);
  const report=event=>console.log(JSON.stringify(event));
  const stats=history();
  const io=browserQueue({stats,out,report,parallel,downloadDir:a['download-dir'],python});
  const results=await schedule(papers,io,{parallel});
  try { stats.record(results); } catch { report({event:'local history unavailable'}); }
  const manifest=path.join(out,'results.json');
  fs.writeFileSync(manifest,JSON.stringify(results,null,2)+'\n',{flag:'wx'});
  const retry = results.filter(j=>j.status==='unresolved').map(({id,doi,title,year,author,journal,pii,path})=>
    ({id,doi,title,year,author,journal,pii,path}));
  if (retry.length) fs.writeFileSync(path.join(out,'retry.json'),JSON.stringify(retry,null,2)+'\n',{flag:'wx'});
  const final=execFileSync(python,[fileURLToPath(new URL('reconcile-pdfs.py',import.meta.url)),
    '--manifest',manifest,'--log',path.join(out,'download-log.tsv')],{encoding:'utf8'});
  process.stdout.write(final);
  if (JSON.parse(final).counts.success!==papers.length) process.exitCode=2;
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
