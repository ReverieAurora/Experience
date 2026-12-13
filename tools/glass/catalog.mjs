import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { copyFileSync } from 'node:fs';

const revision = '0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80';
const source = resolve(process.argv[2] || '.preview/glass-source');
if (execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8'}).trim() !== revision)
  throw Error('Check out liquid-glass-webgl at ' + revision);
const output = resolve('docs/assets/js/liquid-catalog.js');
await build({
  absWorkingDir:resolve(source,'src/components/liquid-glass'),
  stdin:{ contents:`
    export { buildButtons } from './catalog/build-buttons';
    export { buildBottomTabs } from './catalog/build-bottom-tabs';
    export { makeThemeToggleButton } from './catalog/helpers-buttons';
    export { getPalette } from './catalog/palettes';
    export { springStepCritical, springStepUnderdamped, TOGGLE_VALUE_OMEGA_N,
      TOGGLE_SCALE_X_OMEGA_N, TOGGLE_SCALE_X_DAMPING_RATIO,
      TOGGLE_SCALE_Y_OMEGA_N, TOGGLE_SCALE_Y_DAMPING_RATIO } from './renderer/spring';
  `,loader:'ts',resolveDir:resolve(source,'src/components/liquid-glass')},
  bundle:true,format:'esm',outfile:output, minifySyntax:true, charset:'utf8',
  banner:{js:`// SPDX-License-Identifier: AGPL-3.0
// Bundled subset of https://github.com/martin65536/liquid-glass-webgl/tree/${revision}
// Generated with tools/glass/catalog.mjs. License: ./liquid-catalog.LICENSE.txt`}
});
copyFileSync(resolve(source,'LICENSE'),resolve('docs/assets/js/liquid-catalog.LICENSE.txt'));
