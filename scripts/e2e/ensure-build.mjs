// Run by `npm run e2e` before the tests: fails early without a config, builds what is out of date.
import { ensureBuild, requireConfigFile } from './e2e-common.mjs';

requireConfigFile();
ensureBuild();
