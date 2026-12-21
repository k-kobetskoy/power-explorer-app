import { defineConfig } from 'vitest/config';

// zone.js cannot track native async/await, so fakeAsync cannot flush it. The Angular build lowers it in
// the app and in its dependencies; the dependency optimizer of Vitest needs the same target.
export default defineConfig({
  optimizeDeps: {
    rolldownOptions: {
      transform: { target: 'es2016' }
    }
  }
});
