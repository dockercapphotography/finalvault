import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default [
  { ignores: ['dist', 'dist-e2e', 'dev-dist', 'r2-worker'] },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module'
      }
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true }
      ]
    }
  },
  {
    // The React Compiler rules in eslint-plugin-react-hooks 6+ flag patterns
    // that work today (state set inside an effect, "latest value" refs, a
    // module variable set during render). They are advice for a compiler we
    // do not run, so they warn instead of failing lint. Rewriting them is a
    // behaviour change that needs real testing, one screen at a time.
    // static-components stays an error: it points at a real bug.
    files: ['**/*.{js,jsx}'],
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/globals': 'warn'
    }
  },
  {
    // Playwright fixtures and specs call a callback named `use` (and `page`,
    // `sb` ...) that the React hooks rules mistake for React's `use` hook.
    // None of this folder is React code, so the hooks rules do not apply.
    files: ['tests/**/*.{js,jsx}'],
    ignores: ['tests/components/**'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'react-hooks/exhaustive-deps': 'off'
    }
  }
]
