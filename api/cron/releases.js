// New-release job. Vercel Cron calls this daily (see vercel.json) and sends
// "Authorization: Bearer $CRON_SECRET"; anything else may call it too with the
// same header (e.g. a GitHub Actions schedule) to process the queue faster.
import { json, bad } from '../_db.js';
import { collectUploads, matchQueued, refreshAppleChart } from '../_catalog.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return bad(res, 'CRON_SECRET is not set', 500);       // fail closed
  if (req.headers.authorization !== `Bearer ${secret}`) return bad(res, 'Unauthorized', 401);

  const started = Date.now();
  try {
    const uploads = await collectUploads();
    const chart = await refreshAppleChart();
    // Leave headroom under the 60s function limit for the last iTunes call + DB write.
    const matching = await matchQueued({ budgetMs: Math.max(5000, 45000 - (Date.now() - started)) });
    return json(res, 200, { uploads, chart, matching, ms: Date.now() - started });
  } catch (e) {
    return bad(res, `Release job failed: ${e.message}`, 500);
  }
}
