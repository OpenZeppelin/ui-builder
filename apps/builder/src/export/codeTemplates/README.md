# Code Templates

This directory contains template files used by the AppCodeGenerator to generate code.

## Template Syntax

The templating system supports three placeholder formats:

### 1. Variable Placeholders: `@@param-name@@`

The primary format for regular replacements in text, using kebab-case. These placeholders are completely replaced with their values:

```tsx
import { @@adapter-class-name@@ } from '../adapters/@@ecosystem@@/adapter';
// ↓ Becomes ↓
import { EvmAdapter } from '../adapters/evm/adapter';
```

### 2. JSX Comment Placeholders: `{/*@@param-name@@*/}`

Special format for JSX attributes and elements wrapped in comment syntax. During initial processing, these preserve the comment syntax:

```tsx
<Button
  onClick={/*@@on-click-handler@@*/}
  className={/*@@button-class-name@@*/}
>
  {/*@@button-text@@*/}
</Button>
// ↓ Initial template processing ↓
<Button
  onClick={/*() => console.log("clicked")*/}
  className={/*primary-button*/}
>
  {/*Submit Transaction*/}
</Button>
```

### 3. Inline Comment Placeholders: `/*@@param-name@@*/`

For inline comments within code, useful for variable assignments. These also initially preserve the comment syntax:

```tsx
const adapter = new /*@@adapter-class-name@@*/();
// ↓ Initial template processing ↓
const adapter = new /*EvmAdapter*/();
```

## Values From Contracts and Configurations

Function ids, titles, labels and other values come from contract definitions (including
manually entered ABIs) and imported configurations. They must only ever reach generated
code as data, escaped for the position they are placed in:

- Inside a string literal: pass the value through `toSingleQuotedStringContent` and put the
  placeholder between single quotes, e.g. `{'@@function-id-string-content@@'}` in JSX.
- Inside a comment: pass the value through `toCommentText`.
- As an identifier (class or import name): check it with `assertIdentifier`.
- Whole objects: insert them as JSON through the `/*@@..._JSON@@*/` markers.

Never place such a value directly in JSX text, an attribute or an expression. The helpers
live in `generators/codeLiterals.ts`.

## Template Processing Pipeline

`TemplateProcessor.processTemplate(name, params, postProcessing)` renders a template in
two steps:

1. **Structure first**: template comment blocks and `@ts-expect-error` lines are removed
   while the template still contains only template text.
2. **One substitution pass**: every `@@param-name@@` placeholder (kebab-case names are
   looked up as camelCase params) and, when `postProcessing` is given, every
   post-processing placeholder (`NetworkConfigPlaceholder`, `AdapterPlaceholder`, the
   `/*@@..._JSON@@*/` markers) is replaced in a single pass with a function replacer.

Because values are inserted last and only once, inserted text is never re-scanned:
`$&`-style replacement patterns and strings that look like placeholders stay literal.
Generators call `formatFinalCode` on the result. `applyCommonPostProcessing` runs the
post-processing part on its own and is kept for standalone use.

This approach ensures templates remain valid TypeScript during development while producing clean, functional code when generated.

## Common Post-Processing

The AppCodeGenerator applies a unified post-processing approach to all templates:

- **Removing template-specific comments**: All content between `/*------------TEMPLATE COMMENT START------------*/` and `/*------------TEMPLATE COMMENT END------------*/` markers is removed.
- **Removing development comments**: All lines containing `@ts-expect-error` are removed.
- **Replacing Adapter Placeholders**: Replaces `AdapterPlaceholder` class name and `'@@adapter-package-name@@'` import paths with the correct values based on the selected chain.

## Template-Specific Post-Processing

For form component templates (`form-component.template.tsx`):

- Form schema JSON injection (`formConfigJSON`).
- Execution configuration JSON injection (`executionConfigJSON`).

## Automatic Parameter Name Conversion

When using any of these template formats, kebab-case is automatically converted to camelCase in the parameter lookup:

- `@@adapter-class-name@@` → looks up `params.adapterClassName`
- `@@ecosystem@@` → looks up `params.ecosystem`

## Important Notes

### Template-Specific Comments

You can include comments that will be removed during post-processing using delimited comment blocks:

```tsx
/*------------TEMPLATE COMMENT START------------*/
// This comment block will be removed from the generated code.
// Use it for documenting the template itself.
/*------------TEMPLATE COMMENT END------------*/
```

## Available Templates

- **`main.template.tsx`**: Template for the application entry point (`src/main.tsx`).
- **`app-component.template.tsx`**: Template for generating the main App component (`src/App.tsx`).
- **`form-component.template.tsx`**: Template for generating the specific form component (`src/components/GeneratedForm.tsx`).

## Template Parameters

Each template has specific parameters defined in `TemplateTypes.ts`:

### `MainTemplateParams`

- `adapterClassName`: The class name of the adapter (e.g., 'EvmAdapter').
- `adapterPackageName`: The npm package name for the adapter.

### `AppComponentTemplateParams`

- `functionIdStringContent`: The function ID escaped for a single-quoted string literal.
- `currentYear`: The current year for copyright notices.
- `adapterClassName`: (Passed for common post-processing).
- `adapterPackageName`: (Passed for common post-processing).

### `FormComponentTemplateParams`

- `adapterClassName`: The class name of the adapter.
- `adapterPackageName`: The npm package name for the adapter.
- `ecosystem`: The ecosystem (e.g., 'evm').
- `functionIdCommentText`: The function ID made safe for a block comment.
- `formConfigJSON`: The generated `RenderFormSchema` as a JSON string.
- `executionConfigJSON`: The selected execution config as a JSON string or 'undefined'.
- `includeDebugMode`: Optional flag to include debug mode.

## Adding New Templates

1. Create a new file following the naming convention: `[name].template.tsx`
2. Use any of the supported placeholder formats (variable, JSX comment, or inline comment)
3. Create corresponding parameter types in `TemplateTypes.ts`
4. Update the AppCodeGenerator to support the new template and add any necessary post-processing steps

### `form-component.template.tsx`

Generates the main `GeneratedForm.tsx` component in the exported application. This component wraps the `@openzeppelin/ui-renderer`'s `TransactionForm`.

**Key Injections:**

- Adapter import path and class name (e.g., `EvmAdapter` from `@openzeppelin/adapter-evm`).
- `RenderFormSchema` JSON (`formSchema`).
- `ContractSchema` JSON (`contractSchema`).
- `ExecutionConfig` JSON (`executionConfig`).

This template is responsible for setting up the form with the correct schema and adapter, and integrating the `ContractStateWidget`.

### `app-component.template.tsx`

### Available Template Variables for `processTemplate`

The `processTemplate` method uses a simple `@@variable-name@@` syntax. The `TemplateProcessor` converts `variable-name` (kebab-case) to `variableName` (camelCase) when looking up values in the provided parameters object.

**Commonly used variables:**

- `adapter-package-name`: e.g., `@openzeppelin/adapter-evm`
- `adapter-class-name`: e.g., `EvmAdapter`
- `chain-name`: e.g., `Ethereum`
- `default-network-json`: JSON string of the default `NetworkConfig` for the selected chain.
- `ecosystem-identifier`: e.g., `evm`
- `function-id-string-content`: The function ID, escaped for a single-quoted string literal.
- `function-id-comment-text`: The function ID, made safe for a block comment.
- `app-title`: Title for the generated application.

### Post-Processing Injections (`applyCommonPostProcessing`)

After initial template variable replacement, `applyCommonPostProcessing` handles more complex injections:

- Adapter class name (again, to catch specific placeholders like `AdapterPlaceholder`).
- Network config import name (e.g., `mainnet`, `sepolia`).
- `RenderFormSchema` JSON injection (`formSchema`).
- `ContractSchema` JSON injection (`contractSchema`).
- `ExecutionConfig` JSON injection (`executionConfig`).

This method also cleans up template comments and formats the code using Prettier.

### Available Template Variables for `generate` method

When using the `generate` method of the `AppCodeGenerator` class, you can provide the following parameters in the `options` object. These are used to inject data into the code templates.

- `adapterPackageName`: The npm package name of the adapter (e.g., `@openzeppelin/adapter-evm`).
- `adapterClassName`: The class name of the adapter (e.g., `EvmAdapter`).
- `chainName`: The user-friendly name of the chain (e.g., `Ethereum Mainnet`).
- `defaultNetworkJson`: A JSON string representing the default `NetworkConfig` for the selected chain.
- `ecosystemIdentifier`: The ecosystem identifier (e.g., `evm`).
- `functionId`: The function ID.
- `formConfigJSON`: The generated `RenderFormSchema` as a JSON string.
- `executionConfigJSON`: The selected execution config as a JSON string or 'undefined'.
- `includeDebugMode`: Optional flag to include debug mode.
