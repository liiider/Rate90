(() => {
  if (location.protocol !== 'https:' || location.hostname !== 'r90.liderrr.cc') return;
  const beacon = document.createElement('script');
  // Cloudflare's current manual embed uses module scripts, including its data-cf-beacon configuration.
  beacon.type = 'module';
  beacon.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  beacon.dataset.cfBeacon = JSON.stringify({token:'7387d393aee7478b8b9c9b7658b32355'});
  document.head.append(beacon);
})();
