import eslint from "@eslint/js";

const javascriptFiles = ["apps/**/*.{js,mjs}", "packages/**/*.{js,mjs}", "scripts/**/*.{js,mjs}"];

export default [
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "**/.next/**"],
  },
  eslint.configs.recommended,
  {
    files: javascriptFiles,
    languageOptions: {
      globals: {
        AbortSignal: "readonly",
        Buffer: "readonly",
        Headers: "readonly",
        Request: "readonly",
        Response: "readonly",
        console: "readonly",
        crypto: "readonly",
        process: "readonly",
        URL: "readonly",
      },
    },
    rules: {
      complexity: ["error", 10],
      "max-depth": ["error", 3],
      "max-lines": ["error", { max: 250, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": [
        "error",
        { max: 40, skipBlankLines: true, skipComments: true, IIFEs: true },
      ],
      "max-params": ["error", 4],
      "no-console": "off",
      "no-constant-condition": ["error", { checkLoops: false }],
    },
  },
];
