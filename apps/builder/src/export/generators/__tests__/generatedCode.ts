import ts from 'typescript';

/**
 * Helpers for asserting on generated TSX with the TypeScript compiler API.
 */

function parse(code: string): ts.SourceFile {
  return ts.createSourceFile(
    'Generated.tsx',
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
}

/** Syntax errors reported when the code is compiled as TSX. */
export function getSyntaxErrors(code: string): string[] {
  const { diagnostics = [] } = ts.transpileModule(code, {
    fileName: 'Generated.tsx',
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 },
  });
  return diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

/** The values of every string literal in the code, as the runtime would see them. */
export function getStringLiterals(code: string): string[] {
  const values: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      values.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(code));
  return values;
}

/**
 * A structural fingerprint of the code: the kind of every node, in order.
 * Two generations that differ only in string contents, comments and formatting have the
 * same shape (whitespace-only JSX text from line wrapping is ignored).
 */
export function getCodeShape(code: string): string {
  const kinds: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && node.containsOnlyTriviaWhiteSpaces) return;
    kinds.push(ts.SyntaxKind[node.kind]);
    ts.forEachChild(node, visit);
  };
  visit(parse(code));
  return kinds.join(',');
}
