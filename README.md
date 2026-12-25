# Power Explorer

A desktop application built with Angular and Electron for exploring Microsoft Dataverse/Power Platform environments.

## TypeScript Migration for Electron Parts

The Electron parts of the application have been migrated to TypeScript for better type safety and developer experience.

### Project Structure

- `/electron/` - TypeScript source files for Electron
- `/dist-electron/` - Compiled JavaScript files (generated from TypeScript)
- `/dist/` - Compiled Angular application

### Development Setup

1. Install dependencies:
   ```
   npm install
   ```

2. Run in development mode (Angular + Electron with hot reloading):
   ```
   npm run electron:dev
   ```

   This will:
   - Compile the TypeScript files in the electron directory
   - Start the Angular development server
   - Launch Electron pointing to the Angular development server

3. Build for production:
   ```
   npm run build
   npm run build:electron
   ```

4. Package the application:
   ```
   npm run package
   ```

### Releasing

Releases are published in this repository, with the Windows installer, the macOS app and the Chrome/Edge extension together.

1. Raise the version with `npm version <version> --no-git-tag-version` and merge it through a pull request.
2. Run the **Release** workflow on the default branch: Actions, Release, Run workflow, or `gh workflow run release.yml`.
3. Check the draft release: the Windows installer, its blockmap and `latest.yml`, the macOS dmg and zip for arm64 and x64 with `latest-mac.yml`, and the extension zip. Try the macOS app on a real Mac.
4. Publish the draft. This creates the tag, and installed apps see the new version.

### Working with TypeScript in Electron

The TypeScript configuration for Electron is in `electron/tsconfig.electron.json`. The main files include:

- `electron/main.ts` - The main Electron process
- `electron/preload.ts` - The preload script for the renderer process
- `electron/auth-handler.ts` - Handles Microsoft authentication
- `electron/ipc-channels.ts` - Defines IPC channel names
- `electron/types.ts` - Common TypeScript types used across the Electron part

When making changes to the Electron code:
1. Edit the TypeScript files in the `/electron/` directory
2. Restart `npm run electron:dev` (or run `npm run build:electron` and restart Electron): the main process is not watched

### Adding New TypeScript Files

When adding new TypeScript files to the Electron part:
1. Place them in the `/electron/` directory
2. Import them using ES module syntax (`import ... from ...`)
3. Export using `export default` or named exports
4. Run `npm run build:electron` to compile them

## License

Power Explorer is licensed under the [Apache License 2.0](LICENSE).

If you distribute this code, or a product based on it, keep the text from [NOTICE](NOTICE) with it (section 4(d) of the license).

Please also give a visible link to [this project](https://github.com/k-kobetskoy/power-explorer-app). This is a request, not a condition of the license.

The components in `src/app/ui/` come from [spartan/ui](https://github.com/spartan-ng/spartan), and part of the pagination code comes from [ngx-pagination](https://github.com/michaelbromley/ngx-pagination). Both are under the MIT license, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the copyright lines and license texts.
