import http from "node:http";
import {randomBytes} from "node:crypto";
import {watch} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {build} from "./build.mjs";
const dir=path.dirname(fileURLToPath(import.meta.url));
import {parseConnection} from "./connection.mjs";
export {parseConnection};
export function createSimulator({port=8090,host="127.0.0.1",bodyDeadlineMs=10000,scanDelayMs=300,testDelayMs=1200,networkCount=2,scanCooldownMs=10000,sessionDurationMs=300000,battery={percent:72,millivolts:4010}}={}){
 let session,version=0,clients=[]; const hex=n=>randomBytes(n).toString("hex");
 function reset(){session={id:hex(8),csrf:hex(16),deadline:Date.now()+sessionDurationMs,revision:0,draft:{ssid:"",password:"",connection:""},saved:{wifi:false,server:false},phase:"idle",test_id:0,tested_revision:-1,test_scope:"all",wifi_tested_revision:-1,wifi:{tested:false,ok:false,saved:false},server:{tested:false,ok:false,saved:false},error:"",scan:{state:"idle",error:"",retry_after:0,networks:[]},outcome:"success",profile:null,serverProfile:"",saved_ssid:"",battery,ap_generation:1,return_view:"overview",device:{title:"WI-FI SETUP",detail:"Join the setup Wi-Fi",instructions:""},scanScenario:networkCount===40?"forty_networks":"default_scan",lastScan:0}}
 reset();
 function expired(){return session.phase==="expired"||(!["testing","finalizing","resetting","sleeping"].includes(session.phase)&&Date.now()>=session.deadline)}
 function resolveWifi(){const d=session.draft;if(!d.ssid)return !d.password&&session.profile?{...session.profile}:null;return {ssid:d.ssid,password:d.password||(session.profile?.ssid===d.ssid?session.profile.password:"")}}
 function hasChanges(){if(session.saveFailedRevision===session.revision)return true;const w=resolveWifi(),s=parseConnection(session.draft.connection||session.serverProfile),stored=parseConnection(session.serverProfile);return w&&s?!!(!session.profile||w.ssid!==session.profile.ssid||w.password!==session.profile.password||!stored||s.endpoint!==stored.endpoint||s.token!==stored.token):Object.values(session.draft).some(Boolean)}
 function apWindow(){session.deadline=Date.now()+sessionDurationMs;session.ap_generation++}
 function send(res,status,obj){res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(obj))}
 const server=http.createServer(async(req,res)=>{
  const expected=`${host}:${server.address().port}`;if(req.headers.host!==expected||req.headers.origin&&req.headers.origin!==`http://${expected}`){send(res,403,{error:"forbidden"});return}
  if(req.url==="/__events"){res.writeHead(200,{"content-type":"text/event-stream","cache-control":"no-store","connection":"keep-alive"});clients.push(res);req.on("close",()=>clients=clients.filter(x=>x!==res));return}
  if(req.url==="/__device"){send(res,200,session.device);return}
  if(req.url==="/__controls"){res.writeHead(200,{"content-type":"text/html","cache-control":"no-store"});res.end(`<title>Simulator controls</title><h1>Simulator controls</h1><p>These controls do not exist on the device.</p><select id="outcome"><option>success</option><option>wifi_failed</option><option>server_failed</option><option>persistence_failed</option><option>wifi_save_failed</option><option>server_save_failed</option><option>default_scan</option><option value="forty_networks">40 networks</option><option>slow_scan</option><option>saved_settings</option><option>scan_error</option><option>empty_scan</option><option>near_timeout</option><option>restart_ap</option></select><button onclick="set()">Set outcome</button><button onclick="set(&quot;expire&quot;)">Expire</button><button onclick="set(&quot;reset&quot;)">New session</button><h2>Simulated device display</h2><pre id="device"></pre><script>setInterval(async()=>{const d=await(await fetch("/__device")).json();document.getElementById("device").textContent=[d.title,d.detail,d.instructions].filter(Boolean).join("\\n")},500);function set(value){fetch("/__control",{method:"POST",body:value||document.querySelector("select").value})}</script>`);return}
  if(req.url==="/__control"&&req.method==="POST"){let data="";for await(const c of req)data+=c;if(data==="reset")reset();else if(data==="expire"){session.deadline=0;session.phase="expired";}else if(data==="near_timeout")session.deadline=Date.now()+29000;else if(data==="restart_ap")apWindow();else if(data==="saved_settings"){session.saved={wifi:true,server:true};session.profile={ssid:"Home Wi-Fi",password:"synthetic saved password"};session.saved_ssid="Home Wi-Fi";session.serverProfile="http://10.0.0.2:8088/?token=synthetic";}else if(["default_scan","forty_networks","slow_scan","scan_error","empty_scan"].includes(data)){session.scanScenario=data;session.scan={state:"idle",error:"",retry_after:0,networks:[]};session.lastScan=0;}else session.outcome=data;send(res,200,{ok:true});return}
  if(expired()){session.phase="expired";session.draft={ssid:"",password:"",connection:""}}
  if(req.url==="/"&&req.method==="GET"){const html=await build();res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end(html.replace("</body>",`<script>new EventSource("/__events").onmessage=async()=>{if(await window.setupBeforeReload())location.reload()}</script></body>`));return}
  if(session.phase==="expired"||session.phase==="finished"){send(res,410,{error:"session_ended"});return}
  const remaining_seconds=Math.max(0,Math.ceil((session.deadline-Date.now())/1000));
  if(req.method==="GET"){
   if(req.url==="/session")send(res,200,{id:session.id,csrf:session.csrf,remaining_seconds,ap_generation:session.ap_generation,saved_ssid:session.saved_ssid,saved:session.saved,battery:session.battery,limits:{ssid_bytes:32,password_bytes:64,connection_bytes:832}});
   else if(req.url==="/status"){const {id:session_id,phase,test_id,tested_revision,test_scope,wifi_tested_revision,wifi,server,error}=session;send(res,200,{session_id,phase,remaining_seconds,ap_generation:session.ap_generation,return_view:session.return_view,saved_ssid:session.saved_ssid,saved:session.saved,device:session.device,draft_revision:session.revision,has_changes:hasChanges(),test_id,tested_revision,test_scope,wifi_tested_revision,wifi,server,error})}
   else if(req.url==="/scan")send(res,200,{...session.scan,retry_after:Math.max(0,Math.ceil((session.lastScan+scanCooldownMs-Date.now())/1000))});else send(res,404,{error:"not_found"});return;
  }
  if(req.method!=="POST"||req.headers["content-type"]!=="application/x-www-form-urlencoded"){send(res,400,{error:"invalid_request"});return}
  const requestSession=session;
  let raw="",timedOut=false;const deadline=setTimeout(()=>{timedOut=true;send(res,408,{error:"body_timeout"});req.resume()},bodyDeadlineMs);try{for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>2048){clearTimeout(deadline);send(res,413,{error:"body_too_large"});return}}}catch{clearTimeout(deadline);return}clearTimeout(deadline);if(timedOut)return;
  if(requestSession!==session){send(res,410,{error:"session_ended"});return}if(expired()){session.phase="expired";session.draft={ssid:"",password:"",connection:""}}if(session.phase==="expired"||session.phase==="finished"){send(res,410,{error:"session_ended"});return}
  if(/%(?![0-9a-fA-F]{2})/.test(raw)){send(res,400,{error:"invalid_encoding"});return}const p=new URLSearchParams(raw);if(p.get("csrf")!==session.csrf){send(res,403,{error:"forbidden"});return}
  const schemas={"/draft":["csrf","revision","ssid","password","connection"],"/draft/read":["csrf"],"/scan":["csrf"],"/test":["csrf","revision"],"/wifi/test":["csrf","revision"],"/wifi/apply":["csrf","revision"],"/wifi/forget":["csrf"],"/session/extend":["csrf","generation"],"/complete":["csrf","revision"],"/reset":["csrf"],"/finish":["csrf","discard"]};const fields=schemas[req.url];if(!fields||[...p.keys()].length!==fields.length||fields.some(k=>p.getAll(k).length!==1)){send(res,400,{error:"invalid_request"});return}
  if(req.url==="/draft/read"){send(res,200,{revision:session.revision,has_changes:hasChanges(),...session.draft});return}
  if(["testing","finalizing","resetting","sleeping"].includes(session.phase)||(session.scan.state==="scanning"&&!["/draft","/wifi/apply","/wifi/forget","/session/extend","/reset"].includes(req.url))){send(res,409,{error:"busy"});return}
  if(req.url==="/draft"){
   if(!/^\d+$/.test(p.get("revision"))||Number(p.get("revision"))!==session.revision){send(res,409,{error:"stale_revision"});return}
   const draft=Object.fromEntries(["ssid","password","connection"].map(k=>[k,p.get(k)]));if(Object.entries(draft).some(([k,v])=>Buffer.byteLength(v)>({ssid:32,password:64,connection:832})[k]||/[\x00-\x1f\x7f]/.test(v))){send(res,400,{error:"invalid_draft"});return}
   if(JSON.stringify(draft)!==JSON.stringify(session.draft)){session.draft=draft;session.revision++}send(res,200,{revision:session.revision,has_changes:hasChanges()});return;
  }
  if(req.url==="/scan"){
   if(Date.now()-session.lastScan<scanCooldownMs){send(res,429,{error:"scan_cooldown"});return}
   session.lastScan=Date.now();
   session.scan={state:"scanning",error:"",retry_after:0,networks:[]};
   const scanSession=session,scanOperation=session.scan,scenario=session.scanScenario;
   send(res,200,{started:true});
   setTimeout(()=>{
    if(session!==scanSession||session.scan!==scanOperation||Date.now()>=session.deadline||session.phase==="finished")return;
    const networks=scenario==="forty_networks"?Array.from({length:40},(_,i)=>({ssid:`Helsinki Wi-Fi ${String(i+1).padStart(2,"0")}`,rssi:-30-(i*17%65),security:i%5===0?"open":"wpa2",supported:true})):[{ssid:"Home Wi-Fi",rssi:-40,security:"wpa2",supported:true},{ssid:"<img src=x onerror=alert(1)>",rssi:-60,security:"open",supported:true}];
    session.scan=scenario==="scan_error"?{state:"error",error:"scan_failed",retry_after:0,networks:[]}:{state:"done",error:"",retry_after:0,networks:scenario==="empty_scan"?[]:networks};
   },scenario==="slow_scan"?3000:scanDelayMs);return;
  }
  if(["/test","/wifi/test","/complete"].includes(req.url)){
   if(!/^\d+$/.test(p.get("revision"))||+p.get("revision")!==session.revision){send(res,409,{error:"stale_revision"});return}
   const candidate=resolveWifi(),wifiOnly=req.url==="/wifi/test",final=req.url==="/complete";
   const connection=session.draft.connection||session.serverProfile;
   if(!candidate){send(res,400,{error:"invalid_configuration"});return}
   if(!wifiOnly&&!parseConnection(connection)){send(res,400,{error:"invalid_connection"});return}
   const view=req.headers["x-setup-view"]||"network";
   if(!["network","custom"].includes(view)){send(res,400,{error:"invalid_view"});return}
   const outcome=session.outcome;let wifiSaved=false,serverSaved=false;
   if(final){
    wifiSaved=!["persistence_failed","wifi_save_failed"].includes(outcome);serverSaved=!["persistence_failed","server_save_failed"].includes(outcome);
    if(wifiSaved){session.profile=candidate;session.saved.wifi=true;session.saved_ssid=candidate.ssid}
    if(serverSaved){session.serverProfile=connection;session.saved.server=true}
    if(!wifiSaved||!serverSaved){session.saveFailedRevision=session.revision;session.error="persistence_failed";send(res,500,{error:"persistence_failed"});return}
    delete session.saveFailedRevision;
   }
   session.return_view=wifiOnly?view:"overview";session.phase=final?"finalizing":"testing";session.test_id++;session.test_scope=wifiOnly?"wifi":"all";
   if(!wifiOnly)session.tested_revision=session.revision;
   session.wifi_tested_revision=session.revision;session.wifi={tested:false,ok:false,saved:false};session.server={tested:false,ok:false,saved:false};session.error="";
   session.device={title:"CONNECTING",detail:candidate.ssid,instructions:final?"Testing saved settings.":"Setup Wi-Fi will return soon. Reconnect and continue."};
   const testSession=session,testId=session.test_id;send(res,200,{test_id:session.test_id});
   setTimeout(()=>{
    if(session!==testSession||session.test_id!==testId||!["testing","finalizing"].includes(session.phase))return;
    const wifi=outcome!=="wifi_failed",server=!wifiOnly&&wifi&&outcome!=="server_failed";
    session.wifi={tested:true,ok:wifi,saved:wifiSaved};session.server={tested:!wifiOnly&&wifi,ok:server,saved:serverSaved};
    session.error=!wifi?"wifi_failed":!wifiOnly&&!server?"server_failed":"";
    if(final){
     const success=!session.error;
     session.device={title:success?"SETUP COMPLETE":"SETUP FAILED",detail:success?"Your display is ready.":!wifi?"Wi-Fi connection failed.":"Server connection failed.",instructions:"1 short press: update. Hold round button for 4 seconds: setup. Device is going to sleep."};
     session.phase="sleeping";session.draft={ssid:"",password:"",connection:""};
    }else{session.phase="complete";apWindow();session.device={title:"WI-FI SETUP",detail:session.error||"Connection test passed.",instructions:"Reconnect to the same setup Wi-Fi and continue."}}
   },testDelayMs);return;
  }
  if(req.url==="/wifi/apply"){
   if(!/^\d+$/.test(p.get("revision"))||+p.get("revision")!==session.revision){send(res,409,{error:"stale_revision"});return}
   if(!resolveWifi()){send(res,400,{error:"invalid_configuration"});return}
   send(res,200,{applied:true});return;
  }
  if(req.url==="/wifi/forget"){
   session.profile=null;session.saved_ssid="";session.saved.wifi=false;session.draft.ssid="";session.draft.password="";session.revision++;session.wifi_tested_revision=-1;session.wifi={tested:false,ok:false,saved:false};session.test_id=0;session.test_scope="all";session.return_view="overview";
   send(res,200,{forgotten:true,revision:session.revision});return;
  }
  if(req.url==="/session/extend"){
   if(String(session.ap_generation)!==p.get("generation")){send(res,409,{error:"ap_window_changed"});return}
   session.deadline+=300000;send(res,200,{remaining_seconds:Math.ceil((session.deadline-Date.now())/1000),ap_generation:session.ap_generation});return;
  }
  if(req.url==="/reset"){
   const wifiFailed=["persistence_failed","wifi_reset_failed"].includes(session.outcome),serverFailed=["persistence_failed","server_reset_failed"].includes(session.outcome);
   if(!wifiFailed){session.profile=null;session.saved.wifi=false;session.saved_ssid=""}
   if(!serverFailed){session.serverProfile="";session.saved.server=false}
   if(wifiFailed||serverFailed){send(res,500,{error:"reset_failed"});return}
   session.draft={ssid:"",password:"",connection:""};session.phase="resetting";
   session.device={title:"RESETTING",detail:"Clearing saved connections.",instructions:"The device will go to sleep."};
   const resetSession=session;send(res,200,{reset:true});
   setTimeout(()=>{if(session!==resetSession||session.phase!=="resetting")return;session.phase="sleeping";session.device={title:"SETTINGS RESET",detail:"Saved connections cleared.",instructions:"Hold the round button for 4 seconds to start setup again. Device is going to sleep."}},testDelayMs);return;
  }
  if(req.url==="/finish"){if(!["0","1"].includes(p.get("discard"))){send(res,400,{error:"invalid_request"});return}if(p.get("discard")==="0"&&Object.values(session.draft).some(Boolean)&&session.tested_revision!==session.revision){send(res,409,{error:"untested_changes"});return}send(res,200,{finished:true});session.phase="finished";session.draft={ssid:"",password:"",connection:""};
   session.device=!session.saved.wifi||!session.saved.server
    ?{title:"SETUP REQUIRED",detail:"Wi-Fi or server settings are missing.",instructions:"Hold the round button for 4 seconds to start setup."}
    :["wifi_failed","server_failed"].includes(session.outcome)
     ?{title:"UPDATE FAILED",detail:"Update failed",instructions:"1 short press: update. Hold the round button for 4 seconds: setup."}
     :{title:"TIMETABLE",detail:"Departures from saved settings.",instructions:""};return}
 });
 let debounce;const watcher=watch(dir,(_,file)=>{if(!["page.js","style.css","page.mustache","logo.svg","connection.mjs"].includes(file))return;clearTimeout(debounce);debounce=setTimeout(()=>{version++;clients.forEach(c=>c.write(`data: ${version}\n\n`))},100)});
 server.on("close",()=>{watcher.close();clients.forEach(c=>c.end())});return server;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const port=Number(process.env.PORT||process.argv[2]||8090),host=process.env.HOST||"127.0.0.1";createSimulator({port,host,networkCount:Number(process.env.SIM_NETWORKS||2)}).listen(port,host,()=>process.stdout.write(`Setup simulator: http://${host}:${port}/ (controls: /__controls)\n`))}
