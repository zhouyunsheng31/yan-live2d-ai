// Static deployment health probe: the Vercel build has no Python / image
// pipeline, so the create form runs in clearly-labelled demo mode.
export default function handler(req, res) {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.status(200).json({ ok: true, mode: 'demo', service: 'dreamweave-live2d-ai' });
}
