import { getDefaultSettings } from 'application/settings/schema';

/*
 * Uncountable default settings (MAT-119229).
 *
 * The fork ships these defaults in place of the upstream ones, so a user who
 * has never saved the Settings dialog gets them:
 *   showValenceWarnings  false     (upstream true)
 *   ignoreChiralFlag     true      (upstream false)
 *   showHydrogenLabels   'Hetero'  (upstream 'Terminal and Hetero')
 *
 * ketcher-react keeps the same values in options-schema.ts, which its own
 * test checks.
 */

describe('Uncountable default settings', () => {
  it('hides valence warnings by default', () => {
    expect(getDefaultSettings().showValenceWarnings).toBe(false);
  });

  it('ignores the molfile chiral flag by default', () => {
    expect(getDefaultSettings().ignoreChiralFlag).toBe(true);
  });

  it('shows hydrogen labels on heteroatoms only by default', () => {
    expect(getDefaultSettings().showHydrogenLabels).toBe('Hetero');
  });
});
