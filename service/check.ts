const rules = [60, 100, 1000, 3600, 60000].flatMap((divisor) =>
  (['ceil', 'floor', 'round'] as const).map((round) => ({
    formula: 'Math.' + round + '(input / ' + divisor + ')',
    run: (input: number) => Math[round](input / divisor),
  })),
);
rules.push({ formula: 'input * 1000', run: (input) => input * 1000 });
export function check(csv: string) {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 3 || lines.length > 50)
    throw new Error('Use 3 to 50 rows. The last row checks the result independently.');
  const seen = new Set<number>();
  const rows = lines.map((line, i) => {
    const values = line.split(',').map((s) => s.trim());
    if (values.length !== 3 || values.some((v) => !/^\d{1,10}$/.test(v)))
      throw new Error('Row ' + (i + 1) + ' needs three nonnegative whole numbers of up to ten digits.');
    const [input, expected, actual] = values.map(Number);
    if (seen.has(input)) throw new Error('Use a different input on row ' + (i + 1) + '.');
    seen.add(input);
    return { input, expected, actual };
  });
  const failures = rows.filter((r) => r.expected !== r.actual).length;
  if (!failures) return { failures, message: 'All supplied observations match. No change needed.' };
  const training = rows.slice(0, -1);
  const matches = rules.filter((rule) => training.every((r) => rule.run(r.input) === r.expected));
  if (!matches.length)
    return { failures, message: 'No supported conversion fits these examples. Check the units.' };
  if (matches.length > 1) {
    const probe = [
      1,
      30,
      50,
      150,
      500,
      1800,
      30000,
      60001,
      ...Array.from({ length: 100 }, (_, i) => i + 1),
    ].find((n) => !seen.has(n) && new Set(matches.map((rule) => rule.run(n))).size > 1);
    return {
      failures,
      message:
        matches.length +
        ' rules still fit. Add ' +
        (probe ? 'input ' + probe : 'a boundary case') +
        ' before the last row.',
    };
  }
  const rule = matches[0],
    last = rows.at(-1)!;
  if (rule.run(last.input) !== last.expected)
    return {
      failures,
      message:
        'Held. For ' +
        last.input +
        ' the rule predicted ' +
        rule.run(last.input) +
        ' instead of ' +
        last.expected +
        '.',
    };
  const source = [
    "import assert from 'node:assert/strict';",
    "import test from 'node:test';",
    'const convert = input => ' + rule.formula + ';',
    'const rows = ' + JSON.stringify(rows, null, 2) + ';',
    "for (const {input, expected, actual} of rows) test('input '+input, () => {",
    "  assert.equal(process.argv.includes('--original') ? actual : convert(input), expected);",
    '});',
  ].join('\n');
  return {
    failures,
    message:
      'All ' +
      rows.length +
      ' examples match the proposal, including the reserved last row. Review before use.',
    formula: rule.formula,
    source,
  };
}
