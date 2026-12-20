// Quick syntax check of every source file: `npm run check`
const { execFileSync } = require('child_process');
const files = ['main.js', 'preload.js', 'src/store.js', 'src/oauth.js', 'src/sync.js', 'src/perf.js', 'renderer/app.js', 'renderer/verses.js',
  ...require('fs').readdirSync('src/connectors').concat([]).map((f) => 'src/connectors/' + f)];
for (const f of files) { execFileSync(process.execPath, ['--check', f]); console.log('ok ', f); }
