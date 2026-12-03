import { handleAdminAuthAction } from '../../../server/adminAuth';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '2mb',
    },
  },
};

function resolveActionFromRequest(req: any): string {
  const qAction = req?.query?.action;
  if (typeof qAction === 'string' && qAction.trim()) {
    return qAction.trim();
  }
  if (Array.isArray(qAction) && qAction[0]) {
    return String(qAction[0]).trim();
  }
  const urlPath = String(req?.url || '').split('?')[0];
  const match = urlPath.match(/\/api\/auth\/admin\/([^/]+)\/?$/i);
  return match ? decodeURIComponent(match[1]) : '';
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, X-Requested-With'
  );

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Ensure JSON string bodies are parsed safely on Vercel Node runtimes
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      req.body = JSON.parse(req.body);
    } catch {
      req.body = {};
    }
  }

  const action = resolveActionFromRequest(req);
  return handleAdminAuthAction(action, req, res);
}
