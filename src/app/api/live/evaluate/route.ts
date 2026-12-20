import { createLiveEvaluateHandler } from '../../../../server/live/liveEvaluateHandler';

export const runtime = 'nodejs';

const handlePost = createLiveEvaluateHandler();

export async function POST(req: Request): Promise<Response> {
  return handlePost(req);
}
