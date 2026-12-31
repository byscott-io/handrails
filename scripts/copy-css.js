// The stylesheet ships as-is: plain CSS with custom properties, so an app
// needs no CSS build to use it (import '@byscott-io/handrails/handrails.css').
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
copyFileSync('src/handrails.css', 'dist/handrails.css');
