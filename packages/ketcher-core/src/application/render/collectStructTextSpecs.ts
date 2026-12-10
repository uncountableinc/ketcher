import { AttachmentPoints, type Atom } from 'domain/entities/atom';
import type { SGroup } from 'domain/entities/sgroup';
import type { Struct } from 'domain/entities/struct';
import {
  createTextMetricSpec,
  getTextMetricKey,
  RAPHAEL_DEFAULT_TEXT_STYLE,
  type TextMetricSpec,
  type TextMetricStyle,
} from './batchedTextMetrics';
import type { RenderOptions } from './render.types';
import { VALENCE_MAP } from './restruct/constants';

const MAX_LABEL_LENGTH = 8;
const RGROUP_LABEL_BITS = 32;
const ATTACHMENT_POINT_LABEL_SCALE = 0.9;

export type StructTextSpecOptions = Pick<
  RenderOptions,
  'font' | 'fontszInPx' | 'fontszsubInPx'
>;

export function collectStructTextSpecs(
  struct: Struct,
  options: StructTextSpecOptions,
): TextMetricSpec[] {
  const specs = new Map<string, TextMetricSpec>();
  const addText = (text: string, style: TextMetricStyle) => {
    for (const spec of [
      createTextMetricSpec(text, RAPHAEL_DEFAULT_TEXT_STYLE),
      createTextMetricSpec(text, style),
    ]) {
      specs.set(getTextMetricKey(spec), spec);
    }
  };
  const labelStyle = { font: options.font, fontSize: options.fontszInPx };
  const subStyle = { font: options.font, fontSize: options.fontszsubInPx };

  struct.atoms.forEach((atom) => {
    addText(getAtomLabelText(atom), {
      ...labelStyle,
      fontStyle: atom.pseudo ? 'italic' : '',
    });
    const implicitH = Math.floor(atom.implicitH);
    if (implicitH > 0) {
      addText('H', labelStyle);
      addText(String(implicitH), subStyle);
      addText(String(implicitH + 1), subStyle);
    }
    if (atom.isotope !== null) {
      addText(String(atom.isotope), subStyle);
    }
    if (atom.charge) {
      addText(getChargeText(atom.charge), subStyle);
    }
    const valence = VALENCE_MAP[atom.explicitValence];
    if (valence) {
      addText(`(${valence})`, subStyle);
    }
    if (
      atom.attachmentPoints === AttachmentPoints.SecondSideOnly ||
      atom.attachmentPoints === AttachmentPoints.BothSides
    ) {
      const attachmentPointStyle = {
        font: options.font,
        fontSize: options.fontszInPx * ATTACHMENT_POINT_LABEL_SCALE,
      };
      addText('1', attachmentPointStyle);
      addText('2', attachmentPointStyle);
    }
  });

  struct.sgroups.forEach((sgroup) => {
    if (sgroup.type === 'SUP') {
      addText(sgroup.superatomLabel, { ...labelStyle, fontWeight: '700' });
      addText(sgroup.superatomLabel, { ...subStyle, fontStyle: 'italic' });
    }
    getSGroupTexts(sgroup).forEach((text) => addText(text, subStyle));
  });

  return [...specs.values()];
}

function getAtomLabelText(atom: Atom): string {
  const text = getRawAtomLabelText(atom) || 'R#';
  return text.length > MAX_LABEL_LENGTH
    ? `${text.substring(0, MAX_LABEL_LENGTH)}...`
    : text;
}

function getRawAtomLabelText(atom: Atom): string {
  if (atom.atomList !== null) {
    return atom.atomList.label();
  }
  if (atom.pseudo) {
    return atom.pseudo;
  }
  if (atom.alias) {
    return atom.alias;
  }
  if (atom.label && atom.rglabel !== null) {
    let text = '';
    for (let bit = 0; bit < RGROUP_LABEL_BITS; bit++) {
      if (atom.rglabel & (1 << bit)) {
        text += `R${bit + 1}`;
      }
    }
    return text;
  }
  return atom.label;
}

function getChargeText(charge: number): string {
  const magnitude = Math.abs(charge);
  return `${magnitude === 1 ? '' : magnitude}${charge < 0 ? '\u2013' : '+'}`;
}

function getSGroupTexts(sgroup: SGroup): string[] {
  const { data } = sgroup;
  switch (sgroup.type) {
    case 'MUL':
      return [String(data.mul)];
    case 'SRU':
      return [data.subscript || 'n', (data.connectivity || 'eu').toUpperCase()];
    case 'COP':
      return [
        (data.connectivity || 'eu').toUpperCase(),
        data.subtype ? data.subtype.toLowerCase() : 'co',
      ];
    case 'MON':
      return ['mon'];
    case 'MIX':
      return [data.subscript || 'mix'];
    case 'COM':
      return [data.subscript || 'c', data.compno ? String(data.compno) : 'X'];
    case 'SUP':
      return [sgroup.superatomLabel];
    case 'DAT':
      return data.fieldValue ? [data.fieldValue] : [];
    default:
      return [];
  }
}
