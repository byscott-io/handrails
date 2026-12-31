import resolve from '@rollup/plugin-node-resolve';
import esbuild from 'rollup-plugin-esbuild';

// One entry point. React and React Router stay external: the app
// resolves exactly one copy of each.
const external = (id) => /^(react|react-dom|react-router-dom)(\/|$)/.test(id);

export default {
  input: 'src/index.js',
  external,
  plugins: [
    resolve({ extensions: ['.js', '.jsx'] }),
    esbuild({ include: /\.jsx?$/, jsx: 'automatic', target: 'es2020', sourceMap: true }),
  ],
  output: [
    { file: 'dist/index.js', format: 'esm', sourcemap: true },
    { file: 'dist/index.cjs', format: 'cjs', sourcemap: true, exports: 'named' },
  ],
};
