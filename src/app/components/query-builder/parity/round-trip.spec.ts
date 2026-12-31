import { BuilderDriver, nodeAttributes } from './builder-driver';
import { ROUND_TRIP_CASES } from './cases/round-trip.cases';

describe('Round trip parity: XML, Parse, XML', () => {
  it('has every node type with all its attributes in the set', () => {
    const tags = ROUND_TRIP_CASES.flatMap(({ xml }) => xml.match(/<[a-z][^<>]*>/g) ?? []);

    const missing = nodeAttributes().filter(([tag, attribute]) => !tags.some(text =>
      new RegExp(`^<${tag}[\\s/>]`).test(text) && (!attribute || new RegExp(`\\s${attribute}=`).test(text))));

    expect(missing).toEqual([]);
  });

  for (const { name, xml, expected = xml } of ROUND_TRIP_CASES) {
    it(`keeps ${name}`, () => {
      const driver = BuilderDriver.start({ environment: 'none' });

      expect(driver.load(xml).errors).toEqual([]);
      expect(driver.xml()).toBe(expected);

      expect(driver.load(expected).errors).toEqual([]);
      expect(driver.xml()).toBe(expected);
    });
  }
});
