// Where the data lives. On GitHub Pages: the repo's `data` branch on
// raw.githubusercontent.com (fsaritome/radwatch). Locally: demo/.
window.RADWATCH = {
  data: (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))
    ? 'demo/'
    : 'https://raw.githubusercontent.com/fsaritome/radwatch/data/',
  refreshSeconds: 60,
  staleMinutes: 15,
};
