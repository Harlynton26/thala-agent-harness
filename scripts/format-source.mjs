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
let differences = 0;
for (const file of files) {
  const original = readFileSync(file, 'utf8');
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
        ts.setEmitFlags(node, ts.EmitFlags.MultiLine);
      }
      return node;
    }
    return ts.visitNode(root, visit);
  }]);
  let formatted = printer.printFile(result.transformed[0]);
  result.dispose();
  // Split named imports at the preferred width. Long literals remain byte-identical.
  formatted = formatted.replace(/^import (type )?\{ ([^}]+) \} from ([^\n]+);$/gm, (line, type, names, from) =>
    line.length <= 100 ? line : `import ${type ?? ''}{\n${names.split(', ').map(name => `    ${name},`).join('\n')}\n} from ${from};`);
  if (formatted !== original.replace(/\r\n/g, '\n')) {
    differences++;
    if (mode === '--write') writeFileSync(file, formatted);
    console.log(`${mode === '--write' ? 'Formatted' : 'Needs formatting'}: ${file}`);
  }
}
if (mode === '--check' && differences) process.exitCode = 1;
