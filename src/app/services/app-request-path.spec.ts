import { parseAppRequestPath } from '../../../shared/app-request-path';

describe('parseAppRequestPath', () => {
  const at = (path: string) => parseAppRequestPath(`pe-app://bundle${path}`);

  it('accepts the entry, files and routes', () => {
    expect(at('/')).toBe('/');
    expect(at('/index.html')).toBe('/index.html');
    expect(at('/chunk-XYZ.js')).toBe('/chunk-XYZ.js');
    expect(at('/media/x.woff2')).toBe('/media/x.woff2');
    expect(at('/querybuilder')).toBe('/querybuilder');
  });

  it('ignores the query and the fragment', () => {
    expect(at('/main.js?v=1#top')).toBe('/main.js');
  });

  it('decodes the path', () => {
    expect(at('/a%20b.js')).toBe('/a b.js');
  });

  it('rejects ".." segments, plain or encoded', () => {
    expect(at('/../x')).toBeNull();
    expect(at('/%2e%2e/x')).toBeNull();
    expect(at('/a/../../x')).toBeNull();
  });

  it('rejects backslashes, plain or encoded', () => {
    expect(at('/..%5cx')).toBeNull();
    expect(at('/%5c..%5cx')).toBeNull();
    expect(at('/a%5cb')).toBeNull();
  });

  it('rejects colons (drive letters) and NUL', () => {
    expect(at('/C:/x')).toBeNull();
    expect(at('/C%3A/x')).toBeNull();
    expect(at('/a%00.js')).toBeNull();
  });

  it('rejects broken percent-encoding', () => {
    expect(at('/%E0%A4%A')).toBeNull();
  });

  it('rejects another host, another scheme and a bad address', () => {
    expect(parseAppRequestPath('pe-app://other/index.html')).toBeNull();
    expect(parseAppRequestPath('https://bundle/index.html')).toBeNull();
    expect(parseAppRequestPath('not a url')).toBeNull();
  });
});
