// Run a browser check against the same /z/ path used by Firebase.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),cp=require('node:child_process')
const test=process.argv[2]||'web-smoke'
if(!['coop-play','coop-guide','web-smoke','tutorial','bomb-play','orientation','share','wall-play','campaign','motion','pacing','walk-view','touch-recovery','pc','rank-ui','reach','fullscreen','meters','radar-health','hud-size','lens','footfalls','outlines','break-play','steady-play','last-shot'].includes(test))throw Error('Unknown browser check')
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',ttf:'font/ttf',jpg:'image/jpeg',mp3:'audio/mpeg'}
const server=http.createServer((req,res)=>{
 const url=req.url.split('?')[0]
 const file=url==='/z/'?'index.html':url.slice(3)
 if(!url.startsWith('/z/')||!/^(assets\/)?[\w-]+(?:\.min)?\.(html|js|css|jpg|ttf|mp3)$/.test(file)){res.writeHead(404).end();return}
 const abs=path.join(__dirname,'..',file)
 if(!fs.existsSync(abs)){res.writeHead(404).end();return}
 res.setHeader('Content-Type',types[file.split('.').pop()])
 // Standalone gameplay tests run without contacting the public lobby.
 if(file==='coop-net.js'&&!['coop-play','campaign','web-smoke'].includes(test)){
  res.end(fs.readFileSync(abs,'utf8')+'\nZCoopNet.discover=async()=>null;ZCoopNet.waiting=async()=>0;');return
 }
 fs.createReadStream(abs).pipe(res)
})
server.listen(0,'127.0.0.1',()=>{
 const child=cp.spawn(process.execPath,[path.join(__dirname,test+'.cjs'),'http://127.0.0.1:'+server.address().port+'/z/',...process.argv.slice(3)],{stdio:'inherit',windowsHide:true})
 child.once('exit',code=>{server.close();process.exitCode=code??1})
})
