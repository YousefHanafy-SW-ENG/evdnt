#!/usr/bin/env node
import { createProgram } from './program';

const argv = process.argv.slice(2);
await createProgram({ showExtras: argv.includes('--all') }).parseAsync(argv, { from: 'user' });
