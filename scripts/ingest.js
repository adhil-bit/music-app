// Run the new-release job locally, without the serverless time limit.
// Useful for the first fill, or after adding label channels.
//   node --env-file=.env.local scripts/ingest.js [minutes]
import { collectUploads, matchQueued, refreshAppleChart } from '../api/_catalog.js';

const minutes = Number(process.argv[2]) || 15;
console.log('uploads', await collectUploads());
console.log('chart  ', await refreshAppleChart());
console.log('matched', await matchQueued({ budgetMs: minutes * 60000 }));
