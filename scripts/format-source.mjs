// Focused formatter using the already installed TypeScript toolchain.
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

export const files = [
  'src/deterministic.ts',
  'src/types.ts',
  'src/verification.ts',
  'src/verified-orchestrator.ts',
  'src/configuration.ts',
  'src/index.ts',
  'test/numerical.test.ts',
  'test/hardening.test.ts',
  'command-center/server/controller.ts',
  'command-center/server/definitions.ts',
];
const mode = process.argv[2];
if (!['--write', '--check'].includes(mode)) throw new Error('Use --write or --check');
const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
function format(original, file) {
  const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) throw new Error(`Cannot format invalid syntax: ${file}`);
  const result = ts.transform(source, [context => root => {
    const block = statement => ts.isBlock(statement) ? statement : ts.factory.createBlock([statement], true);
    function visit(node) {
      node = ts.visitEachChild(node, visit, context);
      if (ts.isIfStatement(node)) {
        return ts.factory.updateIfStatement(node, node.expression, block(node.thenStatement),
          node.elseStatement && !ts.isIfStatement(node.elseStatement) ? block(node.elseStatement) : node.elseStatement);
      }
      if (ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)) {
        node.multiLine = true;
      }
      return node;
    }
    return ts.visitNode(root, visit);
  }]);
  let formatted = printer.printFile(result.transformed[0]);
  result.dispose();
  // Break long logical conditions at AST operator boundaries, never inside literals.
  const printed = ts.createSourceFile(file, formatted, ts.ScriptTarget.Latest, true);
  const edits = new Map();
  function wrap(node) {
    if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(node.operatorToken.kind)) {
      const position = node.operatorToken.getStart(printed);
      const start = formatted.lastIndexOf('\n', position) + 1;
      const end = formatted.indexOf('\n', position);
      const line = formatted.slice(start, end < 0 ? formatted.length : end);
      if (line.length > 100 && formatted.slice(start, position).trim()) {
        const indentation = /^ */.exec(line)[0];
        edits.set(position, '\n' + indentation + '    ');
      }
    }
    ts.forEachChild(node, wrap);
  }
  wrap(printed);
  for (const [position, insertion] of [...edits].sort((a, b) => b[0] - a[0])) {
    formatted = formatted.slice(0, position).trimEnd() + insertion + formatted.slice(position);
  }
  // Split named imports at the preferred width. Long literals remain byte-identical.
  formatted = formatted.replace(/^import (type )?\{ ([^}]+) \} from ([^\n]+);$/gm, (line, type, names, from) =>
    line.length <= 100 ? line : `import ${type ?? ''}{\n${names.replace(/,\s*$/, '').split(', ').map(name => `    ${name},`).join('\n')}\n} from ${from};`);
  return formatted;
}

let differences = 0;
for (const file of files) {
  const original = readFileSync(file, 'utf8');
  let formatted = original.replace(/\r\n/g, '\n');
  let settled = false;
  // Reparse printer output to settle source-position-dependent indentation.
  for (let pass = 0; pass < 4; pass++) {
    const next = format(formatted, file);
    if (next === formatted) { settled = true; break; }
    formatted = next;
  }
  if (!settled) throw new Error(`Formatter did not stabilize: ${file}`);
  if (formatted !== original.replace(/\r\n/g, '\n')) {
    differences++;
    if (mode === '--write') writeFileSync(file, formatted);
    console.log(`${mode === '--write' ? 'Formatted' : 'Needs formatting'}: ${file}`);
  }
}
if (mode === '--check' && differences) process.exitCode = 1;
