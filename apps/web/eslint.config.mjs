import siguiente from 'eslint-config-next/core-web-vitals';
import tipos from 'eslint-config-next/typescript';

export default [
  { ignores: ['.next/**', 'public/**', 'next-env.d.ts'] },
  ...siguiente,
  ...tipos,
  {
    rules: {
      // Las fotos y miniaturas salen de la API con sesión; el optimizador de imágenes de Next no puede pedirlas.
      '@next/next/no-img-element': 'off',
    },
  },
];
