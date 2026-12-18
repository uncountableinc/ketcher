import { getOptionsWithConvertedUnits } from 'application/render/options';
import { MeasurementUnits } from 'application/render/render.types';

/*
 * Backport of epam/ketcher#10853 (upstream 8c2fbb68ed, released in
 * v3.23.0-rc.1). Before it, converting a setting to px or pt rounded the value
 * to a whole number. A bond thickness of 1.5 px drew as 2 px and 1.4 px drew
 * as 1 px, while the Settings dialog still showed the decimal value.
 *
 * Upstream's own test covers values below 1 px. These cases cover the values
 * between whole numbers that the platform users reported.
 */
describe('decimal render settings', () => {
  it.each([1.4, 1.5, 2.25])(
    'draws a %p px bond thickness as given',
    (value) => {
      const result = getOptionsWithConvertedUnits({
        bondThickness: value,
        bondThicknessUnit: MeasurementUnits.Px,
      });

      expect(result.bondThicknessInPx).toBe(value);
    },
  );

  it('keeps the decimal of the stereo bond width and the font sizes in px', () => {
    const result = getOptionsWithConvertedUnits({
      stereoBondWidth: 6.5,
      stereoBondWidthUnit: MeasurementUnits.Px,
      fontsz: 13.5,
      fontszUnit: MeasurementUnits.Px,
      fontszsub: 7.5,
      fontszsubUnit: MeasurementUnits.Px,
    });

    expect(result.stereoBondWidthInPx).toBe(6.5);
    expect(result.fontszInPx).toBe(13.5);
    expect(result.fontszsubInPx).toBe(7.5);
  });

  it('converts 1.2 pt to 1.6 px', () => {
    const result = getOptionsWithConvertedUnits({
      bondThickness: 1.2,
      bondThicknessUnit: MeasurementUnits.Pt,
    });

    expect(result.bondThicknessInPx).toBe(1.6);
  });
});
