#!/usr/bin/env node
// Starts Awesome Sources.
//   npx -y github:AlexNickk/awesome_sources   (fetches the newest version on every start)
//   npm start                                 (from a clone: updates a clean checkout first)
import { updateOnStart } from '../src/utils/update.mjs';

const updated = await updateOnStart().catch(() => null);
if (updated) console.log(`Updated Awesome Sources ${updated.from} → ${updated.to}`);

// Loaded after the update, so a pulled version is the one that runs.
const { startServer } = await import('../src/server.mjs');
startServer();
