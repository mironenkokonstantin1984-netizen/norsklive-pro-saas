import { createLiveCompleteHandler } from '../../../../server/live/liveCompleteHandler';

export const runtime = 'nodejs';

const handlePost = createLiveCompleteHandler();

export async function POST(req: Request): Promise<Response> {
  return handlePost(req);
}
