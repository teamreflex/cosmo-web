import { defineRule } from "@oxlint/plugins";
import type { ESTree, Scope, SourceCode, Variable } from "@oxlint/plugins";

const frameworkMockMethods = new Set(["doMock", "mock", "unstable_mockModule"]);

/**
 * The methods that replace a module, keyed by the module a test object is imported from and then by
 * its export name. bun:test exports `vi` and `jest` itself, and its own `mock` has `module()`.
 */
const moduleMockMethodsByImport = new Map([
  ["vitest", new Map([["vi", frameworkMockMethods]])],
  ["@jest/globals", new Map([["jest", frameworkMockMethods]])],
  [
    "bun:test",
    new Map([
      ["vi", frameworkMockMethods],
      ["jest", frameworkMockMethods],
      ["mock", new Set(["module"])],
    ]),
  ],
]);

function resolveVariable(
  sourceCode: SourceCode,
  identifier: ESTree.IdentifierReference,
): Variable | null {
  let scope: Scope | null = sourceCode.getScope(identifier);
  while (scope !== null) {
    const variable = scope.set.get(identifier.name);
    if (variable !== undefined) return variable;
    scope = scope.upper;
  }
  return null;
}

function importedName(node: ESTree.Node): string | null {
  if (node.type !== "ImportSpecifier") return null;
  return node.imported.type === "Identifier"
    ? node.imported.name
    : node.imported.value;
}

/** The module-mock methods of the test object an expression names, or null when it names none. */
function moduleMockMethods(
  sourceCode: SourceCode,
  expression: ESTree.Expression,
): ReadonlySet<string> | null {
  if (expression.type !== "Identifier") return null;
  const isGlobalName = expression.name === "vi" || expression.name === "jest";
  if (isGlobalName && sourceCode.isGlobalReference(expression)) {
    return frameworkMockMethods;
  }

  const variable = resolveVariable(sourceCode, expression);
  if (variable === null || variable.defs.length === 0) {
    return isGlobalName ? frameworkMockMethods : null;
  }
  for (const definition of variable.defs) {
    if (
      definition.type !== "ImportBinding" ||
      definition.parent?.type !== "ImportDeclaration"
    ) {
      continue;
    }
    const name = importedName(definition.node);
    if (name === null) continue;
    const methods = moduleMockMethodsByImport
      .get(definition.parent.source.value)
      ?.get(name);
    if (methods !== undefined) return methods;
  }
  return null;
}

function moduleMockCall(
  sourceCode: SourceCode,
  callee: ESTree.Expression,
): boolean {
  if (
    !("property" in callee) ||
    !("object" in callee) ||
    !("computed" in callee)
  ) {
    return false;
  }
  const methods = moduleMockMethods(sourceCode, callee.object);
  if (methods === null) return false;
  const property = callee.property;
  return callee.computed
    ? property.type === "Literal" &&
        [...methods].some((method) => property.value === method)
    : property.type === "Identifier" && methods.has(property.name);
}

/** Ban test framework module mocking in favor of real dependency seams. */
export const noModuleMockingRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow bun:test, Vitest and Jest module mocking; tests must replace dependencies through real interfaces.",
    },
    messages: {
      moduleMock:
        "Replace module mocking with dependency injection through a real interface, service layer, or faithful test implementation.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (
          node.callee.type === "Super" ||
          node.callee.type === "V8IntrinsicExpression"
        ) {
          return;
        }
        if (moduleMockCall(context.sourceCode, node.callee)) {
          context.report({ node, messageId: "moduleMock" });
        }
      },
    };
  },
});
