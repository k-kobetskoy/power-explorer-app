import * as fs from 'fs';
import * as path from 'path';
import { expect, test as base } from '../support/fixtures';

/** Writes the setting that a version with spell checking left in the profile. */
function rememberSpellCheckerLanguage(profile: string, language: string): void {
  const file = path.join(profile, 'Preferences');
  const preferences = JSON.parse(fs.readFileSync(file, 'utf-8'));
  preferences.spellcheck = { ...preferences.spellcheck, dictionaries: [language] };
  fs.writeFileSync(file, JSON.stringify(preferences));
}

const test = base.extend({
  // The app remembers its list, so without this a profile that once had an empty list proves nothing
  profileDir: async ({ profileDir }, use) => {
    rememberSpellCheckerLanguage(profileDir, 'en-US');
    await use(profileDir);
  }
});

test.describe('PER-302 spell checking is off, so no dictionary is downloaded', () => {
  test.use({ disposableProfile: true });

  test('the app has no spell checker language, also on a profile that remembers one', async ({ app }) => {
    const languages = await app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages());

    expect(languages).toEqual([]);
  });
});
