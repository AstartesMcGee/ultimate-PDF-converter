/* Offline status is based on the installed cache, not navigator.onLine alone. */
(function () {
  'use strict';
  let initialized = false;
  let current = {state:'checking',ready:false,message:'Checking offline availability'};
  function publish(state, ready, message) {
    current = Object.freeze({state,ready,message});
    window.dispatchEvent(new CustomEvent('folio-offline',{detail:current}));
  }
  async function probe(worker) {
    if (!worker) return false;
    return new Promise(resolve=>{
      const channel = new MessageChannel();
      const timeout = setTimeout(()=>resolve(false), 8000);
      channel.port1.onmessage=e=>{clearTimeout(timeout); channel.port1.close(); resolve(!!(e.data && e.data.ready));};
      worker.postMessage({type:'CHECK_OFFLINE'},[channel.port2]);
    });
  }
  async function init() {
    if (initialized) return current;
    initialized = true;
    if (location.protocol === 'file:') {
      publish('folder',true,'Offline folder ready');
      return current;
    }
    if (!document.querySelector('link[rel="manifest"]')) {
      const manifest=document.createElement('link');
      manifest.rel='manifest'; manifest.href='./manifest.webmanifest';
      document.head.appendChild(manifest);
    }
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      publish('unavailable',false,'Use the downloaded folder for offline access');
      return current;
    }
    try {
      publish('caching',false,'Saving app for offline use…');
      const registration = await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
      async function refresh() {
        const ready=await probe(registration.active);
        if (ready) publish(navigator.onLine ? 'ready':'offline',true,navigator.onLine ? 'Ready for offline use':'Offline · ready to convert');
      }
      if (registration.active) await refresh();
      registration.addEventListener('updatefound',()=>{
        const installing=registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange',()=>{
          if (installing.state === 'activated') refresh();
          if (installing.state === 'redundant' && !registration.active) publish('error',false,'Offline download failed · reload while online');
        });
      });
      const readyRegistration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('Offline setup timed out.')),45000))
      ]);
      if (await probe(readyRegistration.active)) {
        publish(navigator.onLine ? 'ready':'offline',true,navigator.onLine ? 'Ready for offline use':'Offline · ready to convert');
      }
      navigator.serviceWorker.addEventListener('controllerchange',refresh);
      window.addEventListener('online',refresh);
      window.addEventListener('offline',refresh);
      if (navigator.storage && navigator.storage.persisted) {
        // No permission prompts. The app never saves uploaded files in the cache.
        await navigator.storage.persisted().catch(()=>false);
      }
    } catch (error) {
      publish('error',false,'Offline cache unavailable · use the downloaded folder');
      console.warn('Folio offline setup:',error.message);
    }
    return current;
  }
  window.FolioOffline = {init,getStatus:()=>current,get state(){return current;}};
  init();
})();
