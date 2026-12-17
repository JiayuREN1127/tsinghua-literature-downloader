import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {downloadEvents} from '../web-access/scripts/download-events.mjs';
import {history} from '../scripts/route-history.mjs';

test('only associated download GUID is retained and URLs are discarded',()=>{
  const bus=downloadEvents();
  bus.watch('target','session','frame');
  const begin={method:'Browser.downloadWillBegin',params:{frameId:'elsewhere',guid:'one',url:'private'}};
  bus.observe(begin);
  assert.equal(bus.read('target').guid,undefined);
  bus.observe({...begin,params:{...begin.params,frameId:'frame',suggestedFilename:'a.pdf'}});
  bus.observe({method:'Browser.downloadProgress',params:{guid:'two',state:'completed'}});
  assert.equal(bus.read('target').state,'inProgress');
  bus.observe({method:'Page.downloadProgress',params:{guid:'one',state:'completed'}});
  assert.deepEqual(bus.read('target'),{guid:'one',state:'completed',name:'a.pdf'});
  bus.forget('target');
  assert.equal(bus.read('target').guid,undefined);
});

test('local metrics rerank confirmed holdings only and omit full DOIs and titles',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'route-test-'));
  try {
    const file=path.join(dir,'stats.json');
    const j={doi:'10.1234/secret',title:'hidden',journal:'Example',attempts:[{db:'sage',reason:'verified',ms:2000}]};
    history(file).record([j]);
    assert.doesNotMatch(fs.readFileSync(file,'utf8'),/secret|hidden/);
    assert.equal(history(file).rank(j,[{db:'ebsco'},{db:'sage'}])[0].db,'sage');
    assert.equal(history(file).rank(j,[{db:'ebsco'}]).length,1);
  } finally { fs.rmSync(dir,{recursive:true}); }
});
