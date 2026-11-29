import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Own-property lookups (ai-skill-standard api-development 1.10.0 risk checks; PAT-0012; TASK-0375).
  // `in` with a key that is not a string literal can match an inherited key such as
  // `constructor` when the key comes from a URL, query or storage; use Object.hasOwn or a Map.
  // A string-literal key is fixed in code, so `'data' in body` type narrowing is not flagged.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-prototype-builtins": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "BinaryExpression[operator='in'][left.type!='Literal']",
          message:
            "`in` also matches inherited keys. Use Object.hasOwn(obj, key) or a Map for keys from a request, query, URL or storage; disable with a reason for an intended check.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
