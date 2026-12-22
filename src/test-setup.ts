// Jasmine removed the spies made with spyOn after each spec. Vitest keeps them, so a spy would leak into the next test.
afterEach(() => vi.restoreAllMocks());
