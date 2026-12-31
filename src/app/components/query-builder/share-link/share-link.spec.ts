import { parseSharedDeepLink, sharedLinkAddress } from '../../../../../shared/share-link';
import fixture from './share-record.fixture.json';

describe('a share link (PER-359)', () => {
  const { id, key } = fixture;
  const parsed = (address: string) => parseSharedDeepLink(address, 'powerexplorer');

  it('is written as the example has it', () => {
    expect(sharedLinkAddress({ id, key })).toBe(fixture.link);
  });

  it('is read from the desktop address with the key after a # or a /', () => {
    for (const address of [`powerexplorer://q/${id}#${key}`, `powerexplorer://q/${id}/#${key}`, `powerexplorer://q/${id}/${key}`,
      `powerexplorer://q/${id}/${key}/`]) {
      expect(parsed(address)).toEqual({ id, key });
    }
  });

  it('is refused when a part is missing, longer or in another place', () => {
    const addresses = [
      `powerexplorer://q/${id}`, `powerexplorer://q/${id}#`, `powerexplorer://q/${id}#${key.slice(1)}`,
      `powerexplorer://q/${id}#${key}x`, `powerexplorer://q/${id}x#${key}`, `powerexplorer://q/../${id}#${key}`,
      `powerexplorer://q/${id}#${key}?x=1`, `powerexplorer://auth/${id}#${key}`, `https://q/${id}#${key}`,
      `x powerexplorer://q/${id}#${key}`, ''
    ];

    for (const address of addresses) {
      expect(parsed(address)).toBeNull();
    }
  });
});
