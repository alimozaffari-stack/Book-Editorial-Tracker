// Run using node with a fresh absolute output path. No production book or profile.
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import electron from 'electron';

const input=path.join(import.meta.dirname,'chapter-conflict.tsx');
const output=process.argv[2];
if(!fs.statSync(input).isFile() || !path.isAbsolute(output) || fs.existsSync(output)) throw Error('Supply a fresh absolute output directory.');
fs.mkdirSync(output);
const log=message=>{
  fs.appendFileSync(path.join(output,'interaction.log'),new Date().toISOString()+' '+message+'\n');
  console.log(message);
};
log('input='+input+' output='+output);
try {
  await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},
    build:{outDir:output,emptyOutDir:false,copyPublicDir:false,lib:{entry:input,name:'Interaction',formats:['iife'],fileName:()=> 'fixture.js'}}});
  fs.writeFileSync(path.join(output,'index.html'),`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'"><div id="root"></div><script src="./fixture.js"></script>`,{flag:'wx'});
  const profile=path.join(output,'profile');
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(output,'runner.cjs'),`
    const {app,BrowserWindow}=require('electron');
    const path=require('node:path');
    app.whenReady().then(async()=>{
      const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
      setTimeout(()=>app.exit(2),15000);
      win.webContents.on('page-title-updated',(_,title)=>{
        if(title==='PASS'||title.startsWith('FAIL ')){console.log(title);app.exit(title==='PASS'?0:1);}
      });
      win.webContents.on('console-message',event=>console.log(event.message));
      await win.loadFile(path.join(__dirname,'index.html'));
    });
  `,{flag:'wx'});
  const result=spawnSync(electron,['--user-data-dir='+profile,path.join(output,'runner.cjs')],{
    cwd:profile,windowsHide:true,timeout:30000,encoding:'utf8',
    env:{...process.env,APPDATA:profile,LOCALAPPDATA:profile,ELECTRON_RUN_AS_NODE:undefined}});
  log(result.stdout+' '+result.stderr);
  if(result.status!==0 || !result.stdout.includes('PASS')) throw Error('Fixture exit '+result.status);
  log('processed=6 matches=6 failures=0');
} catch(error) {
  log('processed=6 failures=1 '+error);
  process.exitCode=1;
}
