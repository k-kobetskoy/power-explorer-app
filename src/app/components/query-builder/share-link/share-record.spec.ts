import fixture from './share-record.fixture.json';
import { MAX_SEALED_BYTES, MAX_UNPACKED_BYTES, accountFingerprint, openSharedRecord, sealQuery } from './share-record';

/** A record with any bytes inside, for a reader that must not trust them */
async function record(content: string | Uint8Array<ArrayBuffer>): Promise<{ data: string, key: string }> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const packed = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  const key = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, packed));
  return { data: base64Url(new Uint8Array([...iv, ...encrypted])), key: base64Url(key) };
}

function base64Url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('the record of a share link (PER-359)', () => {
  const xml = '<fetch><entity name="account" /></fetch>';

  it('reads the example the site reads too', async () => {
    expect(await openSharedRecord(fixture.data, fixture.key)).toEqual({
      xml: fixture.record.xml,
      environment: { url: fixture.record.environment, apiUrl: fixture.record.environment, urlName: 'globaldisco' }
    });
  });

  it('counts an account the way the example does', async () => {
    expect(await accountFingerprint(fixture.homeAccountId)).toBe(fixture.account);
  });

  it('reads what it sealed, with a new key and new bytes each time', async () => {
    const first = (await sealQuery(xml))!;
    const second = (await sealQuery(xml))!;

    expect(first.key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(second.key).not.toBe(first.key);
    expect(second.data).not.toBe(first.data);
    expect(await openSharedRecord(first.data, first.key)).toEqual({ xml, environment: null });
  });

  it('seals no query that is too large to send or to unpack', async () => {
    const random = Array.from(crypto.getRandomValues(new Uint8Array(65_536)), byte => byte.toString(36)).join('');

    expect(await sealQuery(random.repeat(2).slice(0, MAX_SEALED_BYTES * 2))).toBeNull();
    expect(await sealQuery('a'.repeat(MAX_UNPACKED_BYTES))).toBeNull();
  });

  it('stops unpacking a small record that holds more than the limit', async () => {
    const { data, key } = await record(JSON.stringify({ v: 1, xml: 'a'.repeat(MAX_UNPACKED_BYTES) }));

    expect(data.length).toBeLessThan(5000);
    await expect(openSharedRecord(data, key)).rejects.toThrow('too large');
  });

  it('refuses a wrong key, a changed record and text that is not one', async () => {
    const other = (await sealQuery(xml))!;

    await expect(openSharedRecord(fixture.data, other.key)).rejects.toThrow();
    await expect(openSharedRecord(fixture.data.slice(0, -4), fixture.key)).rejects.toThrow();
    await expect(openSharedRecord('not base64url!', fixture.key)).rejects.toThrow('Unknown record');
    await expect(openSharedRecord('A'.repeat(200_000), fixture.key)).rejects.toThrow('Unknown record');
  });

  it('refuses content of another shape', async () => {
    const contents = [
      'null', '[]', '"text"', 'not json', JSON.stringify({ v: 2, xml }), JSON.stringify({ v: 1 }),
      JSON.stringify({ v: 1, xml: 5 }), JSON.stringify({ v: 1, xml, environment: {} }),
      // Not valid UTF-8
      new Uint8Array([0xff, 0xfe, 0xfd])
    ];

    for (const content of contents) {
      const { data, key } = await record(content);
      await expect(openSharedRecord(data, key)).rejects.toThrow();
    }
  });

  it('keeps only an environment address of Dataverse', async () => {
    for (const environment of ['https://example.com', 'javascript:alert(1)', 'http://globaldisco.crm.dynamics.com', '']) {
      const { data, key } = await record(JSON.stringify({ v: 1, xml, environment }));

      expect((await openSharedRecord(data, key)).environment).toBeNull();
    }
  });
});
