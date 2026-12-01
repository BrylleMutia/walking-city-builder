// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // .claude/ holds agent skills (e.g. Impeccable's minified browser scripts), not app code;
    // supabase/functions/ is Deno code for Edge Functions (its own runtime and globals).
    ignores: ['dist/*', '.claude/**', 'supabase/functions/**'],
  },
]);
