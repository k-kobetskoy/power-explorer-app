import { defineConfig, type Plugin } from 'vitest/config';

// A test page reconnects after its WebSocket drops, but Vitest waits for ever for the calls lost with it.
// Every page load gets a new rpcId, so a repeated one is a reconnect.
function failOnLostTestPage(): Plugin {
  const connectedPages = new Set<string | null>();
  let runningSpecFiles = (): string[] => [];
  return {
    name: 'fail-on-lost-test-page',
    configureVitest({ vitest }) {
      runningSpecFiles = () => vitest.state.getFiles().filter(file => file.result?.state === 'run').map(file => file.name);
    },
    configureServer(server) {
      server.httpServer?.on('upgrade', request => {
        const query = new URL(request.url, 'http://localhost').searchParams;
        if (query.get('type') !== 'tester') return;
        const pageId = query.get('rpcId');
        if (!connectedPages.has(pageId)) {
          connectedPages.add(pageId);
          return;
        }
        console.error(
          '\n[lost-test-page] A test page lost its connection to Vitest, so the run cannot finish. ' +
            'This is not a failed test: run it again.\n' +
            `[lost-test-page] Spec files running at that moment: ${runningSpecFiles().join(', ') || 'unknown'}`
        );
        process.exit(1);
      });
    }
  };
}

// zone.js cannot track native async/await, so fakeAsync cannot flush it. The Angular build lowers it in
// the app and in its dependencies; the dependency optimizer of Vitest needs the same target.
export default defineConfig({
  plugins: [failOnLostTestPage()],
  optimizeDeps: {
    rolldownOptions: {
      transform: { target: 'es2016' }
    }
  }
});
