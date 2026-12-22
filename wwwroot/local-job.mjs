export async function post(url,body,signal,type="application/json"){
  let response;
  for(let attempt=0;;attempt++){
    signal.throwIfAborted();
    response=await fetch(url,{method:"POST",body,signal,headers:{"X-Design-Run":"1","Content-Type":type}});
    // Both local gates return 409 before taking ownership of a
    // structural job. Never replay a failed solve or an ambiguous POST.
    const delay=url==="/structure/independent"?[10000,20000,30000,45000][attempt]:
      url==="/structure/finish"&&attempt<10?Math.min(2000,250*(attempt+1)):0;
    if(response.status!==409||!delay)break;
    await response.body?.cancel();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{signal.removeEventListener("abort",stop);resolve();},delay);
      function stop(){clearTimeout(timer);reject(signal.reason);}
      if(signal.aborted)stop();
      else signal.addEventListener("abort",stop,{once:true});
    });
  }
  if(!response.ok)throw Error(await response.json().catch(()=>"Local generator unavailable."));
  return response;
}
