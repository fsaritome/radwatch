// Where the data lives. On GitHub Pages: the repo's `data` branch on
// raw.githubusercontent.com (fsaritome/radwatch). Locally: demo/.
window.RADWATCH = {
  data: (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))
    ? 'demo/'
    : 'https://raw.githubusercontent.com/fsaritome/radwatch/data/',
  refreshSeconds: 60,
  // Official comparison: the nearest stations of the BfS network (ODL-Info), read
  // straight from its open-data service. ref = the town centre, for distances only.
  bfs: {
    url: 'https://www.imis.bfs.de/ogc/opendata/ows?service=WFS&version=1.1.0&request=GetFeature' +
         '&typeName=opendata:odlinfo_odl_1h_latest&outputFormat=application/json&CQL_FILTER=',
    stations: ['DEZ1486', 'DEZ2830', 'DEZ2967', 'DEZ3131', 'DEZ2942'],
    ref: [48.60, 11.63],
    refreshMinutes: 10,
  },
  staleMinutes: 15,
};
