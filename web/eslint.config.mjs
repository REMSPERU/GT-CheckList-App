import { defineConfig, globalIgnores } from 'eslint/config';
import next from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

export default defineConfig([
  ...next,
  ...typescript,
  globalIgnores(['.next/**', 'next-env.d.ts']),
  {
    files: ['app/**/*.tsx', 'components/**/*.tsx', 'modules/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='rpc']",
          message:
            'Define las llamadas RPC en el repositorio o servicio del módulo.',
        },
        {
          selector:
            "CallExpression[callee.property.name='from'][arguments.0.type='Literal']",
          message:
            'Mueve el acceso a tablas y almacenamiento a un repositorio o servicio.',
        },
      ],
    },
  },
  {
    files: ['modules/*/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react/**',
                'next',
                'next/**',
                '@supabase/**',
                '@/app/**',
                '@/components/**',
                '@/hooks/**',
                '@/services/**',
                '**/repositories/**',
                '**/hooks/**',
              ],
              message:
                'El dominio solo depende de reglas y contratos independientes de la interfaz y persistencia.',
            },
          ],
        },
      ],
    },
  },
]);
