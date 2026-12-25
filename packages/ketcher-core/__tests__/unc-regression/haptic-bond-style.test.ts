import type { Editor } from 'application/editor';
import type { FormatterFactory } from 'application/formatters/formatterFactory';
import { Ketcher } from 'application/ketcher';
import { HapticBondStyle } from 'application/render';
import defaultOptions from 'application/render/options';
import type { StructService } from 'domain/services';

/*
 * Fork behaviour under test: a host can ask Ketcher to draw haptic bonds as
 * dashed lines. Vanilla has no hapticBondStyle option and always draws them
 * solid. The render defaults resolve an omitted style to solid, so a host
 * that sets nothing keeps the vanilla look, and the public settings API
 * passes the option through to the editor.
 */

function ketcherWithEditor(editor: Partial<Editor>) {
  const ketcher = new Ketcher({} as StructService, {} as FormatterFactory);
  ketcher.addEditor(editor as Editor);
  return ketcher;
}

describe('the haptic bond style render option', () => {
  it('resolves an omitted style to solid', () => {
    expect(defaultOptions({}).hapticBondStyle).toBe(HapticBondStyle.Solid);
  });

  it('keeps a requested dashed style', () => {
    expect(
      defaultOptions({ hapticBondStyle: HapticBondStyle.Dashed })
        .hapticBondStyle,
    ).toBe(HapticBondStyle.Dashed);
  });

  it('passes the style from setSettings to the editor options', () => {
    const setOptions = jest.fn();
    const ketcher = ketcherWithEditor({ setOptions });

    ketcher.setSettings({ hapticBondStyle: HapticBondStyle.Dashed });

    expect(setOptions).toHaveBeenCalledWith(
      JSON.stringify({ hapticBondStyle: HapticBondStyle.Dashed }),
    );
  });

  it('reports the editor style through the settings getter', () => {
    const ketcher = ketcherWithEditor({
      options: () => ({ hapticBondStyle: HapticBondStyle.Dashed }),
    } as Partial<Editor>);

    expect(ketcher.settings).toEqual({
      hapticBondStyle: HapticBondStyle.Dashed,
    });
  });
});
