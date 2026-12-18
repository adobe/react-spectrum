// Usage: node build.mjs <repoRoot> <outFile>
// Bundles app.tsx against the repo's *source* (exports "source" condition) with production React.
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const [, , repo, out] = process.argv;
const here = path.dirname(fileURLToPath(import.meta.url));
const {build} = await import(path.join(repo, 'node_modules/esbuild/lib/main.js'));

import fs from 'node:fs';

// Parcel-style glob imports: `import msgs from '../intl/*.json'` -> {'en-US': {...}, ...}
const globJson = {
  name: 'glob-json',
  setup(b) {
    b.onResolve({filter: /\*\.json$/}, args => ({
      path: path.resolve(args.resolveDir, args.path),
      namespace: 'glob-json'
    }));
    b.onLoad({filter: /.*/, namespace: 'glob-json'}, args => {
      let dir = path.dirname(args.path);
      let files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
      let lines = files.map((f, i) => `import m${i} from ${JSON.stringify(path.join(dir, f))};`);
      lines.push(
        `export default {${files.map((f, i) => `${JSON.stringify(f.replace(/\.json$/, ''))}: m${i}`).join(',')}};`
      );
      return {contents: lines.join('\n'), loader: 'js', resolveDir: dir};
    });
  }
};

await build({
  plugins: [globJson],
  entryPoints: [path.join(here, 'app.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  outfile: out,
  conditions: ['source'],
  nodePaths: [path.join(repo, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'},
  jsx: 'automatic',
  logLevel: 'warning'
});
console.log('built', out);
