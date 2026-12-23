#!/usr/bin/env node
import { run } from '../integrations/stevepet-doubao-monitor/scripts/pet-signal.mjs';
const code = await run(process.argv.slice(2));
if (code !== 0) process.exitCode = code;