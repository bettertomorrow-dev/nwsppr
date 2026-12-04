(async()=>{
 const $=id=>document.getElementById(id), names=["ssid","password","connection"], encoder=new TextEncoder();
 let connectionTouched=false,hasChanges=false,session,revision=0,ack={},busy=false,closed=false,writing=null,pending=null,timer,scanPollTimer,scanCooldownTimer,scanRetryTimer,scanBusy=false,scanAvailableAt=0,editorOpen=false,editorManual=false,windowGeneration=0,windowDeadline=0,timeoutDismissed=0,countdownTimer,pendingOperation=null,wifiTest={revision:-1,ok:false,saved:false};
 const values=()=>Object.fromEntries(names.map(n=>[n,$(n).value]));
 const same=(a,b)=>names.every(n=>a[n]===b[n]);
 $("current-year").textContent=new Date().getFullYear();
 const notice=t=>{if($("notice").textContent!==t){$("notice").textContent=t;$("notice-alert").hidden=!t}};
 const saveFailureMessage="Could not save all settings. Your entries are still here. Try saving again.";
 document.querySelectorAll("[data-dismiss]").forEach(button=>button.onclick=()=>$(button.dataset.dismiss).hidden=true);
 async function request(url,data,headers={}){const options=data?{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",...headers},body:new URLSearchParams(data)}:{};options.signal=AbortSignal.timeout(10000);const r=await fetch(url,options);let body=await r.json();if(!r.ok){const e=Error(body.error||"request_failed");e.status=r.status;throw e}return body}
 function close(message){closed=true;document.querySelectorAll("dialog[open]").forEach(d=>d.close());clearInterval(countdownTimer);$("wifi-editor").hidden=true;editorOpen=false;$("wifi-inputs").disabled=true;pending=null;ack={};clearInterval(timer);clearTimeout(window.draftTimer);clearTimeout(scanPollTimer);clearTimeout(scanCooldownTimer);clearTimeout(scanRetryTimer);$("scan").classList.remove("is-scanning");$("fields").disabled=true;$("scan").disabled=$("test").disabled=$("finish").disabled=$("reset-settings").disabled=true;$("device-menu").open=false;names.forEach(n=>$(n).value="");connectionTouched=false;validateConnection();notice(message)}
 function timedOut(){close("");$("setup-form").hidden=true;$("setup-timeout").hidden=false;}
 function error(e){
  if(closed)return;
  if(e.status===410){timedOut();return}
  const message=e.message==="invalid_connection"?"Check the connection string. Paste the complete string from /connect in your bot, including the server address, port and token.":e.message==="invalid_configuration"?"Choose a WiFi network and enter its password, then try saving again.":e.message==="persistence_failed"?saveFailureMessage:e.message==="wifi_test_required"?"Test this connection before saving.":e.status===409?"The draft changed elsewhere. Your edits are still here; reload to see the saved draft.":"Could not complete the request. Your entries are still here. "+(e.message==="body_too_large"||e.message==="field_too_large"?"An entry is too long to sync. Shorten it and try again.":"");
  notice(message);if(editorOpen)$("wifi-result").textContent=message;
 }
 function validateConnection(force=false){
  if(force)connectionTouched=true;
  const value=$("connection").value;
  const message=connectionTouched?(connectionError(value)||(!value.trim()&&!session?.saved.server?"Paste the connection string from /connect in your bot.":"")):"";
  $("connection-error").textContent=message;$("connection-error").hidden=!message;$("connection").setAttribute("aria-invalid",String(!!message));return !message;
 }
 $("connection").addEventListener("blur",()=>validateConnection(true));
 $("connection").addEventListener("input",()=>validateConnection());
 async function read(){return request("/draft/read",{csrf:session.csrf})}
 function sync(){if(writing)return writing;writing=(async()=>{while(!closed&&!busy&&(!same(values(),ack)||pending)){
  if(pending){const current=await read();if(closed)return;if(same(current,pending.values)&&current.revision===pending.revision+1){revision=current.revision;hasChanges=current.has_changes;ack=pending.values;pending=null;continue}if(same(current,ack)&&current.revision===pending.revision){const rejected=pending.rejected;pending=null;if(rejected){const e=Error("busy");e.status=409;throw e}continue}const e=Error("stale_revision");e.status=409;throw e}
  const next=values(),body={csrf:session.csrf,revision:String(revision),...next};if(names.some(n=>encoder.encode(next[n]).length>session.limits[n+"_bytes"]))throw Error("field_too_large");if(encoder.encode(new URLSearchParams(body).toString()).length>2048)throw Error("body_too_large");
  pending={values:next,revision};try{const result=await request("/draft",body);if(closed)return;revision=result.revision;hasChanges=result.has_changes;ack=next;pending=null;updateScanControls()}catch(e){if(e.status===410){pending=null;throw e}if(e.status&&e.status!==409){pending=null;throw e}pending.rejected=e.status===409;/* Resolve an uncertain write before sending any later edit. */}
 }})().finally(()=>{writing=null});return writing}


 window.setupBeforeReload=async()=>{clearTimeout(window.draftTimer);try{await sync();return same(values(),ack)}catch(e){error(e);return false}};
 async function action(fn){try{await sync();if(!same(values(),ack))return;await fn()}catch(e){error(e)}}
 names.forEach(n=>{const save=()=>sync().then(updateScanControls).catch(error);$(n).addEventListener("input",()=>{updateScanControls();clearTimeout(window.draftTimer);window.draftTimer=setTimeout(save,250)});$(n).addEventListener("blur",()=>{clearTimeout(window.draftTimer);save()})});
 $("eye").onclick=()=>{const show=$("password").type==="password";$("password").type=show?"text":"password";$("eye").setAttribute("aria-label",show?"Hide password":"Show password");$("eye").setAttribute("aria-pressed",String(show));$("eye-slash").toggleAttribute("hidden",!show)};
 function updateScanControls(){
  $("scan").disabled=closed||busy||scanBusy||Date.now()<scanAvailableAt;
  $("add-network").disabled=closed||busy;
  $("wifi-inputs").disabled=closed||busy;
  $("wifi-test").disabled=closed||busy||scanBusy;
  $("wifi-apply").disabled=closed||busy||scanBusy||!same(values(),ack)||!!pending;
  $("wifi-forget").disabled=closed||busy;$("reset-settings").disabled=closed||busy;
  $("wifi-back").disabled=closed||busy;
  $("finish").disabled=closed||busy||scanBusy;
  const ssid=$("ssid").value;
  const matchingNetworks=[...$("networks").children].filter(row=>row.dataset.ssid===ssid);
  const openOrUnlisted=!matchingNetworks.length||matchingNetworks.some(row=>row.dataset.security==="open");
  const wifiReady=session?.saved.wifi&&(!ssid||ssid===session.saved_ssid)||ssid&&($("password").value||openOrUnlisted);
  $("test").disabled=closed||busy||scanBusy||!hasChanges||!wifiReady||(!session?.saved.server&&!$("connection").value.trim())||!same(values(),ack)||!!pending;
  $("scan").classList.toggle("is-scanning",scanBusy);
  $("scan").setAttribute("aria-busy",String(scanBusy));
  $("scan").setAttribute("aria-label",scanBusy?"Scanning for Wi-Fi networks":"Refresh Wi-Fi networks");
  $("scan").title=scanBusy?"Scanning for Wi-Fi networks":"Refresh Wi-Fi networks";
  $("networks").setAttribute("aria-busy",String(scanBusy));
 }
 function setScanBusy(value){scanBusy=value;updateScanControls()}
 function networkSelection(){
  const ssid=$("ssid").value,rows=[...$("networks").children];
  $("selected-network").hidden=!ssid||rows.some(row=>row.dataset.ssid===ssid);$("selected-network-name").textContent=ssid;
  for(const row of rows){const selected=row.dataset.ssid===ssid;row.classList.toggle("selected",selected);row.setAttribute("aria-pressed",String(selected));row.querySelector(".selected-badge").hidden=!selected}
  rows.sort((a,b)=>Number(b.dataset.ssid===ssid)-Number(a.dataset.ssid===ssid)||Number(b.dataset.rssi)-Number(a.dataset.rssi)||a.dataset.ssid.localeCompare(b.dataset.ssid));
  rows.forEach((row,i)=>{if($("networks").children[i]!==row)$("networks").insertBefore(row,$("networks").children[i]||null)});
  if(session)savedNetwork();
 }
 function showEmpty(title,message){
  $("wifi-empty-title").textContent=title;$("wifi-empty-message").textContent=message;$("wifi-empty").hidden=false;
 }
 function renderNetworks(networks){
  $("networks").replaceChildren();
  for(const network of [...networks].sort((a,b)=>b.rssi-a.rssi||a.ssid.localeCompare(b.ssid))){
   const button=document.createElement("button");button.type="button";button.className="network";
   button.dataset.security=network.security;button.dataset.ssid=network.ssid;button.dataset.rssi=String(network.rssi);button.disabled=!network.supported;
   const bars=network.rssi>=-55?4:network.rssi>=-67?3:network.rssi>=-75?2:network.rssi>=-90?1:0;
   const signal=document.createElement("span");signal.className="network-signal";signal.setAttribute("aria-hidden","true");
   signal.innerHTML='<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><rect class="bar" x="1" y="13" width="3" height="5" rx=".6"/><rect class="bar" x="6" y="10" width="3" height="8" rx=".6"/><rect class="bar" x="11" y="6" width="3" height="12" rx=".6"/><rect class="bar" x="16" y="2" width="3" height="16" rx=".6"/></svg>';
   signal.querySelectorAll(".bar").forEach((bar,i)=>bar.classList.toggle("on",i<bars));
   const name=document.createElement("span");name.className="network-name";name.textContent=network.ssid;
   const selected=document.createElement("span");selected.className="saved-badge selected-badge";selected.textContent="Selected";selected.hidden=true;const caption=document.createElement("span");caption.className="network-caption";caption.append(name,selected);
   const lock=document.createElement("span");lock.className="network-lock";lock.setAttribute("aria-hidden","true");
   const secured=network.security!=="open";
   if(secured)lock.innerHTML='<svg class="lock-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
   button.setAttribute("aria-label",`${network.ssid}, ${secured?"secured":"open"}, signal ${bars} of 4 bars, ${network.rssi} dBm${network.supported?"":", unsupported security"}`);
   button.title=`${network.ssid} · ${network.rssi} dBm${network.supported?"":" · Unsupported security"}`;
   button.append(signal,caption,lock);
   button.onclick=()=>{$("ssid").value=network.ssid;if(!secured)$("password").value="";networkSelection();showEditor({secured});sync().catch(error)};
   $("networks").append(button);
  }
  networkSelection();
 }
 $("ssid").addEventListener("input",()=>{networkSelection();savedNetwork()});
 async function scanStatus(){
  if(closed||busy)return;
  const result=await request("/scan");if(closed||busy)return;
  setScanBusy(result.state==="scanning");
  $("wifi-empty").hidden=true;
  if(!scanBusy){
   renderNetworks(result.networks||[]);
   scanAvailableAt=Date.now()+Math.max(0,result.retry_after||0)*1000;
   clearTimeout(scanCooldownTimer);scanCooldownTimer=setTimeout(updateScanControls,Math.max(0,scanAvailableAt-Date.now())+20);updateScanControls();
   if(result.state==="error")showEmpty("Couldn’t scan Wi-Fi networks","Use the plus button to add a network, or restart setup to scan again.");
   else if(result.state==="done"&&!result.networks?.length)showEmpty("No Wi-Fi networks found","Refresh to search again, or use the plus button to add a network.");
  }else{clearTimeout(scanPollTimer);scanPollTimer=setTimeout(()=>scanStatus().catch(scanError),500)}
  return result;
 }
 function scanError(e){
  if(closed)return;setScanBusy(false);
  if(e.status===410){error(e);return}
  if(e.status===429){scanStatus().catch(scanError);return}
  showEmpty("Couldn’t scan Wi-Fi networks","Use the plus button to add a network, or try refreshing the list.");
 }
 async function startScan(){
  if(closed||busy||scanBusy)return;
  clearTimeout(scanRetryTimer);setScanBusy(true);$("wifi-empty").hidden=true;
  try{await sync();if(closed||busy){setScanBusy(false);return}await request("/scan",{csrf:session.csrf});await scanStatus()}catch(e){scanError(e)}
 }
 $("scan").onclick=startScan;
 async function initialiseScan(){
  const result=await scanStatus();if(!result||closed||busy||scanBusy||result.state==="error")return;
  if(result.retry_after>0)scanRetryTimer=setTimeout(startScan,result.retry_after*1000+20);
  else await startScan();
 }
 function maskPassword(){
  $("password").type="password";$("eye").setAttribute("aria-label","Show password");$("eye").setAttribute("aria-pressed","false");$("eye-slash").setAttribute("hidden","");
 }
 function renderWifiResult(){
  if(busy){$("wifi-result").textContent="Testing Wi-Fi. Rejoin the same setup network when it returns.";return}
  if(wifiTest.revision===revision&&same(values(),ack))$("wifi-result").textContent=wifiTest.ok?"WiFi connection successful":"Connection failed. Check the network name and password, then try again.";
  else $("wifi-result").textContent="";
 }
 function savedNetwork(){
  const name=session.saved_ssid||"";
  $("use-saved").hidden=!session.saved.wifi||$("ssid").value===name;$("saved-network-name").textContent=name;
  $("wifi-saved").textContent="";$("wifi-saved").hidden=true;
  $("wifi-saved-alert").hidden=!session.saved.wifi||$("ssid").value!==name;
  if(editorOpen){const keep=session.saved.wifi&&$("ssid").value===name;$("password").required=!editorManual&&!$("password-row").hidden&&!keep;$("password").placeholder=keep?"Leave blank to keep the saved password":"Password, or empty for an open network";$("wifi-editor-hint").textContent=keep?"Leave the password blank to keep the saved password.":editorManual?"Enter the network name and password. Leave the password blank for an open network.":$("password-row").hidden?"This is an open network. No password is needed.":"Enter this network’s Wi-Fi password.";}
 }
 function showEditor({manual=false,secured=true,restore=false}={}){
  if(closed||(busy&&!restore))return;
  maskPassword();editorManual=manual;$("wifi-editor").hidden=false;
  $("ssid-row").hidden=!manual;$("password-row").hidden=!manual&&!secured;
  $("ssid").required=true;$("password").required=!manual&&secured;
  $("wifi-heading").textContent=manual?"Connect to another network":secured?`Enter password for ${$("ssid").value} network`:`Connect to ${$("ssid").value} network`;
  $("wifi-editor-hint").textContent=manual?"Enter the network name and password. Leave the password blank for an open network.":secured?"Enter this network’s Wi-Fi password.":"This is an open network. No password is needed.";
  editorOpen=true;
  $("overview").hidden=true;$("overview-actions").hidden=true;$("wifi-screen").hidden=false;$("result").hidden=true;
  savedNetwork();renderWifiResult();updateScanControls();
  if(!busy)$(manual?"ssid":secured?"password":"wifi-test").focus();
 }
 function hideEditor(){
  if(busy)return;
  maskPassword();
  $("wifi-editor").hidden=true;
  $("wifi-screen").hidden=true;$("overview").hidden=false;$("overview-actions").hidden=false;$("result").hidden=false;
  editorOpen=false;networkSelection();$("networks").scrollTop=0;$("add-network").focus();
 }
 $("use-saved").onclick=()=>{$("ssid").value=session.saved_ssid;$("password").value="";networkSelection();showEditor();sync().catch(error)};
 $("add-network").onclick=()=>showEditor({manual:true});
 $("edit-wifi").onclick=()=>showEditor({manual:true});
 $("wifi-back").onclick=hideEditor;
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&editorOpen&&!busy&&!document.querySelector("dialog[open]")){event.preventDefault();hideEditor()}});
 function applyWindow(s){
  if(s.ap_generation!==windowGeneration){windowGeneration=s.ap_generation;timeoutDismissed=0;if($("timeout-dialog").open)$("timeout-dialog").close()}
  windowDeadline=Date.now()+s.remaining_seconds*1000;
 }
 function countdown(){
  if(closed||busy||!windowDeadline)return;
  const seconds=Math.max(0,Math.ceil((windowDeadline-Date.now())/1000));
  if(!seconds){timedOut();return}
  $("timeout-seconds").textContent=seconds;
  if(seconds<=30&&timeoutDismissed!==windowGeneration&&!document.querySelector("dialog[open]"))$("timeout-dialog").showModal();
 }
 $("session-ok").onclick=()=>{timeoutDismissed=windowGeneration;$("timeout-dialog").close()};
 $("timeout-dialog").addEventListener("cancel",e=>{e.preventDefault();$("session-ok").click()});
 $("session-extend").onclick=async()=>{
  $("session-extend").disabled=true;
  try{applyWindow(await request("/session/extend",{csrf:session.csrf,generation:String(windowGeneration)}));$("timeout-dialog").close();$("timeout-error").textContent=""}catch(e){$("timeout-error").textContent="Could not extend setup. Reconnect and try again.";if(e.status===410)error(e)}finally{$("session-extend").disabled=false}
 };
 async function status(){
  if(closed||(busy&&pendingOperation==="complete"))return;
  const s=await request("/status");
  if(closed||(busy&&pendingOperation==="complete"))return;
  if(s.session_id!==session.id){close("A new setup session started. Reload this page to continue.");return}
  if(s.phase==="expired"){timedOut();return}
  if(s.phase==="finished"){close("Setup finished.");return}
  if(s.phase==="sleeping"){close(`${s.device.title}: ${s.device.detail} ${s.device.instructions||"Hold the round button for 4 seconds: setup."}`);return}
  const wasBusy=busy;busy=["testing","finalizing","resetting"].includes(s.phase);applyWindow(s);
  if(s.draft_revision===revision)hasChanges=s.has_changes;
  if(s.saved)session.saved=s.saved;session.saved_ssid=s.saved_ssid||"";
  $("server-saved").textContent=session.saved.server?"A server is saved. Leave this blank to keep it.":"";
  $("server-saved").hidden=!session.saved.server;
  wifiTest={revision:s.wifi_tested_revision??-1,ok:s.wifi.ok,saved:s.wifi.saved};
  if(wasBusy&&!busy){maskPassword();if($("test-dialog").open)$("test-dialog").close();pendingOperation=null}
  $("fields").disabled=busy;updateScanControls();savedNetwork();renderWifiResult();
  if(busy)notice(s.phase==="resetting"?"Settings cleared. The device will go to sleep.":s.phase==="finalizing"?"Check the device display for the result. It will then go to sleep.":"Rejoin the same setup Wi-Fi when it returns to continue.");
  else if(s.error==="persistence_failed")notice(saveFailureMessage);
  else if(s.phase==="complete"){
   if(s.test_scope==="wifi"){notice("");$("result").textContent="";}
   else{notice(s.error?"Connection test failed.":"Connection test passed.");$("result").textContent="";}
  }
  countdown();return s;
 }
 function confirmTest(operation){
  if(closed||busy)return;
  if(operation==="complete"&&!validateConnection(true)){$("connection").focus();return}
  if(operation==="wifi"&&(!$("ssid").reportValidity()||!$("password").reportValidity()))return;
  pendingOperation=operation;$("test-dialog-title").textContent=operation==="wifi"?"Test Wi-Fi connection?":"Save setup and test?";
  $("test-dialog-message").textContent=operation==="wifi"?"The device will test this network. Your current setup Wi-Fi connection will disconnect temporarily, then the same Wi-Fi will reappear. Reconnect to it and continue on this page.":"Settings will be saved, then Wi-Fi and the connection string will be tested. The device will disconnect, display the results on the screen, and go to sleep mode.";
  $("test-dialog-start").textContent=operation==="wifi"?"Test":"Save and test";$("test-dialog-start").hidden=$("test-dialog-cancel").hidden=false;$("test-dialog").showModal();
 }
 $("test-dialog-cancel").onclick=()=>{pendingOperation=null;$("test-dialog").close()};
 $("test-dialog").addEventListener("cancel",e=>{e.preventDefault();if(!busy)$("test-dialog-cancel").click()});
 $("test-dialog-start").onclick=()=>action(async()=>{
  const operation=pendingOperation;busy=true;updateScanControls();$("fields").disabled=true;$("test-dialog-start").hidden=$("test-dialog-cancel").hidden=true;$("test-dialog-title").textContent=operation==="wifi"?"Testing connection":"Saving setup";
  try{
   await request(operation==="wifi"?"/wifi/test":"/complete",{csrf:session.csrf,revision:String(revision)},operation==="wifi"?{"X-Setup-View":editorManual?"custom":"network"}:{});
   if(operation==="complete"){close("Settings saved. Check the device display for the connection test result.");return}
  }catch(e){
   if(e.status||operation==="complete"){
    busy=false;$("fields").disabled=false;$("test-dialog").close();
    if(e.status)pendingOperation=null;
    if(e.message==="persistence_failed")await status().catch(()=>{});
    updateScanControls();
    if(e.status)error(e);
    else notice("Could not confirm the save. Check the device display before trying again.");
    return;
   }
  }
  await status().catch(()=>{});
 });
 $("wifi-test").onclick=()=>confirmTest("wifi");
 $("wifi-apply").onclick=()=>action(async()=>{
  if(!$("ssid").reportValidity()||!$("password").reportValidity())return;
  await request("/wifi/apply",{csrf:session.csrf,revision:String(revision)});hideEditor();updateScanControls();notice("");
 });
 $("wifi-forget").onclick=()=>action(async()=>{
  const result=await request("/wifi/forget",{csrf:session.csrf});$("ssid").value=$("password").value="";revision=result.revision;ack=values();pending=null;await status();hideEditor();notice("Network forgotten.");
 });
 document.addEventListener("pointerdown",e=>{if(!$("device-menu").contains(e.target))$("device-menu").open=false});
 document.addEventListener("keydown",e=>{if(e.key==="Escape")$("device-menu").open=false});
 $("reset-settings").onclick=()=>{$("device-menu").open=false;$("reset-error").textContent="";$("reset-dialog").showModal()};
 $("reset-cancel").onclick=()=>$("reset-dialog").close();
 $("reset-dialog").addEventListener("cancel",e=>{if(busy)e.preventDefault()});
 $("reset-confirm").onclick=async()=>{
  busy=true;clearTimeout(window.draftTimer);updateScanControls();$("reset-confirm").disabled=$("reset-cancel").disabled=true;$("reset-error").textContent="";
  if(writing)await writing.catch(()=>{});
  try{await request("/reset",{csrf:session.csrf});names.forEach(n=>$(n).value="");ack={};pending=null}catch(e){if(e.status){busy=false;updateScanControls();$("reset-confirm").disabled=$("reset-cancel").disabled=false;$("reset-error").textContent="Could not reset all settings. Some settings may already be cleared. Try again.";if(e.status===410)error(e);return}}
  await status().catch(()=>{});
 };
 $("test").onclick=()=>confirmTest("complete");
 $("finish").onclick=()=>action(async()=>{try{await request("/finish",{csrf:session.csrf,discard:"0"})}catch(e){if(e.status!==409||!confirm("Discard untested changes and finish setup?"))throw e;await request("/finish",{csrf:session.csrf,discard:"1"})}close("Setup cancelled. Check the device screen.")});
 try{session=await request("/session");const battery=session.battery;$("device-battery").textContent=Number.isFinite(battery?.percent)&&battery.percent>=0&&battery.percent<=100?`Battery level: ${battery.percent}%`:battery?.millivolts>0?`Battery level unavailable (${(battery.millivolts/1000).toFixed(2)} V)`:"Battery level unavailable";$("wifi-saved").textContent=session.saved.wifi?"Wi-Fi is saved.":"";$("wifi-saved").hidden=!session.saved.wifi;$("server-saved").textContent=session.saved.server?"A server is saved. Leave this blank to keep it.":"";$("server-saved").hidden=!session.saved.server;const draft=await read();revision=draft.revision;hasChanges=draft.has_changes;ack=Object.fromEntries(names.map(n=>[n,draft[n]]));names.forEach(n=>$(n).value=ack[n]);if(ack.connection)validateConnection(true);const initial=await status();networkSelection();savedNetwork();if(initial?.test_scope==="wifi"&&$("ssid").value)showEditor({manual:initial.return_view==="custom",restore:true});if(!closed&&!busy)await initialiseScan();countdownTimer=setInterval(countdown,1000);timer=setInterval(()=>status().catch(e=>{if(e.status===410)error(e);else if(!closed&&pendingOperation!=="complete")notice("Waiting for the setup network. Rejoin it to continue.")}),1500)}catch(e){error(e)}
})();
