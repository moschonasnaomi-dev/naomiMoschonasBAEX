import { describe, expect, it } from 'vitest';
import { buildCsvContent, escapeCsvCell } from './csv.util';

describe('csv.util', () => {
  it('escapet komma, aanhalingstekens en nieuwe regels volgens RFC-4180', () => {
    expect(escapeCsvCell('CloudCore NV')).toBe('CloudCore NV');
    expect(escapeCsvCell('Amsterdam, Nederland')).toBe('"Amsterdam, Nederland"');
    expect(escapeCsvCell('Cage "Alpha"')).toBe('"Cage ""Alpha"""');
    expect(escapeCsvCell('Regel 1\nRegel 2')).toBe('"Regel 1\nRegel 2"');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  it('neutraliseert CSV formula-injection karakters (=, +, -, @)', () => {
    expect(escapeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(escapeCsvCell(' =CMD|calc')).toBe("' =CMD|calc");
    expect(escapeCsvCell('+31 6 1234')).toBe("'+31 6 1234");
    expect(escapeCsvCell('-100')).toBe("'-100");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
  });

  it('bouwt een UTF-8 BOM CSV bestand met CRLF regelafsluiting', () => {
    const csv = buildCsvContent(
      ['Naam', 'Badge', 'Opmerking'],
      [
        ['Jan de Vries', 'BDG-CC-1001', 'Toegang, actief'],
        ['Sara Bakker', '=EVIL()', null],
      ]
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines).toEqual([
      'Naam,Badge,Opmerking',
      'Jan de Vries,BDG-CC-1001,"Toegang, actief"',
      "Sara Bakker,'=EVIL(),",
    ]);
  });
});
